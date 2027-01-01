// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  hiddenColumns,
  hiddenFields,
  isReplaced,
  mayReadField,
  mayWriteField,
  seesLess,
  type SpecModel,
} from '@specdesk/spec';
import { ident, sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import { readAudit, withoutGone, type AuditEntry } from './audit.js';
import { DataError } from './errors.js';
import { oldNames } from './old-names.js';
import { seesHistory } from './permissions.js';
import {
  createRecordBase,
  guard,
  leaveKept,
  missingOrConflict,
  physicalOf,
  visible,
  type Kept,
} from './record-base.js';
import { createHookRuns } from './record-hooks.js';
import { createLinks } from './record-links.js';
import { createLists } from './record-lists.js';
import { recountRecords } from './rollups.js';
import { createSaves } from './record-save.js';
import { createSteps } from './record-steps.js';
import type {
  Ctx,
  Doc,
  Input,
  ListGroup,
  ListResult,
  RecordService,
  ServiceOptions,
  Totals,
  TransitionOption,
} from './record-types.js';
import { createValues } from './record-values.js';
import { seenLines } from './timeline.js';
import { changedSince, Same, same } from './same.js';
import { isUuid, uuidv7 } from './uuid.js';
import { validateRecord, ValidationError, type FieldIssue } from './validate.js';

export { physicalOf };
export type { Ctx, Doc, Input, ListGroup, ListResult, RecordService, Totals, TransitionOption };

/** CRUD over the tables of an app, derived from its spec (D-018..D-020). */
export function createRecordService(
  db: Db,
  model: SpecModel,
  opts: ServiceOptions = {},
): RecordService {
  const base = createRecordBase(db, model, opts, createRecordService);
  const links = createLinks(base);
  const derived = createValues(base);
  const hooked = createHookRuns(base, links, derived);
  const saves = createSaves(base, links, derived, hooked);
  const {
    setup,
    clock,
    may,
    readOf,
    app,
    audit,
    info,
    ref,
    rowScope,
    shownTo,
    seenBy,
    partRows,
    wholeRows,
    fieldIssues,
    checkId,
    amends,
    read,
    physical,
  } = base;
  const { resolveKeys, checkLinks } = links;
  const { askOthers } = derived;
  const { runHooks } = hooked;
  const {
    restoreIssues,
    counted,
    refuseLocked,
    askOwner,
    refuseNeeded,
    refuseLockedPart,
    partsOf,
    trusted,
    outside,
    madeBefore,
    replacedError,
    moved,
    recounts,
    setReplaced,
    reclaim,
    create,
    save,
  } = saves;

  /** Who is told what stands in the way, and may hear only what they read. */
  const asker = (ctx: Ctx): Ctx => setup.asker ?? ctx;
  /** Writes what goes along with a record: trusted, in the words for who asked. */
  const along = (tx: Db, ctx: Ctx): RecordService =>
    createRecordService(tx, model, { ...setup, asker: asker(ctx) });

  const service: RecordService = {
    async insert(ctx, object, input, opts = {}) {
      if (setup.clock) opts = { now: clock(), ...opts };
      const o = info(object);
      may(ctx, o.def, 'create');
      const { key } = opts;
      if (key !== undefined) checkId(object, key);
      const denied = fieldIssues(ctx, o.def, input);
      const rows = wholeRows(ctx, o.def, input, undefined);
      denied.push(...rows.issues);
      const keyed = await resolveKeys(ctx, object, o.def, rows.input);
      const checked = validateRecord(o.def, keyed.input, 'insert', opts);
      // A key that did not resolve reports itself, not as a wrong id.
      const keyTargets = new Set(keyed.issues.map((i) => i.target));
      checked.issues = [
        ...checked.issues.filter((i) => !keyTargets.has(i.target)),
        ...keyed.issues,
        ...denied,
      ];
      if (o.def.workflow) {
        const { field, initial } = o.def.workflow;
        checked.values[field] = initial;
        const state = opts.moved?.state;
        if (state !== undefined) {
          const states = o.def.fields.find((f) => f.name === field)?.options ?? [];
          if (states.some((x) => x.value === state)) checked.values[field] = state;
          else
            checked.issues.push({
              target: `${object}.${field}`,
              code: 'DV006',
              message: `'${state}' is not an option of '${field}'`,
            });
        }
        // Required, and nobody but the platform can give it.
        if (input[field] === undefined)
          checked.issues = checked.issues.filter(
            (i) => i.code !== 'DV001' || i.target !== `${object}.${field}`,
          );
      }
      for (const [field, where] of Object.entries(opts.offers ?? {}))
        for (const l of checked.links) if (l.target === `${object}.${field}`) l.offered = where;
      return db.transaction(async (tx) => {
        const made = key === undefined ? undefined : await madeBefore(tx, ctx, o, key);
        const doc =
          made ??
          (await create(
            tx,
            ctx,
            o,
            key ?? opts.moved?.id ?? uuidv7(),
            checked,
            opts.now,
            undefined,
            opts.moved !== undefined,
          ));
        return shownTo(ctx, o.def)(doc);
      });
    },

    async get(ctx, object, id) {
      const o = info(object);
      const scope = rowScope(ctx, o, may(ctx, o.def, 'read'));
      checkId(object, id);
      const doc = await read(db, ctx, object, id, scope);
      return doc && shownTo(ctx, o.def)(doc);
    },

    async update(ctx, object, id, patch, opts = {}) {
      if (setup.clock) opts = { now: clock(), ...opts };
      const o = info(object);
      const scope = rowScope(ctx, o, may(ctx, o.def, 'update'));
      checkId(object, id);
      if (opts.keepSame) {
        let was: Doc | undefined;
        try {
          return await db.transaction(async (tx) => {
            const inner = createRecordService(tx, model, setup);
            was = await inner.get(ctx, object, id);
            const mark = uuidv7();
            const now = await inner.update(ctx, object, id, patch, { ...opts, keepSame: false });
            // A hook may have changed what the caller does not see: the history says it.
            if (was && same(was, now) && !(await changedSince(tx, ctx, app, object, id, mark)))
              throw new Same();
            return now;
          });
        } catch (e) {
          if (e instanceof Same) return was!;
          throw e;
        }
      }
      const { version, ...rest } = patch;
      const denied = fieldIssues(ctx, o.def, rest);
      const keyed = await resolveKeys(ctx, object, o.def, rest);
      const check = (input: Input, more: FieldIssue[], kept?: Kept) => {
        const checked = validateRecord(o.def, input, 'update', opts);
        if (kept) leaveKept(checked, kept);
        // A key that did not resolve reports itself, not as a wrong id.
        const keyTargets = new Set(keyed.issues.map((i) => i.target));
        checked.issues = [
          ...checked.issues.filter((i) => !keyTargets.has(i.target)),
          ...keyed.issues,
          ...denied,
          ...more,
        ];
        return checked;
      };
      const parts = partRows(ctx, o.def, keyed.input).length > 0;
      const whole = parts ? undefined : check(keyed.input, []);
      return db.transaction(async (tx) => {
        // Waits for whoever is saving the record, then writes over what they saved.
        // No stronger lock: saves that only link to the record go on (they would deadlock).
        // One with counts or copies that follow is held as well: they may change without a new version.
        if (opts.latest || moved(o.def))
          await guard(o.table, object, () =>
            tx.query(sql`SELECT id FROM ${ref(o.table)}
              WHERE id = ${id} AND tenant_id = ${ctx.tenantId} FOR NO KEY UPDATE`),
          );
        const before = await read(tx, ctx, object, id, scope);
        if (before && isReplaced(before))
          throw await replacedError(tx, ctx, o, before['replaced_by']);
        if (before && !opts.unlock) refuseLocked(ctx, o, before);
        const rows = whole ? undefined : wholeRows(ctx, o.def, keyed.input, before);
        const checked = whole ?? check(rows!.input, rows!.issues, rows!.kept);
        await checkLinks(tx, ctx, o.def, checked, before, opts.now);
        const doc = await save(
          tx,
          ctx,
          o,
          object,
          id,
          checked.values,
          before,
          opts.latest ? (before?.version ?? 0) : version,
          scope,
          opts.now,
        );
        return shownTo(ctx, o.def)(doc);
      });
    },

    async remove(ctx, object, id, version, { unlock, alone = false, within } = {}) {
      const o = info(object);
      const scope = rowScope(ctx, o, may(ctx, o.def, 'delete'));
      checkId(object, id);
      const versionCheck = version === undefined ? sql`` : sql` AND version = ${version}`;
      await db.transaction(async (tx) => {
        const hooked = opts.hooks?.get(object);
        const doc =
          hooked?.before_delete || hooked?.after_delete
            ? await read(tx, ctx, object, id, scope)
            : undefined;
        if (doc) await runHooks(tx, ctx, object, 'before_delete', structuredClone(doc));
        if (!unlock && !within) {
          const [now] = await tx.query(sql`SELECT * FROM ${ref(o.table)}
            WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${scope}`);
          if (now) await guard(o.table, object, () => askOwner(tx, ctx, o, now, undefined));
        }
        const done = await guard(o.table, object, () =>
          tx.query(sql`UPDATE ${ref(o.table)} SET deleted_at = now(), version = version + 1,
            updated_at = now(), updated_by = ${ctx.userId ?? null}
          WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${versionCheck}${scope} RETURNING *`),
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
            outside(ctx, o, 'delete'),
          );
        // A part that was corrected goes along as it is, with the one that took its place.
        if (!within && isReplaced(done[0]!))
          throw await replacedError(tx, ctx, o, done[0]!['replaced_by']);
        if (within) await refuseLockedPart(tx, asker(ctx), o, done[0]!);
        else if (!unlock) refuseLocked(ctx, o, done[0]!);
        const whole = within ?? { object, id };
        await refuseNeeded(tx, within ? asker(ctx) : ctx, o, id, alone, whole);
        // What belongs to it goes along, whoever may delete one alone.
        for (const p of await partsOf(tx, ctx, o, id))
          await along(tx, ctx).remove(trusted(ctx), p.object, p.id, undefined, { within: whole });
        await recounts(tx, ctx, object, done[0], undefined, within);
        await audit(tx, ctx, object, id, 'delete', undefined, undefined, undefined, done[0]);
        // The record this one corrected counts again.
        if (!within && amends(o) && typeof done[0]!['amends'] === 'string')
          await setReplaced(tx, ctx, o, done[0]!['amends'], id, null);
        if (doc) await runHooks(tx, ctx, object, 'after_delete', structuredClone(doc));
      });
    },

    async restore(ctx, object, id, { within } = {}) {
      const o = info(object);
      const scope = sql`${rowScope(ctx, o, may(ctx, o.def, 'delete'))}${rowScope(ctx, o, may(ctx, o.def, 'read'))}`;
      checkId(object, id);
      return db.transaction(async (tx) => {
        const [row] = await tx.query(
          sql`SELECT * FROM ${ref(o.table)} WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NOT NULL${scope} FOR UPDATE`,
        );
        if (!row) throw new DataError(object, 'DA003', `no deleted record ${id}`);
        const issues = [
          ...(!within && typeof row['amends'] === 'string'
            ? await reclaim(tx, ctx, o, row['amends'], id)
            : []),
          ...(await restoreIssues(tx, asker(ctx), o, id)),
        ];
        if (issues.length) throw new ValidationError(issues);
        const parts = await partsOf(tx, ctx, o, id, row['deleted_at']);
        await guard(o.table, object, () =>
          tx.query(sql`UPDATE ${ref(o.table)} SET deleted_at = NULL, version = version + 1,
              updated_at = now(), updated_by = ${ctx.userId ?? null} WHERE id = ${id}`),
        );
        const doc = (await read(tx, ctx, object, id))!;
        // It comes back like a new one: the room may be taken by now.
        if (!within) await askOwner(tx, ctx, o, undefined, doc);
        await askOthers(tx, ctx, o.def, doc, undefined, clock());
        await recounts(tx, ctx, object, undefined, doc, within);
        for (const p of parts)
          await along(tx, ctx).restore(trusted(ctx), p.object, p.id, { within: { object, id } });
        // After its parts: who hears of it may depend on them.
        await audit(tx, ctx, object, id, 'restore', doc, doc);
        // Once, with all of them back: a limit holds for the whole.
        if (counted(o.def))
          await guard(o.table, object, () =>
            recountRecords(tx, model, physical, ctx.tenantId, o.def, [id], object, asker(ctx)),
          );
        const whole = counted(o.def) ? (await read(tx, ctx, object, id))! : doc;
        await runHooks(tx, ctx, object, 'after_restore', structuredClone(whole));
        return shownTo(ctx, o.def)(whole);
      });
    },

    async history(ctx, object, id, opts = {}) {
      const o = info(object);
      const scope = rowScope(ctx, o, may(ctx, o.def, 'read'));
      checkId(object, id);
      const [row] = await db.query(
        sql`SELECT * FROM ${ref(o.table)} WHERE id = ${id} AND tenant_id = ${ctx.tenantId}${scope}`,
      );
      if (!row) throw new DataError(object, 'DA003', `record ${id} not found`);
      const q = { tenantId: ctx.tenantId, app, object, recordId: id };
      const named = async (list: AuditEntry[]): Promise<AuditEntry[]> => {
        const names = await oldNames(db, app, o.def, list);
        return list.map((e, i) => (names[i] ? { ...e, names: names[i] } : e));
      };
      const found = await readAudit(db, opts.limit === undefined ? q : { ...q, limit: opts.limit });
      const all = found.flatMap((e) => {
        const left = withoutGone(o.def, ctx.roles, e.changes);
        // Another object: it had columns that have gone.
        const changes = left === e.changes ? left : seenLines(o.def, left);
        // Nothing but a field that has gone.
        const none = e.action === 'update' && !Object.keys(changes).length;
        return none && Object.keys(e.changes).length ? [] : [{ ...e, changes }];
      });
      if (await seesHistory(db, o.def, ctx, row)) {
        if (!seesLess(o.def, ctx.roles)) return named(all);
        const seen = seenBy(ctx, o.def);
        const shown = shownTo(ctx, o.def);
        // A change of hidden fields only is not shown at all.
        return named(
          all
            .map((e) => ({ ...e, changes: seenLines(seen, shown(e.changes)) }))
            .filter(
              (e, i) => Object.keys(e.changes).length || !Object.keys(all[i]!.changes).length,
            ),
        );
      }
      return named(all.filter((e) => e.action !== 'update').map((e) => ({ ...e, changes: {} })));
    },

    async readable(ctx, object, ids) {
      const o = info(object);
      const a = readOf(ctx, o.def);
      const real = ids.filter(isUuid);
      if (a === 'none' || !real.length) return new Set();
      const rows = await db.query<{ id: string }>(
        sql`SELECT id FROM ${ref(o.table)} WHERE tenant_id = ${ctx.tenantId} AND deleted_at IS NULL
          AND id = ANY(${real}::uuid[])${rowScope(ctx, o, a)}`,
      );
      return new Set(rows.map((r) => r.id));
    },

    async lines(ctx, object, field, ids) {
      const o = info(object);
      const table = o.children.get(field);
      if (!table || hiddenFields(o.def, ctx.roles).includes(field))
        throw new DataError(`${object}.${field}`, 'DA005', `'${field}' is not a table field`);
      const gone = [...(hiddenColumns(o.def, ctx.roles).get(field) ?? [])];
      const out = new Map<string, Row[]>();
      const own = await service.readable(ctx, object, ids);
      if (!own.size) return out;
      for (const r of await db.query(
        sql`SELECT * FROM ${ref(table)} WHERE parent_id = ANY(${[...own]}::uuid[])
          ORDER BY parent_id, idx`,
      )) {
        const of = r['parent_id'] as string;
        const rows = out.get(of);
        if (rows) rows.push(visible(r, gone));
        else out.set(of, [visible(r, gone)]);
      }
      return out;
    },

    async changeable(ctx, object, id, field) {
      const o = info(object);
      const scope = rowScope(ctx, o, may(ctx, o.def, 'update'));
      checkId(object, id);
      const f = o.def.fields.find((x) => x.name === field);
      const target = `${object}.${field}`;
      if (!f || !mayReadField(f, ctx.roles))
        throw new DataError(target, 'DA002', `unknown field '${field}'`);
      if (f.readonly || !mayWriteField(f, ctx.roles))
        throw new DataError(target, 'PE001', `'${field}' cannot be set by you`);
      const doc = await read(db, ctx, object, id, scope);
      if (!doc) throw new DataError(object, 'DA003', `record ${id} not found`);
      if (isReplaced(doc)) throw await replacedError(db, ctx, o, doc['replaced_by']);
      refuseLocked(ctx, o, doc);
    },

    async numbers(tenantId, object, field, ids) {
      const rows = await db.query<{ id: string; n: string | number }>(
        sql`SELECT id, ${ident(field)} AS n FROM ${ref(info(object).table)}
          WHERE tenant_id = ${tenantId} AND deleted_at IS NULL AND ${ident(field)} IS NOT NULL
          AND id = ANY(${ids.filter(isUuid)}::uuid[])`,
      );
      return new Map(rows.map((r) => [r.id, Number(r.n)]));
    },

    ...createSteps(base, links, derived, hooked, saves),
    ...createLists(base, derived),
  };
  return service;
}
