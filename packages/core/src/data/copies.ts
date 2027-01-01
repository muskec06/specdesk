// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Keeps copies with `live: true` right (D-284). A save fills those of its own record and holds
 * the records it reads, so that nobody changes them meanwhile; a save of the source writes the
 * new value to every record that copies it, with the formulas and sums that read it, all in the
 * transaction of the save. As with counts: no version, history, hook or webhook of the copying
 * record. One in a locked state keeps what it says, and so does a personal value that was erased.
 */
import {
  computePlan,
  computeTop,
  copiesOver,
  isLocked,
  liveCopies,
  rollupsOver,
  type Field,
  type LiveCopy,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec';
import { ident, join, sql, unsafeRaw, type Sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import { publishMany } from '../live/live.js';
import type { PhysicalSchema } from '../schema/physical.js';
import type { Ctx } from './records.js';
import {
  RECOUNT,
  brokenLimit,
  recount,
  refuseLimit,
  refuseRules,
  same,
  withRows,
} from './rollups.js';

const BATCH = 1000;

/**
 * The live copies of one record that is written, put into `values`: all of a new one; else those
 * of a changed link, and all when the record comes out of a locked state.
 */
export async function fillCopies(
  tx: Db,
  model: SpecModel,
  physical: PhysicalSchema,
  tenantId: string,
  def: ObjectDef,
  values: Record<string, unknown>,
  before: Row | undefined,
): Promise<void> {
  const copies = liveCopies(model, def.name);
  if (!copies.length) return;
  for (const c of copies) Reflect.deleteProperty(values, c.field.name);
  const after = { ...before, ...values };
  const was = before !== undefined && isLocked(def, before);
  if (was && isLocked(def, after)) return;
  const due: LiveCopy[] = [];
  for (const c of copies) {
    const link = c.links[0]!.name;
    if (!before || !same(before[link], after[link])) due.push(c);
    // Open again: all but what was erased while it was closed.
    else if (was && !(c.field.personal && (await gone(tx, model, tenantId, def, before, c))))
      due.push(c);
  }
  if (!due.length) return;
  const read = await sources(tx, model, physical, tenantId, def, due, after);
  for (const c of due) {
    const value = read(c) ?? null;
    if (!before || !same(before[c.field.name], value)) values[c.field.name] = value;
  }
}

/**
 * As SQL: a personal copy was erased here while the source keeps it (a time of keeping, D-269).
 * It does not come back; a person linked since then, here or on the way, is somebody else.
 */
function erasedHere(
  app: string,
  def: ObjectDef,
  c: LiveCopy,
  at: { tenant: Sql; id: Sql; link: Sql },
): Sql {
  const [first, second] = c.links as [LiveCopy['links'][0], LiveCopy['links'][0]?];
  const moved = [
    sql`(b.object = ${def.name} AND b.record_id = a.record_id AND jsonb_exists(b.changes, ${first.name}))`,
    ...(second
      ? [
          sql`(b.object = ${first.to} AND b.record_id = ${at.link} AND jsonb_exists(b.changes, ${second.name}))`,
        ]
      : []),
  ];
  return sql`EXISTS (SELECT 1 FROM sd_core.audit a
    WHERE a.tenant_id = ${at.tenant} AND a.app = ${app} AND a.object = ${def.name}
      AND a.record_id = ${at.id} AND a.action = 'erase' AND jsonb_exists(a.changes, ${c.field.name})
      AND NOT EXISTS (SELECT 1 FROM sd_core.audit b
        WHERE b.tenant_id = a.tenant_id AND b.app = a.app AND b.at > a.at
          AND b.action <> 'erase' AND (${join(moved, ' OR ')})))`;
}

const gone = async (
  tx: Db,
  model: SpecModel,
  tenantId: string,
  def: ObjectDef,
  row: Row,
  c: LiveCopy,
): Promise<boolean> => {
  const [r] = await tx.query(
    sql`SELECT ${erasedHere(model.app.name, def, c, {
      tenant: sql`${tenantId}::uuid`,
      id: sql`${row['id'] as string}::uuid`,
      link: sql`${(row[c.links[0]!.name] as string | null) ?? null}::uuid`,
    })} AS gone`,
  );
  return r!['gone'] === true;
};

/** Reads the records `copies` lead to, and holds them until the transaction ends. */
async function sources(
  tx: Db,
  model: SpecModel,
  physical: PhysicalSchema,
  tenantId: string,
  def: ObjectDef,
  copies: LiveCopy[],
  doc: Record<string, unknown>,
): Promise<(c: LiveCopy) => unknown> {
  // A record that counts this one is locked by its recount anyway: two saves that shared it
  // first would wait for each other.
  const counts = new Set(rollupsOver(model, def.name).map((g) => g.parent.name));
  const one = async (object: string, id: string, lock: boolean): Promise<Row | undefined> =>
    (
      await tx.query(sql`SELECT * FROM ${ident(physical.schema, object)}
        WHERE id = ${id} AND tenant_id = ${tenantId} ${unsafeRaw(
          !lock ? '' : counts.has(object) ? 'FOR NO KEY UPDATE' : 'FOR SHARE',
        )}`)
    )[0];
  const held = new Set<string>();
  // With one link the reading itself holds; with two the far record first, as a save of it does.
  const direct = copies.every((c) => c.links.length === 1);
  for (;;) {
    const rows = new Map<string, Row | undefined>();
    const open: { object: string; id: string }[] = [];
    const out = new Map<LiveCopy, unknown>();
    for (const c of copies) {
      let at: Record<string, unknown> | undefined = doc;
      for (const { name, to } of c.links) {
        const id = at?.[name];
        if (typeof id !== 'string') {
          at = undefined;
          break;
        }
        const key = `${to}/${id}`;
        if (!rows.has(key)) {
          rows.set(key, await one(to, id, direct));
          if (!held.has(key)) open.push({ object: to, id });
        }
        at = rows.get(key);
      }
      out.set(c, at?.[c.from]);
    }
    if (direct || !open.length) return (c) => out.get(c);
    for (const { object, id } of open.reverse()) {
      await one(object, id, true);
      held.add(`${object}/${id}`);
    }
  }
}

/** The value of a copy as SQL, for the record `d`. */
function valueOf(physical: PhysicalSchema, def: ObjectDef, app: string, c: LiveCopy): Sql {
  const S = physical.schema;
  const { name } = c.field;
  const type = unsafeRaw(
    physical.tables.find((t) => t.name === def.name)!.columns.find((x) => x.name === name)!.type,
  );
  const [first, second] = c.links as [LiveCopy['links'][0], LiveCopy['links'][0]?];
  const value = second
    ? sql`(SELECT s.${ident(c.from)} FROM ${ident(S, first.to)} m
        JOIN ${ident(S, second.to)} s ON s.id = m.${ident(second.name)}
        WHERE m.id = d.${ident(first.name)})::${type}`
    : sql`(SELECT s.${ident(c.from)} FROM ${ident(S, first.to)} s
        WHERE s.id = d.${ident(first.name)})::${type}`;
  if (!c.field.personal) return value;
  return sql`CASE WHEN ${erasedHere(app, def, c, {
    tenant: sql`d.tenant_id`,
    id: sql`d.id`,
    link: sql`d.${ident(first.name)}`,
  })}
    THEN d.${ident(name)} ELSE ${value} END`;
}

/**
 * Writes the copies of the records that meet `where`, a batch after another, only where they
 * differ; `done` gets each batch as it was and as it is. A locked record keeps what it says, and
 * so does one that belongs to a locked record (D-403), but for what it reads of that record,
 * except: a new field (`fresh`) has nothing to keep, and what is `erased` at the source goes.
 */
export async function writeCopies(
  tx: Db,
  model: SpecModel,
  physical: PhysicalSchema,
  def: ObjectDef,
  copies: readonly LiveCopy[],
  where: Sql,
  done: (changes: { before: Row; after: Row }[]) => Promise<void>,
  mode?: 'fresh' | 'erased',
): Promise<void> {
  const table = sql`${ident(physical.schema, def.name)}`;
  const fresh = mode === 'fresh';
  const locked = mode === 'erased' ? undefined : def.workflow?.locked;
  const unlocked = locked?.length
    ? sql`(d.${ident(def.workflow!.field)} IS NULL OR d.${ident(def.workflow!.field)} <> ALL(${locked}::text[]))`
    : sql`true`;
  const part = def.fields.find((f) => f.belongs);
  const owner = mode === 'erased' ? undefined : model.objects.find((o) => o.name === part?.to);
  const closed = owner?.workflow?.locked;
  const free = closed?.length
    ? sql`${unlocked} AND NOT EXISTS (SELECT 1 FROM ${ident(physical.schema, owner!.name)} p
        WHERE p.id = d.${ident(part!.name)} AND p.${ident(owner!.workflow!.field)} = ANY(${closed}::text[]))`
    : unlocked;
  const cols = copies.map((c) => {
    const own = sql`d.${ident(c.field.name)}`;
    const value = valueOf(physical, def, model.app.name, c);
    const open = c.links.length === 1 && c.links[0]!.name === part?.name ? unlocked : free;
    return { name: c.field.name, own, value, may: fresh ? sql`${open} OR ${own} IS NULL` : open };
  });
  const differs = join(
    cols.map((c) => sql`((${c.may}) AND ${c.own} IS DISTINCT FROM ${c.value})`),
    ' OR ',
  );
  const sets = cols.map((c) =>
    fresh
      ? sql`${ident(c.name)} = CASE WHEN ${c.may} THEN ${c.value} ELSE ${c.own} END`
      : sql`${ident(c.name)} = ${c.value}`,
  );
  let last: string | undefined;
  for (;;) {
    const rows = await tx.query(sql`SELECT d.* FROM ${table} d
      WHERE (${where}) AND (${differs})${last === undefined ? sql`` : sql` AND d.id > ${last}`}
      ORDER BY d.id LIMIT ${BATCH} FOR NO KEY UPDATE OF d`);
    if (!rows.length) return;
    last = rows.at(-1)!['id'] as string;
    const after = new Map(
      (
        await tx.query(sql`UPDATE ${table} d SET ${join(sets)}
          WHERE d.id = ANY(${rows.map((r) => r['id'] as string)}::uuid[]) RETURNING d.*`)
      ).map((r) => [r['id'], r]),
    );
    await done(rows.map((before) => ({ before, after: after.get(before['id'])! })));
    if (rows.length < BATCH) return;
  }
}

/** What follows a batch of written copies: formulas, rules, counts, and who has it open. */
function settle(
  tx: Db,
  model: SpecModel,
  physical: PhysicalSchema,
  tenantId: string,
  def: ObjectDef,
  target: string,
  who?: Ctx,
  then?: (batch: { before: Row; after: Row }[]) => Promise<void>,
): (batch: { before: Row; after: Row }[]) => Promise<void> {
  const announce = publishMany(tx, model, def, { tenant: tenantId, action: RECOUNT });
  return async (batch) => {
    await formulas(tx, physical, def, batch, target, who);
    await then?.(batch);
    if (def.checks && who) {
      const docs = await withRows(
        tx,
        physical,
        def,
        batch.map((c) => c.after),
      );
      for (const [i, { before, after }] of batch.entries())
        await refuseRules(
          tx,
          model,
          def,
          { ...docs[i], ...before },
          { ...docs[i], ...after },
          target,
          who,
        );
    }
    await recount(tx, model, physical, tenantId, def.name, shown(def, batch), who);
    await announce(batch.filter((c) => c.after['deleted_at'] === null));
  };
}

/** A record opened again: what belongs to it catches up with what it copies. */
export async function reopened(
  tx: Db,
  model: SpecModel,
  physical: PhysicalSchema,
  tenantId: string,
  object: string,
  id: string,
  who?: Ctx,
): Promise<void> {
  for (const def of model.objects) {
    const link = def.fields.find((f) => f.belongs && f.to === object);
    const copies = link ? liveCopies(model, def.name) : [];
    if (!link || !copies.length) continue;
    await writeCopies(
      tx,
      model,
      physical,
      def,
      copies,
      sql`d.tenant_id = ${tenantId} AND d.${ident(link.name)} = ${id}`,
      settle(tx, model, physical, tenantId, def, `${def.name}.${link.name}`, who),
    );
  }
}

/**
 * After a save of records of `object`: the copies that read what changed. `who` is told the
 * record that stands in the way only when they may read it. `erased`: locked records follow too,
 * and it is told which fields of which records lost a value.
 */
export async function follow(
  tx: Db,
  model: SpecModel,
  physical: PhysicalSchema,
  tenantId: string,
  object: string,
  changes: { before: Row | undefined; after: Row | undefined }[],
  who?: Ctx,
  erased?: (def: ObjectDef, fields: Field[], ids: string[]) => Promise<void>,
): Promise<void> {
  for (const { def, items } of copiesOver(model, object)) {
    const copies = new Set<LiveCopy>();
    const reached: Sql[] = [];
    let target = '';
    for (const { copy, hop, reads } of items) {
      const ids = changes.flatMap(({ before, after }) =>
        before && after && !same(before[reads], after[reads]) ? [after['id'] as string] : [],
      );
      if (!ids.length) continue;
      const [first, second] = copy.links;
      const link = sql`d.${ident(first!.name)}`;
      const at = sql`= ANY(${ids}::uuid[])`;
      reached.push(
        hop === 1
          ? sql`${link} ${at}`
          : sql`${link} IN (SELECT id FROM ${ident(physical.schema, first!.to)}
              WHERE tenant_id = ${tenantId} AND ${ident(second!.name)} ${at})`,
      );
      // The new end of a way over two links is held, or a save of it now would miss these records
      // and this one would miss what that save writes.
      if (hop === 1 && second) {
        const ends = changes.flatMap(({ after }) =>
          typeof after?.[reads] === 'string' ? [after[reads]] : [],
        );
        const counts = rollupsOver(model, def.name).some((g) => g.parent.name === second.to);
        if (ends.length)
          await tx.query(sql`SELECT id FROM ${ident(physical.schema, second.to)}
            WHERE tenant_id = ${tenantId} AND id = ANY(${ends}::uuid[]) ORDER BY id
            ${unsafeRaw(counts ? 'FOR NO KEY UPDATE' : 'FOR SHARE')}`);
      }
      copies.add(copy);
      target ||= `${object}.${reads}`;
    }
    if (!copies.size) continue;
    await writeCopies(
      tx,
      model,
      physical,
      def,
      [...copies],
      sql`d.tenant_id = ${tenantId} AND (${join(reached, ' OR ')})`,
      settle(tx, model, physical, tenantId, def, target, who, async (batch) => {
        await erased?.(
          def,
          [...copies].map((c) => c.field),
          batch.map((c) => c.after['id'] as string),
        );
      }),
      erased ? 'erased' : undefined,
    );
  }
}

/** What counts of a changed record: nothing of one that is deleted or was replaced. */
const shown = (def: ObjectDef, batch: { before: Row; after: Row }[]) =>
  batch.filter(
    ({ after }) =>
      after['deleted_at'] === null && !(def.workflow?.amend && after['replaced_by'] !== null),
  );

/** The formulas of records whose copies changed; `after` gets their new values. */
async function formulas(
  tx: Db,
  physical: PhysicalSchema,
  def: ObjectDef,
  batch: { before: Row; after: Row }[],
  target: string,
  who: Ctx | undefined,
): Promise<void> {
  const { top } = computePlan(def);
  if (!top.length) return;
  const now = new Date();
  const docs = await withRows(
    tx,
    physical,
    def,
    batch.map((c) => c.after),
  );
  const out: Record<string, unknown>[] = [];
  for (const [i, { before, after }] of batch.entries()) {
    const values = computeTop(def, docs[i]!, now, { doc: { ...docs[i], ...before } });
    const broken = brokenLimit(def, values);
    if (broken) await refuseLimit(tx, def, before, broken, target, who);
    out.push({ id: after['id'], ...values });
  }
  const { columns } = physical.tables.find((t) => t.name === def.name)!;
  const names = Object.keys(out[0]!).filter((k) => k !== 'id');
  const typed = names.map(
    (n) => sql`${ident(n)} ${unsafeRaw(columns.find((c) => c.name === n)!.type)}`,
  );
  const rows = await tx.query(sql`UPDATE ${ident(physical.schema, def.name)} d
    SET ${join(names.map((n) => sql`${ident(n)} = v.${ident(n)}`))}
    FROM jsonb_to_recordset(${JSON.stringify(out)}::jsonb) AS v(id uuid, ${join(typed)})
    WHERE d.id = v.id RETURNING d.*`);
  const byId = new Map(rows.map((r) => [r['id'], r]));
  for (const c of batch) c.after = byId.get(c.after['id'])!;
}
