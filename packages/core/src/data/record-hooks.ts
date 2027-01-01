// SPDX-License-Identifier: AGPL-3.0-or-later
/** Hooks inside a write: what they get, and what they changed. */
import { dayTools } from '../hooks/days.js';
import { filterRefs, localDate, type Field, type HookEvent, type ObjectDef } from '@specdesk/spec';
import type { Db } from '../db/types.js';
import { createFileService } from '../files/service.js';
import { createHookCalls } from '../hooks/calls.js';
import { hookRecords } from '../hooks/records.js';
import { HookError, HookFailure, type HookContext, type HookDoc } from '../hooks/types.js';
import { membersWithRole } from '../notify/notify.js';
import { inLang, saidTitle } from '../notify/title.js';
import { hasComputed } from './compute.js';
import { DataError } from './errors.js';
import type { RecordBase } from './record-base.js';
import type { RecordLinks } from './record-links.js';
import type { Ctx, Doc } from './record-types.js';
import type { RecordValues } from './record-values.js';
import { storeWithNames } from './renames.js';
import { validateRecord, ValidationError } from './validate.js';

/** A hook writes a record, whose hook writes the next one: past this one record is in a circle. */
export const HOOKS_DEEP = 50;
/** As many records in a row, each written by the hook of the one before. */
export const HOOKS_CHAIN = 1000;

