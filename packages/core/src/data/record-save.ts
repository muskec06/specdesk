// SPDX-License-Identifier: AGPL-3.0-or-later
/** The write half of an insert and an update, corrections, and what stands in the way of a restore. */
import {
  EMAIL_ON_CREATE,
  isLocked,
  mayReadField,
  rollupsOf,
  type Field,
  type ObjectDef,
} from '@specdesk/spec';
import { ident, join, sql, type Sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import { queueEmails } from '../notify/emails.js';
import { hasComputed } from './compute.js';
import { rowCondition } from './conditions.js';
import { follow } from './copies.js';
import { DataError } from './errors.js';
import { correctedName, recordName } from './naming.js';
import { access } from './permissions.js';
import type { RecordBase } from './record-base.js';
import {
  guard,
  missingOrConflict,
  stored,
  unseen,
  visible,
  type ObjectInfo,
} from './record-base.js';
import type { RecordHooks } from './record-hooks.js';
import type { RecordLinks } from './record-links.js';
import type { Ctx, Doc } from './record-types.js';
import type { RecordValues } from './record-values.js';
import { recount, recountRecords } from './rollups.js';
import type { Represented } from './stand-ins.js';
import { validateRecord, type FieldIssue } from './validate.js';

export function createSaves(
  base: RecordBase,
  links: RecordLinks,
  derived: RecordValues,
  hooked: RecordHooks,
) {
  const {
    model,
    opts,
    clock,
    readOf,
    physical,
    app,
    audit,
    objects,
    info,
    ref,
    rowScope,
    checkRowRule,
    split,
    writeChildren,
    amends,
    read,
  } = base;
  const { checkLinks, fillFetched } = links;
  const { withComputed, copied, copiedAgain, askRules, askOthers, checkTree } = derived;
  const { runHooks, beforeSave } = hooked;

  /** What stands in the way of a restore; `id` is a deleted record, locked by the caller. */
  async function restoreIssues(tx: Db, ctx: Ctx, o: ObjectInfo, id: string): Promise<FieldIssue[]> {
    const object = o.def.name;
    const issues: FieldIssue[] = [];
    // A field the caller cannot read is not named.
    const at = (f: Field, sub?: Field) =>
      mayReadField(f, ctx.roles) && (!sub || mayReadField(sub, ctx.roles))
        ? `${object}.${f.name}${sub ? `.${sub.name}` : ''}`
        : object;
    const readable = (t: ObjectInfo) =>
      rowCondition(t.def, t.table, readOf(ctx, t.def), { userId: ctx.userId }) ?? sql`true`;
    for (const names of [
      ['record_name'],
      ...o.def.fields.filter((f) => f.unique).map((f) => [f.name]),
      ...(o.def.unique ?? []),
    ]) {
      const name = names[0]!;
      const others = amends(o) && name !== 'record_name' ? sql` AND replaced_by IS NULL` : sql``;
      const same = names.map((n) => {
        const col = ident(n);
        return sql` AND ${col} = (SELECT x.${col} FROM ${ref(o.table)} x WHERE x.id = ${id})`;
      });
      const [r] = await tx.query<{ value: unknown; name: string; seen: boolean }>(
        sql`SELECT ${ident(name)} AS value, record_name AS name, (${readable(o)}) AS seen FROM ${ref(o.table)}
          WHERE tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${others}${join(same, '')}`,
      );
      if (!r) continue;
      const f = o.def.fields.find((x) => x.name === name);
      // Several values are not written out: a link would show its id.
      const hidden = names.length > 1 || (f && !mayReadField(f, ctx.roles));
      issues.push({
        target: f ? at(f) : `${object}.record_name`,
        code: 'DV023',
        message: `${hidden ? 'a value' : `'${String(r.value)}'`} is now used by ${r.seen ? r.name : 'another record'}`,
      });
    }
    // A link to a record deleted before this one was there when this one was deleted.
    const own = o.def.fields.map((f) => ({ f, sub: undefined as Field | undefined }));
    const rows = o.def.fields.flatMap((f) => (f.fields ?? []).map((sub) => ({ f, sub })));
    for (const { f, sub } of [...own, ...rows]) {
      const link = sub ?? f;
      const t = link.type === 'link' && link.to ? objects.get(link.to) : undefined;
      if (!t) continue;
      const ids = sub
        ? sql`SELECT c.${ident(sub.name)} FROM ${ref(o.children.get(f.name)!)} c WHERE c.parent_id = ${id}`
        : sql`SELECT x.${ident(f.name)} FROM ${ref(o.table)} x WHERE x.id = ${id}`;
      const gone = await tx.query<{ name: string; seen: boolean }>(
        sql`SELECT record_name AS name, (${readable(t)}) AS seen FROM ${ref(t.table)}
          WHERE tenant_id = ${ctx.tenantId} AND id IN (${ids})
            AND deleted_at > (SELECT x.deleted_at FROM ${ref(o.table)} x WHERE x.id = ${id})
          ORDER BY record_name`,
      );
      for (const r of gone)
        issues.push({
          target: at(f, sub),
          code: 'DV024',
          message: `${r.seen ? `${t.def.name} ${r.name}` : `a ${t.def.name}`} was deleted too`,
        });
    }
    return issues;
  }

  /** Whether somebody who is stood in for may read the record: nobody does more than they may. */
  async function sees(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    id: string,
    p: Represented,
  ): Promise<boolean> {
    const as: Ctx = { tenantId: ctx.tenantId, userId: p.id, roles: p.roles };
    const a = access(o.def, p.roles, 'read');
    return a !== 'none' && (await read(tx, as, o.def.name, id, rowScope(as, o, a))) !== undefined;
  }

  /** DA019: the state of the record locks it (D-253). Trusted code, such as a hook, still writes. */
  function refuseLocked(ctx: Ctx, o: ObjectInfo, doc: Record<string, unknown>): void {
    if (ctx.roles && isLocked(o.def, doc))
      throw new DataError(
        o.def.name,
        'DA019',
        `locked in state '${String(doc[o.def.workflow!.field])}'`,
      );
  }

  /** The record the caller made under this key; DA020 when the key stands for anything else. */
  async function madeBefore(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    key: string,
  ): Promise<Doc | undefined> {
    const object = o.def.name;
    // Two tries at once: the second one waits for the first one's record.
    await tx.query(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`key ${key}`}, 0))`);
    const [row] = await tx.query<{ mine: boolean }>(sql`SELECT tenant_id = ${ctx.tenantId}
        AND created_by IS NOT DISTINCT FROM ${ctx.userId ?? null}::uuid AS mine
      FROM ${ref(o.table)} WHERE id = ${key}`);
    const doc = row?.mine ? await read(tx, ctx, object, key) : undefined;
    if (doc) return doc;
    const [gone] = row
      ? [row]
      : await tx.query(sql`SELECT id FROM sd_core.audit WHERE tenant_id = ${ctx.tenantId}
          AND app = ${app} AND object = ${object} AND record_id = ${key} LIMIT 1`);
    if (gone) throw new DataError(object, 'DA020', 'this key made a record before');
    return undefined;
  }

  /** DA018: the record can no longer be changed; names the one that took its place. */
  async function replacedError(tx: Db, ctx: Ctx, o: ObjectInfo, by: unknown): Promise<DataError> {
    const [r] = await tx.query<{ name: string }>(
      sql`SELECT record_name AS name FROM ${ref(o.table)} WHERE id = ${by} AND tenant_id = ${ctx.tenantId}`,
    );
    return new DataError(o.def.name, 'DA018', `replaced by ${r?.name ?? 'a corrected record'}`);
  }

  /** Whether the object has fields that count others. */
  const counted = (def: ObjectDef): boolean => rollupsOf(def).length > 0;

  /** Whether other records change values of the object's records without a new version. */
  const moved = (def: ObjectDef): boolean => def.fields.some((f) => f.rollup ?? f.live);

  /** Counts again where the record links to (D-279). */
  const recounts = (
    tx: Db,
    ctx: Ctx,
    object: string,
    before: Row | undefined,
    after: Row | undefined,
  ): Promise<void> =>
    guard(info(object).table, object, () =>
      recount(tx, model, physical, ctx.tenantId, object, [{ before, after }], opts.asker ?? ctx),
    );

  /**
   * Points a record at the corrected one that takes its place (`to` null: it is gone again). What
   * comes back on a rhythm goes along: the next one is a copy of the record that counts.
   */
  async function setReplaced(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    id: string,
    from: string | null,
    to: string | null,
    version?: number,
  ): Promise<boolean> {
    const object = o.def.name;
    const at = version === undefined ? sql`` : sql` AND version = ${version}`;
    const [row] = await guard(o.table, object, () =>
      tx.query(sql`UPDATE ${ref(o.table)} SET replaced_by = ${to}, version = version + 1,
          updated_at = now(), updated_by = ${ctx.userId ?? null}
        WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL
          AND replaced_by IS NOT DISTINCT FROM ${from}::uuid${at} RETURNING *`),
    );
    if (!row) return false;
    // Only one of the two counts.
    await recounts(tx, ctx, object, to ? row : undefined, to ? undefined : row);
    await audit(tx, ctx, object, id, 'amend', { ...row, replaced_by: from }, visible(row));
    if (o.def.repeat)
      await tx.query(sql`UPDATE sd_core.repeats SET record_id = ${to ?? id}
        WHERE tenant_id = ${ctx.tenantId} AND app = ${app} AND object = ${object}
          AND record_id = ${from ?? id}`);
    return true;
  }

  /** Takes the place of the corrected record again, for a restore; what stands in the way. */
  async function reclaim(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    old: string,
    id: string,
  ): Promise<FieldIssue[]> {
    if (await setReplaced(tx, ctx, o, old, null, id)) return [];
    const [r] = await tx.query<{ name: string; by: string | null }>(
      sql`SELECT x.record_name AS name, y.record_name AS by FROM ${ref(o.table)} x
        LEFT JOIN ${ref(o.table)} y ON y.id = x.replaced_by
        WHERE x.id = ${old} AND x.tenant_id = ${ctx.tenantId}`,
    );
    if (!r) return []; // removed for good since
    const target = `${o.def.name}.amends`;
    return [
      r.by
        ? { target, code: 'DV026', message: `${r.name} was replaced by ${r.by} since` }
        : { target, code: 'DV024', message: `${o.def.name} ${r.name} was deleted too` },
    ];
  }

  /** The write half of an insert: links, fetch, compute, hooks, name, rows, audit, after_save. */
  async function create(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    id: string,
    checked: ReturnType<typeof validateRecord>,
    at: Date | undefined,
    /** The record a corrected one replaces. */
    old?: Doc,
  ): Promise<Doc> {
    const object = o.def.name;
    await checkLinks(tx, ctx, o.def, checked, undefined, at);
    await fillFetched(tx, ctx, o.def, checked.values, undefined);
    await copied(tx, ctx, o.def, checked.values, undefined);
    const now = at ?? clock();
    for (const f of rollupsOf(o.def)) checked.values[f.name] = 0; // nothing links to it yet
    if (hasComputed(o.def)) withComputed(ctx, o.def, checked.values, undefined, now);
    await beforeSave(tx, ctx, o.def, checked.values, undefined, now);
    await copiedAgain(tx, ctx, o.def, checked.values, undefined, now);
    const { cols, children } = split(object, o, checked.values);
    const names = [
      'id',
      'tenant_id',
      'record_name',
      'created_by',
      'updated_by',
      ...(old ? ['amends'] : []),
      ...cols.map(([k]) => k),
    ];
    const name = old
      ? o.def.naming === undefined
        ? id
        : await correctedName(old, async (n) => {
            const [r] = await tx.query(sql`SELECT id FROM ${ref(o.table)}
              WHERE tenant_id = ${ctx.tenantId} AND record_name = ${n}`);
            return r !== undefined;
          })
      : await recordName(tx, ctx.tenantId, o.def, checked.values, id, now);
    const values = [
      id,
      ctx.tenantId,
      name,
      ctx.userId ?? null,
      ctx.userId ?? null,
      ...(old ? [old.id] : []),
      ...cols.map(([, v]) => stored(v)),
    ];
    await guard(
      o.table,
      object,
      () =>
        tx.query(
          sql`INSERT INTO ${ref(o.table)} (${join(names.map((n) => ident(n)))}) VALUES (${join(values)})`,
        ),
      unseen(ctx, o.def),
    );
    await checkRowRule(tx, ctx, o, id, 'create');
    for (const [t, rows] of children) await writeChildren(tx, ctx, object, id, t, rows);
    const doc = (await read(tx, ctx, object, id))!;
    askRules(ctx, o.def, doc, undefined, now);
    await askOthers(tx, ctx, o.def, doc, undefined, now);
    await recounts(tx, ctx, object, undefined, doc);
    await audit(tx, ctx, object, id, 'insert', undefined, doc);
    await runHooks(tx, ctx, object, 'after_save', structuredClone(doc));
    // A thousand imported rows are no thousand new customers to write to.
    if (o.def.emails && !old && !ctx.import)
      await queueEmails(
        tx,
        model,
        physical,
        { tenantId: ctx.tenantId, userId: ctx.userId, def: o.def, recordId: id, now },
        EMAIL_ON_CREATE,
      );
    return doc;
  }

  /**
   * The write half of an update (and of a transition): fetch, compute, hooks, UPDATE with
   * the version check, child rows, audit, after_save.
   */
  async function save(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    object: string,
    id: string,
    values: Record<string, unknown>,
    before: Doc | undefined,
    version: number,
    scope: Sql,
    at: Date | undefined,
    transition?: string,
  ): Promise<Doc> {
    const now = at ?? clock();
    if (before) {
      await fillFetched(tx, ctx, o.def, values, before);
      await copied(tx, ctx, o.def, values, before);
      if (hasComputed(o.def)) withComputed(ctx, o.def, values, before, now);
      if (transition !== undefined)
        await beforeSave(tx, ctx, o.def, values, before, now, `transition:${transition}`);
      await beforeSave(tx, ctx, o.def, values, before, now);
      await copiedAgain(tx, ctx, o.def, values, before, now);
    }
    await checkTree(tx, ctx, o, id, values, before);
    const { cols, children } = split(object, o, values);
    const sets = [
      ...cols.map(([k, v]) => sql`${ident(k)} = ${stored(v)}`),
      sql`version = version + 1`,
      sql`updated_at = now()`,
      sql`updated_by = ${ctx.userId ?? null}`,
    ];
    const done = await guard(
      o.table,
      object,
      () =>
        tx.query(sql`UPDATE ${ref(o.table)} SET ${join(sets)}
            WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL AND version = ${version}${scope}
            RETURNING id`),
      unseen(ctx, o.def),
    );
    if (done.length === 0)
      await missingOrConflict(tx, ctx, ref(o.table), object, id, version, scope);
    // A transition is governed by its roles and may move the record out of the caller's rows.
    if (transition === undefined) await checkRowRule(tx, ctx, o, id, 'update');
    for (const [t, rows] of children) await writeChildren(tx, ctx, object, id, t, rows);
    // A hook before the save may have made or changed records that count here.
    if (counted(o.def) && opts.hooks?.get(object))
      await recountRecords(
        tx,
        model,
        physical,
        ctx.tenantId,
        o.def,
        [id],
        object,
        opts.asker ?? ctx,
      );
    const doc = (await read(tx, ctx, object, id))!;
    askRules(ctx, o.def, doc, before, now);
    await askOthers(tx, ctx, o.def, doc, before, now, transition);
    await recounts(tx, ctx, object, before, doc);
    await guard(o.table, object, () =>
      follow(
        tx,
        model,
        physical,
        ctx.tenantId,
        object,
        [{ before, after: doc }],
        opts.asker ?? ctx,
      ),
    );
    await audit(tx, ctx, object, id, transition ? 'transition' : 'update', before, doc, transition);
    await runHooks(tx, ctx, object, 'after_save', structuredClone(doc), before);
    return doc;
  }

  return {
    restoreIssues,
    sees,
    refuseLocked,
    madeBefore,
    replacedError,
    counted,
    moved,
    recounts,
    setReplaced,
    reclaim,
    create,
    save,
  };
}

export type RecordSaves = ReturnType<typeof createSaves>;
