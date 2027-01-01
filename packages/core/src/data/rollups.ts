// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Keeps the fields that count or sum linked records right (D-279). A write of a counted record
 * locks the records it links to, counts again and stores the result with the formulas that read
 * it, all in the transaction of the write: of two people who take the last seat, the second one
 * counts after the first one is done. No version bump and no history entry: nobody edited the
 * record, and an open form of it can still be saved.
 */
import {
  brokenChecks,
  checkText,
  computePlan,
  computeTop,
  rollupsOf,
  rollupsOver,
  type Field,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec';
import { ident, join, sql, unsafeRaw, type Sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import { publishLive, rowOf } from '../live/live.js';
import type { PhysicalSchema, Table } from '../schema/physical.js';
import { rowCondition } from './conditions.js';
import { covers } from './linked.js';
import { access, mayReadField } from './permissions.js';
import type { Ctx } from './records.js';
import { ValidationError } from './validate.js';

/** The action of the live event of a record whose counts changed. */
export const RECOUNT = 'recount';

/** The counts and sums of some records of `def`, by id; one without linked records has 0. */
export async function countsOf(
  tx: Db,
  model: SpecModel,
  physical: PhysicalSchema,
  def: ObjectDef,
  ids: string[],
): Promise<Map<string, Record<string, unknown>>> {
  const fields = rollupsOf(def);
  const zero = Object.fromEntries(fields.map((f) => [f.name, 0]));
  const out = new Map(ids.map((id) => [id, { ...zero } as Record<string, unknown>]));
  const table = (name: string): Table => physical.tables.find((t) => t.name === name)!;
  const own = table(def.name);
  for (const key of new Set(fields.map((f) => `${f.rollup.object}.${f.rollup.link}`))) {
    const group = fields.filter((f) => `${f.rollup.object}.${f.rollup.link}` === key);
    const { object, link } = group[0]!.rollup;
    const counted = model.objects.find((o) => o.name === object)!;
    const col = (f: string) => sql`c.${ident(f)}`;
    const value = (f: (typeof group)[number]): Sql => {
      const { field, where } = f.rollup;
      const met =
        where === undefined
          ? undefined
          : rowCondition(counted, table(object), [{ where }], {}, col);
      const some = met ? sql` FILTER (WHERE ${met})` : sql``;
      const type = unsafeRaw(own.columns.find((c) => c.name === f.name)!.type);
      return field === undefined
        ? sql`(count(*)${some})::int AS ${ident(f.name)}`
        : sql`coalesce(sum(${col(field)})${some}, 0)::${type} AS ${ident(f.name)}`;
    };
    // Parts of a replaced record count there only.
    const part = counted.fields.find((f) => f.revisable);
    const current =
      part && part.name !== link
        ? sql` AND NOT EXISTS (SELECT 1 FROM ${ident(physical.schema, part.to!)} w
            WHERE w.id = ${col(part.name)} AND w.replaced_by IS NOT NULL)`
        : sql``;
    const rows = await tx.query(sql`SELECT ${col(link)} AS sd_id, ${join(group.map(value))}
      FROM ${ident(physical.schema, object)} c
      WHERE ${col(link)} = ANY(${ids}::uuid[]) AND c.deleted_at IS NULL${
        counted.workflow?.amend ? sql` AND c.replaced_by IS NULL` : sql``
      }${current} GROUP BY 1`);
    for (const { sd_id, ...values } of rows) Object.assign(out.get(sd_id as string)!, values);
  }
  return out;
}

export interface BrokenLimit {
  field: Field;
  rule: string;
  /** What the field would hold. */
  value: unknown;
}

/** A limit (`min`, `max`, …) the new value of a stored field breaks, as words. */
export function brokenLimit(def: ObjectDef, row: Row): BrokenLimit | undefined {
  for (const field of def.fields) {
    const v = row[field.name];
    if (v === null || v === undefined || !(field.rollup ?? field.computed ?? field.worked))
      continue;
    const n = Number(v);
    const { min, max, gt, lt } = field;
    const rule =
      min !== undefined && n < min
        ? `at least ${min}`
        : max !== undefined && n > max
          ? `at most ${max}`
          : gt !== undefined && n <= gt
            ? `above ${gt}`
            : lt !== undefined && n >= lt
              ? `below ${lt}`
              : undefined;
    if (rule) return { field, rule, value: v };
  }
  return undefined;
}

/** `'seats_left' must be at least 0, not -2 (now 7)`: what there is now says how much is left. */
export function limitWords({ field, rule, value }: BrokenLimit, now: unknown): string {
  // An amount is stored with four decimals.
  const say = (v: unknown) => String(v).replace(/(\.\d\d+?)0+$/, '$1');
  const found = now === null || now === undefined ? '' : ` (now ${say(now)})`;
  return `'${field.name}' must be ${rule}, not ${say(value)}${found}`;
}

/** What a message calls a record: its number, else its title; without both its id. */
export function nameOf(def: ObjectDef, row: Row): string {
  const title = def.fields.find((f) => f.name === def.title_field);
  const own = def.naming === undefined && title && !title.read ? row[title.name] : undefined;
  return String(own ?? row['record_name'] ?? row['id']);
}

/** The rows with their child rows, as far as a formula of the object can read them. */
export async function withRows(
  tx: Db,
  physical: PhysicalSchema,
  def: ObjectDef,
  rows: Row[],
): Promise<Row[]> {
  const docs = rows.map((r) => ({ ...r }));
  if (!computePlan(def).top.length && !def.checks) return docs;
  for (const t of physical.tables.filter((x) => x.object === def.name && x.parent)) {
    const kids = await tx.query(sql`SELECT * FROM ${ident(physical.schema, t.name)}
      WHERE parent_id = ANY(${rows.map((r) => r['id'] as string)}::uuid[]) ORDER BY parent_id, idx`);
    for (const d of docs) d[t.parent!.field] = kids.filter((k) => k['parent_id'] === d['id']);
  }
  return docs;
}

/** DV028: a change elsewhere breaks a limit of the record `row`, named to `who` may read it. */
export async function refuseLimit(
  tx: Db,
  def: ObjectDef,
  row: Row,
  broken: BrokenLimit,
  target: string,
  who: Ctx | undefined,
): Promise<never> {
  return refuse(
    tx,
    def,
    row,
    broken.field,
    limitWords(broken, row[broken.field.name]),
    target,
    who,
  );
}

async function refuse(
  tx: Db,
  def: ObjectDef,
  row: Row,
  field: Field,
  why: string,
  target: string,
  who: Ctx | undefined,
): Promise<never> {
  const named =
    !who ||
    (mayReadField(field, who.roles) &&
      (await covers(tx, def, access(def, who.roles, 'read'), row, {
        userId: who.userId,
        now: new Date(),
      })));
  throw new ValidationError([
    {
      target,
      code: 'DV028',
      message: named
        ? `${nameOf(def, row)} does not allow it: ${why}`
        : 'a linked record does not allow it',
    },
  ]);
}

/**
 * DV028: a count or a copy that changed breaks a rule of its record (`checks`, D-289). Only for a
 * write of somebody (`who`): what the platform erases or removes for good is not held up.
 */
export async function refuseRules(
  tx: Db,
  model: SpecModel,
  def: ObjectDef,
  before: Row,
  after: Row,
  target: string,
  who: Ctx | undefined,
): Promise<void> {
  if (!def.checks || !who || after['deleted_at'] !== null) return;
  const now = new Date();
  // One that was broken already is not made worse by saying no here: a place can still be freed.
  const was = new Set(brokenChecks(def, before, undefined, now));
  const rule = brokenChecks(def, after, before, now).find((c) => !was.has(c));
  if (!rule) return;
  const field = def.fields.find((f) => f.name === rule.field)!;
  const says = checkText(rule, model.app.languages?.[0]);
  await refuse(tx, def, before, field, says, target, who);
}

/**
 * Counts again for some records of `def`; `target` is the field a refusal is about. It names the
 * record and its field only to `who` may read them.
 */
export async function recountRecords(
  tx: Db,
  model: SpecModel,
  physical: PhysicalSchema,
  tenantId: string,
  def: ObjectDef,
  ids: string[],
  target: string,
  who?: Ctx,
): Promise<void> {
  const table = sql`${ident(physical.schema, def.name)}`;
  // Locked first and counted after: a count in the same statement would not see what the
  // transaction it waited for has written.
  const rows = await tx.query(sql`SELECT * FROM ${table}
    WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[]) ORDER BY id FOR NO KEY UPDATE`);
  if (!rows.length) return;
  const counts = await countsOf(
    tx,
    model,
    physical,
    def,
    rows.map((r) => r['id'] as string),
  );
  const docs = await withRows(tx, physical, def, rows);
  for (const [i, before] of rows.entries()) {
    const id = before['id'] as string;
    const values = counts.get(id)!;
    Object.assign(
      values,
      computeTop(def, { ...docs[i], ...values }, new Date(), { doc: docs[i]! }),
    );
    const broken = brokenLimit(def, values);
    if (broken) await refuseLimit(tx, def, before, broken, target, who);
    const sets = Object.entries(values).map(([k, v]) => sql`${ident(k)} = ${v ?? null}`);
    const [after] = await tx.query(
      sql`UPDATE ${table} SET ${join(sets)} WHERE id = ${id} RETURNING *`,
    );
    if (Object.keys(values).every((k) => same(before[k], after![k]))) continue;
    await refuseRules(tx, model, def, docs[i]!, { ...docs[i], ...after }, target, who);
    if (after!['deleted_at'] !== null) continue;
    await publishLive(tx, {
      tenant: tenantId,
      app: model.app.name,
      object: def.name,
      id,
      kind: 'record',
      action: RECOUNT,
      by: null,
      ...(await rowOf(tx, def, [after, before])),
    });
  }
}

export const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * After a write of records of `object`: counts again where they link to, before and after. A
 * record that is not there (new, deleted, replaced) is undefined.
 */
export async function recount(
  tx: Db,
  model: SpecModel,
  physical: PhysicalSchema,
  tenantId: string,
  object: string,
  changes: { before?: Row | undefined; after?: Row | undefined }[],
  who?: Ctx,
  /** Counted once by whoever deletes or restores it with its parts. */
  except?: { object: string; id: string },
): Promise<void> {
  const parents = new Map<ObjectDef, { ids: Set<string>; at: string }>();
  const own = model.objects.find((o) => o.name === object);
  for (const g of rollupsOver(model, object))
    for (const { before, after } of changes) {
      if (before && after && [g.link, ...g.reads].every((f) => same(before[f], after[f]))) continue;
      // The field that was changed: the link, or one the count looks at.
      const moved =
        before && after && same(before[g.link], after[g.link])
          ? g.reads.find((n) => {
              const f = own?.fields.find((x) => x.name === n);
              return f && !same(before[n], after[n]) && mayReadField(f, who?.roles);
            })
          : undefined;
      for (const row of [before, after]) {
        const id = row?.[g.link];
        if (typeof id !== 'string') continue;
        if (except && id === except.id && g.parent.name === except.object) continue;
        if (!parents.has(g.parent)) parents.set(g.parent, { ids: new Set(), at: moved ?? g.link });
        parents.get(g.parent)!.ids.add(id);
      }
    }
  for (const [def, { ids, at }] of parents)
    await recountRecords(tx, model, physical, tenantId, def, [...ids], `${object}.${at}`, who);
}