export function createHookRuns(base: RecordBase, links: RecordLinks, derived: RecordValues) {
  const { model, opts, createRecordService, clock, notifier, app } = base;
  const { checkLinks, fillFetched } = links;
  const { withComputed } = derived;

  /** Runs an object's hooks for one event (D-064) inside the write transaction. */
  async function runHooks(
    tx: Db,
    ctx: Ctx,
    object: string,
    event: HookEvent | `transition:${string}`,
    doc: HookDoc,
    prev?: HookDoc,
  ): Promise<void> {
    const list = hooksFor(object, event);
    if (!list.length) return;
    const transition = event.startsWith('transition:') ? event.slice(11) : undefined;
    // A long plan moves one by one; only the same record again and again is a circle.
    const at0 = `${object}/${String(doc['id'] ?? '')}`;
    const chain = [...(opts.chain ?? []), at0];
    const circle = doc['id'] !== undefined && chain.filter((x) => x === at0).length > HOOKS_DEEP;
    if (circle || chain.length > HOOKS_CHAIN)
      throw new HookError(
        list[0]!.name,
        object,
        transition === undefined ? (event as HookEvent) : 'transition',
        new Error(
          `hooks run one another ${circle ? HOOKS_DEEP : HOOKS_CHAIN} deep; one of them has to stop when there is nothing left to do, as in if (prev?.status === doc.status) return`,
        ),
      );
    const inner = createRecordService(tx, model, { ...opts, chain, asker: opts.asker ?? ctx });
    const sys: Ctx = {
      tenantId: ctx.tenantId,
      ...(ctx.userId === undefined ? {} : { userId: ctx.userId }),
      // A hook of the record it writes refuses to the same person.
      ...(ctx.lang === undefined ? {} : { lang: ctx.lang }),
    };
    // A call the hook does not await still belongs to the write (D-201).
    const calls = createHookCalls();
    const early = transition !== undefined || event === 'before_save';
    const records = hookRecords(
      inner,
      sys,
      calls,
      early && prev ? { object, id: doc['id'] } : undefined,
    );
    const at = clock();
    const hctx: HookContext = {
      tenantId: ctx.tenantId,
      now: at,
      today: localDate(at, model.app.timezone),
      ...dayTools,
      object,
      event: transition === undefined ? (event as HookEvent) : 'transition',
      records,
      fail: (field, code, message) => {
        const text =
          typeof message === 'string'
            ? message
            : (message[ctx.lang ?? ''] ?? inLang(message, model.app.languages?.[0] ?? 'en'));
        throw new HookFailure(`${object}.${field}`, code, text);
      },
      notify: (to, title) => calls.call('ctx.notify', () => notify(to, title)),
    };
    const notify: HookContext['notify'] = async (to, title) => {
      const userIds = 'role' in to ? await membersWithRole(tx, ctx.tenantId, to.role) : [to.user];
      const id = typeof doc['id'] === 'string' ? doc['id'] : undefined;
      await notifier.notify(
        tx,
        {
          tenantId: ctx.tenantId,
          userIds,
          app,
          object,
          ...saidTitle(title, model.app.languages?.[0]),
          ...(id ? { recordId: id, link: `/${object}/${id}` } : {}),
        },
        ctx.userId,
      );
    };
    if (ctx.userId !== undefined) hctx.userId = ctx.userId;
    if (ctx.roles !== undefined) hctx.roles = ctx.roles;
    if (transition !== undefined) hctx.transition = transition;
    const { pdf, files } = opts;
    if (pdf && files)
      hctx.attachPdf = (field, o = {}) =>
        calls.call('ctx.attachPdf', async () => {
          const id = typeof doc['id'] === 'string' ? doc['id'] : undefined;
          if (!id || early)
            throw new Error(
              'ctx.attachPdf needs the saved record: call it in after_save, where prev shows what changed',
            );
          const lang = o.lang ?? 'en';
          const paper = o.paper ?? model.app.paper ?? 'A4';
          const bytes = await pdf(
            tx,
            sys,
            object,
            id,
            o.view ? { view: o.view, lang, paper } : { lang, paper },
          );
          if (!bytes) throw new Error(`no ${object} ${id} to print`);
          // The platform's own file write runs no hooks, so an after_save hook cannot loop.
          const quiet = createRecordService(tx, model, { notifier, clock });
          return createFileService(model, quiet, storeWithNames(tx, files)).upload(
            sys,
            object,
            id,
            field,
            {
              name: o.name ?? `${String(doc['record_name'] ?? id)}.pdf`,
              type: 'application/pdf',
              data: bytes,
            },
          );
        });
    try {
      for (const h of list) {
        try {
          await calls.run(() => h.fn(hctx, doc, prev));
        } catch (e) {
          if (
            e instanceof HookFailure ||
            e instanceof HookError ||
            e instanceof ValidationError ||
            e instanceof DataError
          )
            throw e;
          throw new HookError(h.name, object, hctx.event, e);
        }
      }
    } finally {
      calls.close();
    }
  }

  function hooksFor(object: string, event: HookEvent | `transition:${string}`) {
    const h = opts.hooks?.get(object);
    if (!h) return [];
    if (event.startsWith('transition:')) {
      const t = h.transitions?.[event.slice(11)];
      return t ? [t] : [];
    }
    return h[event as HookEvent] ?? [];
  }

  /** Hooks may leave a Date or nothing in a field. */
  function hookValue(f: Field, v: unknown): unknown {
    if (v === undefined) return null;
    if (!(v instanceof Date) || Number.isNaN(v.getTime())) return v;
    return f.type === 'date' ? v.toISOString().slice(0, 10) : v.toISOString();
  }

  /** Child rows as a hook left them, without the values the platform computes. */
  function hookRows(f: Field, rows: unknown): unknown {
    if (!Array.isArray(rows)) return rows;
    const computed = new Set(f.fields?.filter((c) => c.computed !== undefined).map((c) => c.name));
    return rows.map((row: unknown) =>
      typeof row !== 'object' || row === null
        ? row
        : Object.fromEntries(
            Object.entries(row)
              .filter(([k]) => !computed.has(k))
              .map(([k, v]) => {
                const c = f.fields?.find((x) => x.name === k);
                return [k, c ? hookValue(c, v) : v];
              }),
          ),
    );
  }

  /**
   * before_save (D-064): the hook sees the whole record about to be written; fields it
   * changes are written too (platform write), and computed fields follow. What it changed is
   * checked like any value (type, options, links and their filters; D-198); of a child table
   * the rows it changed or added.
   */
  async function beforeSave(
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    values: Record<string, unknown>,
    before: Doc | undefined,
    now: Date,
    event: 'before_save' | `transition:${string}` = 'before_save',
  ): Promise<void> {
    if (!hooksFor(def.name, event).length) return;
    const doc: HookDoc = structuredClone({ ...before, ...values });
    const snapshot = JSON.stringify(doc);
    await runHooks(tx, ctx, def.name, event, doc, before && structuredClone(before));
    if (JSON.stringify(doc) === snapshot) return;
    const was = JSON.parse(snapshot) as Doc;
    const changed: Record<string, unknown> = {};
    for (const f of def.fields) {
      if (JSON.stringify(doc[f.name]) === JSON.stringify(was[f.name])) continue;
      if (f.type === 'table') changed[f.name] = hookRows(f, doc[f.name]);
      else if (f.computed === undefined && !f.rollup && !f.live)
        changed[f.name] = hookValue(f, doc[f.name]);
    }
    const checked = validateRecord(def, changed, 'update', { system: true, transition: true, now });
    // Rows the hook left alone stay as they are: an old value or link in them must not stop it.
    const kept: string[] = [];
    for (const f of def.fields) {
      const rows = checked.values[f.name];
      if (f.type !== 'table' || !Array.isArray(rows)) continue;
      const old = (was[f.name] as Record<string, unknown>[] | undefined) ?? [];
      const same = new Map(old.map((r) => [JSON.stringify(r), r]));
      (doc[f.name] as unknown[]).forEach((row, i) => {
        const r = same.get(JSON.stringify(row));
        if (!r) return;
        rows[i] = r;
        kept.push(`${def.name}.${f.name}[${i}].`);
      });
    }
    const isKept = (target: string) => kept.some((k) => target.startsWith(k));
    checked.issues = checked.issues.filter((i) => !isKept(i.target));
    checked.links = checked.links.filter(
      (l) =>
        !isKept(l.target) || filterRefs(l.filter).some((n) => Object.hasOwn(checked.values, n)),
    );
    // `was` is the record before the hook: links whose filter names a changed field count too.
    await checkLinks(tx, ctx, def, checked, was, now, true);
    // New rows copy fetched values like the rows a user adds.
    const rows = Object.fromEntries(
      Object.entries(checked.values).filter(
        ([k]) => def.fields.find((f) => f.name === k)?.type === 'table',
      ),
    );
    await fillFetched(tx, ctx, def, rows, was);
    Object.assign(values, checked.values);
    if (hasComputed(def)) withComputed(ctx, def, values, before, now);
  }

  return { runHooks, hooksFor, hookValue, hookRows, beforeSave };
}

export type RecordHooks = ReturnType<typeof createHookRuns>;
