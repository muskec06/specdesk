// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Search indexes (D-202): a trigram index on the text `q=` matches, for every object with
 * search fields. They are only for speed: the query is the same without them, so a database
 * without pg_trgm (or a user who may not add it) works, slower. They depend on the database, not
 * only on the spec, so they are not part of the schema snapshot; a comment marks them as ours.
 */
import { createHash } from 'node:crypto';
import { searchFields, type SpecModel } from '@specdesk/spec';
import { haystack } from '../data/conditions.js';
import { ident, sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { pgName, type PhysicalSchema } from '../schema/physical.js';

const MARK = 'specdesk search';
const EXTENSION = 'pg_trgm';

export interface SearchIndexChange {
  /** Objects whose index is new. */
  created: string[];
  /** Names of indexes the spec no longer asks for. */
  dropped: string[];
  /** Why searches read every row although the server has pg_trgm. */
  problem?: string;
}

interface Wanted {
  object: string;
  index: string;
  table: string;
  expr: string;
}

function wanted(model: SpecModel, next: PhysicalSchema): Wanted[] {
  return model.objects.flatMap((o) => {
    const fields = searchFields(o);
    const table = next.tables.find((t) => t.object === o.name && !t.parent);
    if (!fields.length || !table) return [];
    const expr = haystack(fields, ident).text;
    const hash = createHash('sha256').update(expr).digest('hex').slice(0, 8);
    return [{ object: o.name, index: pgName(table.name, 'search', hash), table: table.name, expr }];
  });
}

/** What `db apply` would do, without doing it. */
export async function planSearchIndexes(
  db: Db,
  model: SpecModel,
  next: PhysicalSchema,
): Promise<{ create: Wanted[]; drop: string[]; schema?: string }> {
  const have = await db.query<{ name: string }>(sql`
    SELECT c.relname AS name FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${next.schema} AND c.relkind = 'i'
      AND obj_description(c.oid, 'pg_class') = ${MARK} ORDER BY 1`);
  const want = wanted(model, next);
  const names = new Set(have.map((h) => h.name));
  const drop = [...names].filter((n) => !want.some((w) => w.index === n));
  const [ext] = await db.query<{ available: boolean; schema: string | null }>(sql`
    SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = ${EXTENSION}) AS available,
      (SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
        WHERE e.extname = ${EXTENSION}) AS schema`);
  const usable = ext!.available || ext!.schema !== null;
  return {
    create: usable ? want.filter((w) => !names.has(w.index)) : [],
    drop,
    ...(ext!.schema === null ? {} : { schema: ext!.schema }),
  };
}

/** Drops the indexes the spec no longer asks for; before the migration changes their columns. */
export async function dropSearchIndexes(
  tx: Db,
  model: SpecModel,
  next: PhysicalSchema,
): Promise<string[]> {
  const { drop } = await planSearchIndexes(tx, model, next);
  for (const name of drop) await tx.query(sql`DROP INDEX ${ident(next.schema)}.${ident(name)}`);
  return drop;
}

/** Creates the missing ones, after the migration. A failure is reported, never thrown. */
export async function createSearchIndexes(
  tx: Db,
  model: SpecModel,
  next: PhysicalSchema,
): Promise<Omit<SearchIndexChange, 'dropped'>> {
  const plan = await planSearchIndexes(tx, model, next);
  const created: string[] = [];
  if (!plan.create.length) return { created };
  const firstLine = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0]!;
  let schema = plan.schema;
  try {
    if (schema === undefined) {
      await tx.transaction((t) => t.exec(`CREATE EXTENSION ${EXTENSION}`));
      schema = (await planSearchIndexes(tx, model, next)).schema!;
    }
    for (const w of plan.create) {
      const table = `${ident(next.schema).quoted}.${ident(w.table).quoted}`;
      await tx.transaction(async (t) => {
        await t.exec(
          `CREATE INDEX ${ident(w.index).quoted} ON ${table} USING gin ((${w.expr}) ${ident(schema!).quoted}.gin_trgm_ops) WHERE deleted_at IS NULL`,
        );
        await t.exec(
          `COMMENT ON INDEX ${ident(next.schema).quoted}.${ident(w.index).quoted} IS '${MARK}'`,
        );
        // Without statistics on the expression the planner guesses how many rows match.
        await t.exec(`ANALYZE ${table}`);
      });
      created.push(w.object);
    }
  } catch (e) {
    return { created, problem: firstLine(e) };
  }
  return { created };
}

/** Lines for `db plan` and `db apply`; none when there is nothing to say. */
export function searchIndexText(c: SearchIndexChange): string[] {
  const out: string[] = [];
  if (c.created.length) out.push(`search index: ${c.created.join(', ')}`);
  if (c.dropped.length) out.push(`search index dropped: ${c.dropped.join(', ')}`);
  if (c.problem !== undefined)
    out.push(
      `search index not made: ${c.problem}`,
      `  hint: search works, but reads every row; as a database admin run: CREATE EXTENSION ${EXTENSION}; then db apply again`,
    );
  return out;
}
