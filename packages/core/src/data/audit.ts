// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ObjectDef } from '@specdesk/spec';
import { join, sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import type { OldNames } from './old-names.js';
import { uuidv7 } from './uuid.js';

export type AuditAction =
  'insert' | 'update' | 'delete' | 'restore' | 'transition' | 'amend' | 'approval' | 'erase';

/**
 * Field → [old, new]. Scalar fields carry their values; table fields carry row
 * counts and appear when any row changed (D-035).
 */
export type Changes = Record<string, [unknown, unknown]>;

export type AuditEntry = {
  id: string;
  at: string;
  user_id: string | null;
  action: AuditAction;
  /** Workflow transition name (action 'transition' only, D-073). */
  transition?: string;
  /** Who the user stood in for (faz-24/03c). */
  behalf_of?: string;
  changes: Changes;
  /** What steps and options were called that the spec does not have any more. */
  names?: OldNames;
};

export const HISTORY_LIMIT = { default: 50, max: 500 } as const;

/** Changes between two versions of a record (undefined = no record). */
export function diffRecords(
  def: ObjectDef,
  before: Row | undefined,
  after: Row | undefined,
): Changes {
  const out: Changes = {};
  for (const f of def.fields) {
    const a = before?.[f.name] ?? null;
    const b = after?.[f.name] ?? null;
    if (f.type === 'table') {
      const ra = Array.isArray(a) ? a.map(rowContent) : [];
      const rb = Array.isArray(b) ? b.map(rowContent) : [];
      if (stable(ra) !== stable(rb)) out[f.name] = [ra.length, rb.length];
    } else if (stable(a) !== stable(b)) {
      out[f.name] = [a, b];
    }
  }
  // Which record took its place (D-250).
  if (def.workflow?.amend) {
    const [a, b] = [before?.['replaced_by'] ?? null, after?.['replaced_by'] ?? null];
    if (a !== b) out['replaced_by'] = [a, b];
  }
  return out;
}

/** Child row values without their position and id (ids change when rows are not re-sent). */
function rowContent(r: unknown): unknown {
  if (!r || typeof r !== 'object') return r;
  return Object.fromEntries(Object.entries(r as Row).filter(([k]) => k !== 'id' && k !== 'idx'));
}

function stable(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );
}

export async function writeAudit(
  tx: Db,
  e: {
    tenantId: string;
    userId: string | undefined;
    app: string;
    object: string;
    recordId: string;
    action: AuditAction;
    transition?: string;
    proposalId?: string;
    behalfOf?: string;
    importId?: string;
    changes: Changes;
  },
): Promise<void> {
  const entry = {
    id: uuidv7(),
    tenant_id: e.tenantId,
    user_id: e.userId,
    app: e.app,
    object: e.object,
    record_id: e.recordId,
    action: e.action,
    transition: e.transition,
    changes: e.changes,
    proposal_id: e.proposalId,
    behalf_of: e.behalfOf,
    import_id: e.importId,
  };
  await tx.query(sql`SELECT sd_core.audit_append(${JSON.stringify(entry)}::jsonb)`);
}

/**
 * Who ran, or approved, each of `names` on a record, at any time; with whom they stood in for. For
 * those of `fields`, which name a person: whoever took their own name out of it.
 */
export async function whoRan(
  db: Db,
  q: { tenantId: string; app: string; object: string; recordId: string },
  names: readonly string[],
  fields: readonly string[] = [],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (fields.length)
    for (const r of await db.query<{ field: string; id: string }>(sql`
      SELECT DISTINCT f.name AS field, p.id FROM sd_core.audit a,
        unnest(${[...fields]}::text[]) f(name), LATERAL (VALUES (a.user_id), (a.behalf_of)) p(id)
      WHERE a.tenant_id = ${q.tenantId} AND a.app = ${q.app} AND a.object = ${q.object}
        AND a.record_id = ${q.recordId} AND a.action <> 'insert'
        AND a.changes -> f.name ->> 0 = p.id::text`))
      out.set(r.field, [...(out.get(r.field) ?? []), r.id]);
  if (!names.length) return out;
  const rows = await db.query<{ transition: string; id: string }>(sql`
    SELECT DISTINCT a.transition, p.id FROM sd_core.audit a,
      LATERAL (VALUES (a.user_id), (a.behalf_of)) p(id)
    WHERE a.tenant_id = ${q.tenantId} AND a.app = ${q.app} AND a.object = ${q.object}
      AND a.record_id = ${q.recordId} AND a.action IN ('transition', 'approval')
      AND a.transition IN (${join(names.map((n) => sql`${n}`))}) AND p.id IS NOT NULL`);
  for (const r of rows) out.set(r.transition, [...(out.get(r.transition) ?? []), r.id]);
  return out;
}

export async function readAudit(
  db: Db,
  q: { tenantId: string; app: string; object: string; recordId: string; limit?: number },
): Promise<AuditEntry[]> {
  const limit = Math.min(
    Math.max(1, Math.trunc(q.limit ?? HISTORY_LIMIT.default)),
    HISTORY_LIMIT.max,
  );
  const rows = await db.query<
    AuditEntry & { transition: string | null; behalf_of: string | null }
  >(sql`SELECT id, at,
      user_id, action, transition, behalf_of, changes FROM sd_core.audit
    WHERE tenant_id = ${q.tenantId} AND app = ${q.app} AND object = ${q.object}
      AND record_id = ${q.recordId}
    ORDER BY at DESC, id DESC LIMIT ${limit}`);
  return rows.map(({ transition, behalf_of, ...e }) => ({
    ...e,
    ...(transition === null ? {} : { transition }),
    ...(behalf_of === null ? {} : { behalf_of }),
  }));
}
