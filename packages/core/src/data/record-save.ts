// SPDX-License-Identifier: AGPL-3.0-or-later
/** The write half of an insert and an update, corrections, and what stands in the way of a restore. */
import {
  EMAIL_ON_CREATE,
  isLocked,
  isReplaced,
  mayReadField,
  partValues,
  rollupsOf,
  type Field,
  type ObjectDef,
  type Operation,
} from '@specdesk/spec';
import { ident, join, sql, type Sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import { queueEmails } from '../notify/emails.js';
import { hasComputed } from './compute.js';
import { rowCondition } from './conditions.js';
import { follow, reopened } from './copies.js';
import { DataError } from './errors.js';
import { isUuid, uuidv7 } from './uuid.js';
import { correctedName, recordName } from './naming.js';
import { access } from './permissions.js';
import { recordTitle } from './record-access.js';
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
import type { Ctx, Doc, Input, Whole } from './record-types.js';
import type { RecordValues } from './record-values.js';
import { brokenLimit, limitWords, recount, recountRecords } from './rollups.js';
import type { Represented } from './stand-ins.js';
import { ValidationError, validateRecord, type FieldIssue } from './validate.js';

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

  /** DV028: what the record works out of its own values breaks a limit, before the database says so. */
  function refuseOwnLimit(ctx: Ctx, def: ObjectDef, values: Input, before: Doc | undefined): void {
    const broken = brokenLimit(def, values);
    if (!broken) return;
    const { field } = broken;
    const named = !unseen(ctx, def)(field.name);
    throw new ValidationError([
      {
        target: named ? `${def.name}.${field.name}` : def.name,
        code: 'DV028',
        message: named
          ? limitWords(broken, before?.[field.name])
          : 'a value worked out of these is over its limit',
      },
    ]);
  }

  /** What stands in the way of a restore; `id` is a deleted record, locked by the caller. */
  async function restoreIssues(tx: Db, ctx: Ctx, o: ObjectInfo, id: string): Promise<FieldIssue[]> {
    const object = o.def.name;
    const issues: FieldIssue[] = [];
    // A field the caller cannot read is not named.
    const reads = access(o.def, ctx.roles, 'read') !== 'none';
    const at = (f: Field, sub?: Field) =>
      reads && mayReadField(f, ctx.roles) && (!sub || mayReadField(sub, ctx.roles))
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
      const hidden = !reads || names.length > 1 || (f && !mayReadField(f, ctx.roles));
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
            AND deleted_at ${link.belongs ? sql`>=` : sql`>`} (SELECT x.deleted_at FROM ${ref(o.table)} x WHERE x.id = ${id})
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

  /**
   * DA019 when the record this one is a part of (`belongs`) is in a state that locks it, now or
   * where it goes, and DA012 when it was deleted meanwhile. Asked before this one is written:
   * everybody takes the whole first and its parts after.
   */
  async function askOwner(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    before: Row | undefined,
    after: Row | undefined,
  ): Promise<void> {
    const f = o.def.fields.find((x) => x.belongs);
    const t = f && objects.get(f.to!);
    if (!f || !t) return;
    const ids = [...new Set([before, after].map((v) => v?.[f.name]).filter(isUuid))].sort();
    if (!ids.length) return;
    const readable =
      rowCondition(t.def, t.table, readOf(ctx, t.def), { userId: ctx.userId }) ?? sql`true`;
    const rows = await tx.query<Row>(sql`SELECT *, (${readable}) AS sd_seen FROM ${ref(t.table)}
      WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${ctx.tenantId}
      ORDER BY id FOR NO KEY UPDATE`);
    for (const r of rows) {
      const name = r['sd_seen']
        ? `${t.def.name} ${recordTitle(t.def, r, String(r['record_name']))}`
        : `a ${t.def.name}`;
      // One that stays where it was may be left over from before; it can still be changed.
      if (r['deleted_at'] !== null && after?.[f.name] === r['id'] && before?.[f.name] !== r['id'])
        throw new DataError(`${o.def.name}.${f.name}`, 'DA012', `${name} was deleted`);
      if (ctx.roles && r['deleted_at'] === null && (isLocked(t.def, r) || isReplaced(r)))
        throw new DataError(
          o.def.name,
          'DA019',
          `locked with ${name}${r['sd_seen'] && !isReplaced(r) ? ` in state '${String(r[t.def.workflow!.field])}'` : ''}`,
          {
            hint: 'it belongs to that record: run a transition out of the state there, or correct it',
          },
        );
    }
  }

  /** For `missingOrConflict`: which rows the caller reads, and the rule for the others. */
  const outside = (ctx: Ctx, o: ObjectInfo, op: Operation) => {
    const a = access(o.def, ctx.roles, op);
    return {
      read: rowScope(ctx, o, readOf(ctx, o.def)),
      op,
      rule: typeof a === 'string' ? [] : a.flatMap((x) => x.where ?? []),
    };
  };

  /** DA019: a part that is locked by its own state stays, and with it the record it belongs to. */
  async function refuseLockedPart(tx: Db, who: Ctx, o: ObjectInfo, doc: Row): Promise<void> {
    if (!who.roles || !isLocked(o.def, doc)) return;
    const readable =
      rowCondition(o.def, o.table, readOf(who, o.def), { userId: who.userId }) ?? sql`true`;
    const [seen] = await tx.query(
      sql`SELECT id FROM ${ref(o.table)} WHERE id = ${doc['id']} AND (${readable})`,
    );
    const name = recordTitle(o.def, doc, String(doc['record_name']));
    throw new DataError(
      o.def.name,
      'DA019',
      seen
        ? `its ${o.def.name} ${name} is locked in state '${String(doc[o.def.workflow!.field])}'`
        : 'a part of it is locked',
    );
  }

  /** Records with a link to objects of `o`, their own or in a row of a table. */
  const linksTo = (o: ObjectInfo) =>
    [...objects.values()].flatMap((from) =>
      from.def.fields.flatMap((f) => [
        ...(f.type === 'link' && f.to === o.def.name ? [{ from, link: f, table: undefined }] : []),
        ...(f.fields ?? [])
          .filter((c) => c.type === 'link' && c.to === o.def.name)
          .map((c) => ({ from, link: c, table: f.name as string | undefined })),
      ]),
    );

  /**
   * DA025: live records have a required link to this one; `alone`: also those that belong to it.
   * What goes along with `whole` and what was replaced by a corrected record does not need it.
   */
  async function refuseNeeded(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    id: string,
    alone: boolean,
    whole: Whole,
  ): Promise<void> {
    if (!ctx.roles) return;
    for (const { from, link, table } of linksTo(o)) {
      if (link.belongs ? !alone : !link.required) continue;
      const child = table === undefined ? undefined : from.children.get(table)!;
      const part = from.def.fields.find((f) => f.belongs && f.to === whole.object);
      const going =
        part && !alone ? sql` AND ${ident(part.name)} IS DISTINCT FROM ${whole.id}::uuid` : sql``;
      const counts = amends(from) ? sql` AND replaced_by IS NULL` : sql``;
      const readable =
        rowCondition(from.def, from.table, readOf(ctx, from.def), { userId: ctx.userId }) ??
        sql`true`;
      const has = child
        ? sql`id IN (SELECT c.parent_id FROM ${ref(child)} c WHERE c.${ident(link.name)} = ${id})`
        : sql`${ident(link.name)} = ${id}`;
      const rows = await tx.query<Row & { n: number }>(sql`SELECT *,
          (count(*) FILTER (WHERE ${readable}) OVER ())::int AS n,
          (${readable}) AS sd_seen FROM ${ref(from.table)}
        WHERE ${has} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL AND id <> ${id}${going}${counts}
        ORDER BY sd_seen DESC, created_at, id LIMIT 3`);
      if (!rows.length) continue;
      const names = rows
        .filter((r) => r['sd_seen'])
        .map((r) => recordTitle(from.def, r, String(r['record_name'])));
      throw new DataError(
        o.def.name,
        'DA025',
        names.length
          ? `needed by ${rows[0]!.n} ${from.def.name}: ${names.join(', ')}${rows[0]!.n > names.length ? ', …' : ''}`
          : 'needed by records you do not see',
      );
    }
  }

  /** The records that belong to this one: live ones, or those that were deleted with it. */
  async function partsOf(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    id: string,
    deletedAt?: unknown,
  ): Promise<{ object: string; id: string }[]> {
    const out: { object: string; id: string }[] = [];
    for (const { from, link } of linksTo(o)) {
      if (!link.belongs) continue;
      const rows = await tx.query<{ id: string }>(sql`SELECT id FROM ${ref(from.table)}
        WHERE ${ident(link.name)} = ${id} AND tenant_id = ${ctx.tenantId}
          AND deleted_at ${deletedAt === undefined ? sql`IS NULL` : sql`= (SELECT p.deleted_at FROM ${ref(o.table)} p WHERE p.id = ${id})`}
        ORDER BY created_at, id`);
      out.push(...rows.map((r) => ({ object: from.def.name, id: r.id })));
    }
    return out;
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
    except?: Whole,
  ): Promise<void> =>
    guard(info(object).table, object, () =>
      recount(
        tx,
        model,
        physical,
        ctx.tenantId,
        object,
        [{ before, after }],
        opts.asker ?? ctx,
        except,
      ),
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
    // Its parts count elsewhere as long as it does.
    for (const p of await partsOf(tx, ctx, o, id)) {
      const [part] = await tx.query(
        sql`SELECT * FROM ${ref(info(p.object).table)} WHERE id = ${p.id}`,
      );
      await recounts(tx, ctx, p.object, part, undefined, { object, id });
    }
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
    /** Comes in as it is: what it belongs to may be closed. */
    asItIs = false,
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
    refuseOwnLimit(ctx, o.def, checked.values, undefined);
    if (!asItIs) await askOwner(tx, ctx, o, undefined, checked.values);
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
    for (const [t, rows] of children) await writeChildren(tx, ctx, object, id, t, rows);
    // A correction gets its parts first, which a rule may ask for.
    if (!old) await checkRowRule(tx, ctx, o, id, 'create');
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
      refuseOwnLimit(ctx, o.def, values, before);
    }
    await checkTree(tx, ctx, o, id, values, before);
    if (before && transition === undefined)
      await guard(o.table, object, () => askOwner(tx, ctx, o, before, { ...before, ...values }));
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
      await missingOrConflict(
        tx,
        ctx,
        ref(o.table),
        object,
        id,
        version,
        scope,
        outside(ctx, o, 'update'),
      );
    for (const [t, rows] of children) await writeChildren(tx, ctx, object, id, t, rows);
    // A transition is governed by its roles and may move the record out of the caller's rows.
    if (transition === undefined) await checkRowRule(tx, ctx, o, id, 'update');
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
    // What belongs to it kept what it said as long as this was closed.
    if (before && isLocked(o.def, before) && !isLocked(o.def, doc))
      await guard(o.table, object, () =>
        reopened(tx, model, physical, ctx.tenantId, object, id, opts.asker ?? ctx),
      );
    await audit(tx, ctx, object, id, transition ? 'transition' : 'update', before, doc, transition);
    await runHooks(tx, ctx, object, 'after_save', structuredClone(doc), before);
    return doc;
  }

  /** The same caller as code of the platform: what goes along is not asked for again. */
  const trusted = (ctx: Ctx): Ctx => {
    const own = { ...ctx };
    delete own.roles;
    return own;
  };

  /**
   * The parts of a corrected record go along with it as copies; whether there were any. They are
   * the rows as they stand, whoever made them: nothing is asked or run again (no rule, hook or
   * email), for nothing new happened to them.
   */
  async function copyParts(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    from: string,
    to: string,
    at: Date | undefined,
  ): Promise<boolean> {
    const own = trusted(ctx);
    const now = at ?? clock();
    const all: { t: ObjectInfo; was: Doc; id: string }[] = [];
    for (const p of await partsOf(tx, ctx, o, from)) {
      const was = (await read(tx, own, p.object, p.id))!;
      if (!isReplaced(was)) all.push({ t: info(p.object), was, id: uuidv7() });
    }
    const copies = new Map(all.map((p) => [p.was.id, p.id]));
    const links: (() => Promise<unknown>)[] = [];
    for (const { t, was, id } of all) {
      const values = partValues(t.def, was);
      for (const f of t.def.fields) {
        const copy = f.type === 'link' ? copies.get(was[f.name] as string) : undefined;
        if (f.belongs) values[f.name] = to;
        // One that links to another part goes on to its copy, once that is there.
        else if (copy) {
          values[f.name] = copy;
          links.push(() =>
            tx.query(sql`UPDATE ${ref(t.table)} SET ${ident(f.name)} = ${copy} WHERE id = ${id}`),
          );
        }
      }
      for (const f of rollupsOf(t.def)) values[f.name] = 0;
      if (hasComputed(t.def)) withComputed(own, t.def, values, undefined, now);
      const { cols, children } = split(t.def.name, t, values);
      const later = new Set(
        t.def.fields
          .filter((f) => !f.belongs && copies.has(was[f.name] as string))
          .map((f) => f.name),
      );
      const row: [string, unknown][] = [
        ['id', id],
        ['tenant_id', ctx.tenantId],
        ['record_name', await recordName(tx, ctx.tenantId, t.def, values, id, now)],
        ['created_by', was['created_by'] ?? null],
        ['updated_by', ctx.userId ?? null],
        ...cols.map(([k, v]): [string, unknown] => [k, later.has(k) ? was[k] : stored(v)]),
      ];
      await guard(
        t.table,
        t.def.name,
        () =>
          tx.query(sql`INSERT INTO ${ref(t.table)} (${join(row.map(([k]) => ident(k)))})
            VALUES (${join(row.map(([, v]) => v))})`),
        unseen(ctx, t.def),
      );
      for (const [c, rows] of children) await writeChildren(tx, ctx, t.def.name, id, c, rows);
    }
    for (const link of links) await link();
    for (const { t, was, id } of all) {
      const doc = (await read(tx, own, t.def.name, id))!;
      await recounts(tx, ctx, t.def.name, undefined, doc);
      await audit(tx, ctx, t.def.name, id, 'insert', undefined, doc, undefined, undefined, was.id);
    }
    return all.length > 0;
  }

  return {
    copyParts,
    refuseLockedPart,
    trusted,
    askOwner,
    refuseNeeded,
    partsOf,
    outside,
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
