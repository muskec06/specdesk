// SPDX-License-Identifier: AGPL-3.0-or-later
import { sql } from '../db/sql.js';
import { keyName, renameKeyDdl } from '../schema/ddl.js';
import { ensurePlatformSchema } from '../platform/schema.js';
import type { Db } from '../db/types.js';
import type { PhysicalSchema } from '../schema/physical.js';
import type { SpecModel } from '@specdesk/spec';
import { keepNames } from '../data/old-names.js';
import { keepRenames, moveNames, renamedBefore, renamedIn } from './names.js';
import { LimitError, recomputeObject, recomputeOrder } from './recompute.js';
import { createSearchIndexes, dropSearchIndexes, type SearchIndexChange } from './search-index.js';
import { countOutside } from './limits.js';
import { countLeft, countMissing } from './left.js';
import { countTaken, takenLine } from './taken.js';
import {
  diffSchemas,
  formatMigrationIssue,
  type DiffOptions,
  type MigrationIssue,
  type MigrationPlan,
} from './diff.js';

/** Advisory lock key of migrations (any fixed number; "sdmg" in ASCII). */
export const MIGRATE_LOCK = 0x73646d67;

const META_DDL = `
CREATE SCHEMA IF NOT EXISTS sd_meta;
CREATE TABLE IF NOT EXISTS sd_meta.schema_snapshot (
  schema_name text PRIMARY KEY,
  snapshot jsonb NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sd_meta.series (
  tenant_id uuid NOT NULL,
  key text NOT NULL,
  value int8 NOT NULL,
  PRIMARY KEY (tenant_id, key)
);`;

/** Raised when a plan has refused changes or a statement fails; nothing is changed. */
export class MigrationError extends Error {
  constructor(readonly issues: MigrationIssue[]) {
    super(issues.map(formatMigrationIssue).join('\n'));
    this.name = 'MigrationError';
  }
}

const MIGRATION_ONLY = new Set(['renamedFrom', 'fill', 'options']);

/** Snapshot without migration-only hints, as stored after an apply. */
function snapshotOf(p: PhysicalSchema): PhysicalSchema {
  return JSON.parse(
    JSON.stringify(p, (k, v: unknown) => (MIGRATION_ONLY.has(k) ? undefined : v)),
  ) as PhysicalSchema;
}

/** Last applied physical schema of an app schema, or undefined. */
export async function readSnapshot(db: Db, schema: string): Promise<PhysicalSchema | undefined> {
  const [exists] = await db.query<{ ok: boolean }>(
    sql`SELECT to_regclass('sd_meta.schema_snapshot') IS NOT NULL AS ok`,
  );
  if (!exists?.ok) return undefined;
  const [row] = await db.query<{ snapshot: PhysicalSchema }>(
    sql`SELECT snapshot FROM sd_meta.schema_snapshot WHERE schema_name = ${schema}`,
  );
  return row?.snapshot;
}

export async function storeSnapshot(tx: Db, next: PhysicalSchema): Promise<void> {
  await tx.query(sql`
    INSERT INTO sd_meta.schema_snapshot (schema_name, snapshot) VALUES (${next.schema}, ${snapshotOf(next)})
    ON CONFLICT (schema_name) DO UPDATE SET snapshot = EXCLUDED.snapshot, applied_at = now()`);
}

/** Plans the migration from the database's snapshot to `next` without changing anything. */
export async function planMigration(
  db: Db,
  next: PhysicalSchema,
  opts: DiffOptions & { tenantId?: string } = {},
): Promise<MigrationPlan> {
  const old = await readSnapshot(db, next.schema);
  const plan = diffSchemas(old, next, opts);
  return {
    ...plan,
    refused: [
      ...plan.refused,
      ...(await countLeft(db, old, next, opts.tenantId)),
      ...(await countMissing(db, old, next, opts.tenantId)),
      ...(await countOutside(db, old, next, opts.tenantId)),
    ],
  };
}

/**
 * Plans and applies in one transaction, then stores `next` as the snapshot.
 * Throws MigrationError (and changes nothing) on refused changes or a failing statement.
 */
