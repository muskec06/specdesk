// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Field, ObjectDef } from '@specdesk/spec';
import { join, sql, type Sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import type { OldNames } from './old-names.js';
import { uuidv7 } from './uuid.js';
import { ADMIN_ROLE } from '../platform/service.js';

export type AuditAction =
  'insert' | 'update' | 'delete' | 'restore' | 'transition' | 'amend' | 'approval' | 'erase';

/**
 * What happened to one row of a table, by its number (that before for one that went): only `is` for
 * a new one, only `was` for one that went, and of a changed one the fields that changed. What the
 * row is called (`rowName`) is there too, the same on both sides.
 */
export interface LineChange {
  n: number;
  was?: Row;
  is?: Row;
}

/**
 * Field → [old, new]. Scalar fields carry their values; table fields carry row counts and appear
 * when any row changed (D-035), and since faz-41/02b say which: none when only their order did. The
 * last one may be `{ more }`: so many are not kept.
 */
export type Changes = Record<
  string,
  [unknown, unknown] | [unknown, unknown, (LineChange | { more: number })[]]
>;

/** An entry is no second copy of a long table: so many rows, and so many characters. */
const LINES_MAX = 50;
const LINES_TEXT = 20_000;
/** The name of a row that is kept beside its change. */
const NAME_MAX = 80;

export function keptLines(all: readonly LineChange[]): (LineChange | { more: number })[] {
  const out: LineChange[] = [];
  let size = 0;
  for (const l of all) {
    size += JSON.stringify(l).length;
    if (out.length === LINES_MAX || size > LINES_TEXT) break;
    out.push(l);
  }
  return out.length < all.length ? [...out, { more: all.length - out.length }] : out;
}

/** The rows by their id; those sent without one by what they say, then by their place. */
function diffLines(
  before: readonly unknown[],
  after: readonly unknown[],
  name?: string,
): LineChange[] {
  const rows = (list: readonly unknown[]) =>
    list.map((r, i) => {
      const row = rowContent(r) as Row;
      return { n: i + 1, id: (r as Row | null)?.['id'], row, text: stable(row) };
    });
  type Line = ReturnType<typeof rows>[number];
  const [old, now] = [rows(before), rows(after)];
  const pairs = new Map<Line, Line>();
  const left = new Set(old);
  const pair = (key: (l: Line) => unknown) => {
    const by = new Map<unknown, Line[]>();
    for (const o of left) by.set(key(o), [...(by.get(key(o)) ?? []), o]);
    for (const l of now) {
      const o = pairs.has(l) ? undefined : by.get(key(l))?.shift();
      if (!o) continue;
      pairs.set(l, o);
      left.delete(o);
    }
  };
  pair((l) => l.id ?? l);
  pair((l) => l.text);
  pair((l) => l.n);
  const out: LineChange[] = [...left].map((o) => ({ n: o.n, was: filled(o.row) }));
  for (const l of now) {
    const o = pairs.get(l);
    if (!o) {
      out.push({ n: l.n, is: filled(l.row) });
      continue;
    }
    if (o.text === l.text) continue;
    const keys = [...new Set([...Object.keys(o.row), ...Object.keys(l.row)])].filter(
      (k) => stable(o.row[k] ?? null) !== stable(l.row[k] ?? null),
    );
    const of = (row: Row) => Object.fromEntries(keys.map((k) => [k, row[k] ?? null]));
    if (!keys.length) continue;
    const called = name ? l.row[name] : undefined;
    // A long text is no name, and cut it would hide from erasing.
    if (typeof called === 'string' && called.length <= NAME_MAX && !keys.includes(name!))
      keys.unshift(name!);
    out.push({ n: l.n, was: of(o.row), is: of(l.row) });
  }
  return out;
}

/** The column that says which row it is: the first link or text people see. */
const rowName = (table: Field): string | undefined =>
  table.fields?.find((f) => !f.hidden && (f.type === 'link' || f.type === 'text'))?.name;

const filled = (row: Row): Row =>
  Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null && v !== undefined));

/** `FROM` items for the sides (`s.o`) of the rows an entry `value` of `changes` tells of. */
export const lineSides = (value: Sql): Sql => sql`jsonb_array_elements(
    CASE WHEN jsonb_typeof(${value} -> 2) = 'array' THEN ${value} -> 2 ELSE '[]'::jsonb END) l(v),
  LATERAL (VALUES (l.v -> 'was'), (l.v -> 'is')) s(o)`;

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
      if (stable(ra) === stable(rb)) continue;
      out[f.name] = [ra.length, rb.length];
      // Of a new or deleted record the numbers do: no other field says more in the history.
      if (before && after)
        out[f.name] = [
          ra.length,
          rb.length,
          keptLines(diffLines((a ?? []) as unknown[], (b ?? []) as unknown[], rowName(f))),
        ];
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

/** What the history may call something of today's spec: its fields, also by the name before. */
export const knownKeys = (def: ObjectDef): string[] => [
  'record_name',
  'replaced_by',
  ...def.fields.flatMap((f) => [f.name, ...(f.renamed_from ? [f.renamed_from] : [])]),
];

/**
 * Changes without the fields the spec does not have any more. Who could read those is not known
 * now, so only administrators see them, and code that asks without roles.
 */
export function withoutGone(def: ObjectDef, roles: readonly string[] | undefined, c: Changes) {
  const all = !roles || roles.includes(ADMIN_ROLE);
  const known = new Set(all ? [] : knownKeys(def));
  return Object.fromEntries(
    Object.entries(c).filter(([k]) => (all ? k !== COPY_OF : known.has(k))),
  );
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

/** In the history of a part of a correction: the one it is a copy of, for who did what there. */
export const COPY_OF = '_copy_of';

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
  const at = sql`a.tenant_id = ${q.tenantId} AND a.app = ${q.app} AND a.object = ${q.object}`;
  // A part that came along with a correction was prepared by whoever prepared the first one.
  const ids = (
    await db.query<{ id: string }>(sql`WITH RECURSIVE same(id) AS (SELECT ${q.recordId}::uuid
      UNION SELECT (a.changes -> ${COPY_OF} ->> 1)::uuid FROM sd_core.audit a
        JOIN same ON a.record_id = same.id
        WHERE ${at} AND a.action = 'insert' AND a.changes ? ${COPY_OF})
      SELECT id FROM same`)
  ).map((r) => r.id);
  if (fields.length)
    for (const r of await db.query<{ field: string; id: string }>(sql`
      SELECT DISTINCT f.name AS field, p.id FROM sd_core.audit a,
        unnest(${[...fields]}::text[]) f(name), LATERAL (VALUES (a.user_id), (a.behalf_of)) p(id)
      WHERE ${at} AND a.record_id = ANY(${ids}::uuid[]) AND a.action <> 'insert'
        AND a.changes -> f.name ->> 0 = p.id::text`))
      out.set(r.field, [...(out.get(r.field) ?? []), r.id]);
  if (!names.length) return out;
  const rows = await db.query<{ transition: string; id: string }>(sql`
    SELECT DISTINCT a.transition, p.id FROM sd_core.audit a,
      LATERAL (VALUES (a.user_id), (a.behalf_of)) p(id)
    WHERE ${at} AND a.record_id = ANY(${ids}::uuid[]) AND a.action IN ('transition', 'approval')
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