export async function applyMigration(
  db: Db,
  next: PhysicalSchema,
  opts: ApplyOptions = {},
): Promise<MigrationPlan & { search?: SearchIndexChange }> {
  try {
    return await apply(db, next, opts);
  } catch (e) {
    // The records in the way, by name; asked outside of what was rolled back.
    if (!(e instanceof MigrationError) || e.issues[0]?.code !== 'MG013') throw e;
    const found = await countTaken(db, next, opts.tenantId ? { tenantId: opts.tenantId } : {});
    throw found.length
      ? new MigrationError(
          found.map((t) => ({
            target: t.object,
            code: 'MG013' as const,
            message: takenLine(t),
          })),
        )
      : e;
  }
}

type ApplyOptions = DiffOptions & {
  /** Needed to recompute stored computed values (D-069) and for the search indexes (D-202). */
  model?: SpecModel;
  /** Who asks: refusals name values and records of this tenant only. */
  tenantId?: string;
};

/**
 * A renamed table kept the key name of its old one until faz-38/04, and no new table could then have
 * the old name.
 */
async function renameOldKeys(tx: Db, old: PhysicalSchema): Promise<void> {
  const keys = await tx.query<{ table: string; name: string }>(sql`
    SELECT c.relname AS table, k.conname AS name FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    WHERE k.contype = 'p' AND c.relnamespace = to_regnamespace(${old.schema})`);
  const ours = new Set(old.tables.map((t) => t.name));
  for (const k of keys)
    if (ours.has(k.table) && k.name !== keyName(k.table))
      await tx.exec(renameKeyDdl(old.schema, k.table, k.name, keyName(k.table)));
}

async function apply(
  db: Db,
  next: PhysicalSchema,
  opts: ApplyOptions,
): Promise<MigrationPlan & { search?: SearchIndexChange }> {
  return db.transaction(async (tx) => {
    // One migrator at a time (faz-13/04a): a second `serve --migrate` waits, then finds
    // nothing left to do. Taken before the shared DDL, which races on its own.
    await tx.query(sql`SELECT pg_advisory_xact_lock(${MIGRATE_LOCK})`);
    await tx.exec(META_DDL);
    await ensurePlatformSchema(tx);
    const old = await readSnapshot(tx, next.schema);
    const plan = diffSchemas(old, next, opts);
    plan.refused.push(
      ...(await countLeft(tx, old, next, opts.tenantId)),
      ...(await countMissing(tx, old, next, opts.tenantId)),
      ...(await countOutside(tx, old, next, opts.tenantId)),
    );
    if (plan.refused.length) throw new MigrationError(plan.refused);
    if (old) await renameOldKeys(tx, old);
    const dropped = opts.model ? await dropSearchIndexes(tx, opts.model, next) : [];
    for (const op of plan.ops) {
      for (const stmt of op.sql) {
        try {
          await tx.exec(stmt);
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          throw new MigrationError([
            {
              target: op.summary ?? stmt.slice(0, 60),
              code:
                (e as { code?: string }).code === '23505' && /^CREATE UNIQUE/.test(stmt)
                  ? 'MG013'
                  : 'MG010',
              message: message.split('\n')[0]!,
            },
          ]);
        }
      }
    }
    const due = plan.ops.filter((op) => op.recompute !== undefined);
    if (due.length && !opts.model)
      throw new MigrationError([
        { target: due[0]!.summary!, code: 'MG011', message: 'recomputing needs the spec model' },
      ]);
    if (opts.model)
      for (const object of recomputeOrder(opts.model, [
        ...due.map((op) => op.recompute!),
        ...(old?.moved ?? []),
      ]))
        try {
          await recomputeObject(tx, opts.model, next, object);
        } catch (e) {
          if (!(e instanceof LimitError)) throw e;
          const target = due.find((op) => op.recompute === object)?.summary ?? object;
          throw new MigrationError([{ target, code: 'MG012', message: e.message }]);
        }
    await storeSnapshot(tx, next);
    if (!opts.model) return plan;
    await moveNames(tx, opts.model, [
      ...(await renamedBefore(tx, old, opts.model)),
      ...renamedIn(old, next),
    ]);
    await keepRenames(tx, opts.model);
    await keepNames(tx, opts.model);
    return { ...plan, search: { ...(await createSearchIndexes(tx, opts.model, next)), dropped } };
  });
}
