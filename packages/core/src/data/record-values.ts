// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a write works out (computed fields, defaults, copies) and the rules it is asked. */
import {
  brokenChecks,
  checkText,
  fillFilter,
  filterRef,
  filterRefs,
  filterTerms,
  mayReadField,
  type Field,
  type ObjectDef,
} from '@specdesk/spec';
import { ident, sql, type Sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { computePlan, computeRows, computeTop, hasComputed, rowWorkedOut } from './compute.js';
import { rowCondition } from './conditions.js';
import { fillCopies } from './copies.js';
import type { RecordBase } from './record-base.js';
import { guard, type ObjectInfo } from './record-base.js';
import type { Ctx, Doc } from './record-types.js';
import { checkValue, ValidationError, type FieldIssue } from './validate.js';

/** What the last pass over the values of a write worked out (D-382). */
export interface Pass {
  fields: Map<string, { typed: boolean; value: unknown; start: unknown }>;
  tables: Map<string, Record<string, unknown>[]>;
  /** The record as it was then: lines read it. */
  record: Record<string, unknown>;
}

export function createValues(base: RecordBase) {
  const { db, model, opts, physical, app, info, ref, amends, partOfCurrent } = base;

  const worked = new WeakMap<Record<string, unknown>, Pass>();

  /**
   * Adds computed values to a write (D-066): rows being written get their row fields; parent
   * fields come from the stored record (update) merged with the written values.
   */
  function withComputed(
    ctx: Ctx,
    def: ObjectDef,
    values: Record<string, unknown>,
    before: Doc | undefined,
    now: Date,
  ): void {
    const was = worked.get(values);
    const issues: FieldIssue[] = [];
    /** What was worked out is checked like a typed value. */
    const check = (f: Field, v: unknown, target: string, of?: Field): void => {
      const [, issue] =
        v !== null && v !== undefined
          ? checkValue(f, v, target)
          : f.required
            ? [null, needed(f, target)]
            : [];
      if (!issue) return;
      // Neither the value nor what it comes from is said to who may not read the field.
      if (mayReadField(f, ctx.roles) && (!of || mayReadField(of, ctx.roles))) issues.push(issue);
      else if (!issues.some((i) => i.target === def.name))
        issues.push({
          target: def.name,
          code: 'DV005',
          message: 'a value worked out here is out of its limits; you may not see which',
        });
    };
    const needed = (f: Field, target: string): FieldIssue => ({
      target,
      code: 'DV001',
      message: `'${f.name}' is required (nothing to work it out from: ${f.worked})`,
    });
    const record = { ...before, ...values };
    const { reads } = computePlan(def);
    const tables = new Map<string, Record<string, unknown>[]>();
    for (const f of def.fields) {
      if (f.type !== 'table') continue;
      let rows = values[f.name] as Record<string, unknown>[];
      if (!Array.isArray(rows)) {
        // Lines that read a field of the record follow it, sent or not.
        const kept = before?.[f.name];
        if (!Array.isArray(kept) || !reads.get(f.name)?.some((n) => Object.hasOwn(values, n)))
          continue;
        rows = structuredClone(kept) as Record<string, unknown>[];
        computeRows(def, f.name, rows, now, record, { rows: kept as typeof rows, was: before });
        if (JSON.stringify(rows) === JSON.stringify(kept)) continue;
        values[f.name] = rows;
      }
      // The second time (a hook ran) the rows of the first are those from before.
      const old = was?.tables.get(f.name) ?? (before?.[f.name] as Record<string, unknown>[]);
      computeRows(def, f.name, rows, now, record, {
        rows: old,
        was: was?.tables.has(f.name) ? was.record : before,
      });
      const open = f.fields?.filter((c) => c.worked !== undefined) ?? [];
      if (!open.length) continue;
      tables.set(
        f.name,
        rows.map((r) => ({ ...r })),
      );
      for (const [i, row] of rows.entries())
        for (const [name, { same }] of rowWorkedOut(def, f.name, row, now, record))
          if (same)
            check(
              open.find((c) => c.name === name)!,
              row[name],
              `${def.name}.${f.name}[${i}].${name}`,
              f,
            );
    }
    const doc = { ...before, ...values };
    const open = def.fields.filter((f) => f.worked !== undefined);
    const typed = new Set<string>();
    const pass: Pass['fields'] = new Map();
    for (const { name } of open) {
      // The second time (a hook ran) the value of the first is not one somebody gave.
      const last = was?.fields.get(name);
      const own = Object.hasOwn(values, name);
      const v = values[name];
      const again = last !== undefined && last.value === v;
      if (again ? last.typed : own && v !== null && v !== undefined && v !== '') typed.add(name);
      else doc[name] = again ? last.start : own ? null : (before?.[name] ?? null);
      pass.set(name, { typed: typed.has(name), value: undefined, start: doc[name] });
    }
    Object.assign(values, computeTop(def, doc, now, before && { doc: before, typed }));
    for (const f of open) {
      pass.get(f.name)!.value = values[f.name];
      if (!typed.has(f.name)) check(f, values[f.name], `${def.name}.${f.name}`);
    }
    worked.set(values, { fields: pass, tables, record });
    if (issues.length) throw new ValidationError(issues);
  }

  /** The copies that follow their source (D-284); a hook may have set another link. */
  const copied = (
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    values: Record<string, unknown>,
    before: Doc | undefined,
  ): Promise<void> => fillCopies(tx, model, physical, ctx.tenantId, def, values, before);

  const copiedAgain = async (
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    values: Record<string, unknown>,
    before: Doc | undefined,
    now: Date,
  ): Promise<void> => {
    if (!opts.hooks?.get(def.name) || !def.fields.some((f) => f.live)) return;
    await copied(tx, ctx, def, values, before);
    if (hasComputed(def)) withComputed(ctx, def, values, before, now);
  };

  /** DV029: the rules between fields (D-283), on the record as it is stored now. */
  function askRules(ctx: Ctx, def: ObjectDef, doc: Doc, before: Doc | undefined, now: Date): void {
    if (!def.checks) return;
    const issues = brokenChecks(def, doc, before, now).map((c): FieldIssue => {
      const f = def.fields.find((x) => x.name === c.field);
      return {
        target: f && mayReadField(f, ctx.roles) ? `${def.name}.${c.field}` : def.name,
        code: 'DV029',
        message: checkText(c, model.app.languages?.[0]),
      };
    });
    if (issues.length) throw new ValidationError(issues);
  }

  /** DV029 too: no other record may be there that meets a filter (faz-40/01b). */
  async function askOthers(
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    doc: Doc,
    before: Doc | undefined,
    now: Date,
    step?: string,
  ): Promise<void> {
    const none = (n: string) => (doc[n] ?? '') === '';
    const changed = (n: string) => String(doc[n] ?? '') !== String(before?.[n] ?? '');
    // Where a step led its rules go on: for a value changed there, and for a record that comes back.
    const flow = def.workflow;
    const led = flow?.transitions.filter((s) => s.to === doc[flow.field]).map((s) => s.name) ?? [];
    const asks = (def.guards ?? []).flatMap((g) => {
      const refs = filterRefs(g.where);
      // An empty value breaks no rule.
      if (refs.some(none)) return [];
      const terms = filterTerms(g.where).flatMap((x) => (x.key === undefined ? [] : [x]));
      // One of its own kind that opens again stands where another one may be by now.
      const own =
        g.none === def.name &&
        terms.some((x) => !filterRef(x.value) && changed(x.field.split('.')[0]!));
      const asked = g.on
        ? (step !== undefined && g.on.includes(step)) ||
          ((!before || refs.some(changed)) && g.on.some((s) => led.includes(s)))
        : !before || refs.some(changed) || own;
      if (!asked) return [];
      const t = info(g.none);
      const met = rowCondition(t.def, t.table, [{ where: fillFilter(g.where, (n) => doc[n]) }], {
        now,
      });
      // Of two people at the same moment the second one looks after the first one is done. Two that
      // look for what they have themselves (`room={room}`) wait for each other at the same value;
      // all others at the two objects, whichever of them has the rule.
      const equal = terms.filter((x) => x.op === 'eq' && filterRef(x.value));
      const alike = g.none === def.name && equal.length > 0;
      const key =
        alike && equal.every((x) => filterRef(x.value) === x.field)
          ? [def.name, g.name, ...equal.map((x) => String(doc[x.field]))]
          : [[def.name, g.none].sort()];
      return [
        {
          g,
          t,
          met: met ?? sql`true`,
          key: `none ${JSON.stringify([ctx.tenantId, app, ...key])}`,
          // Only its own state changed: it counts when it meets the filter itself now.
          self: !g.on && before !== undefined && !refs.some(changed),
        },
      ];
    });
    // In one order, so that two saves do not wait for each other.
    for (const key of [...new Set(asks.map((a) => a.key))].sort())
      await guard(info(def.name).table, def.name, () =>
        tx.query(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`),
      );
    for (const { g, t, met, self } of asks) {
      const there = (id: Sql) =>
        tx.query(sql`SELECT 1 FROM ${ref(t.table)}
        WHERE tenant_id = ${ctx.tenantId} AND deleted_at IS NULL AND ${id}
          AND ${met} LIMIT 1`);
      if (self && !(await there(sql`id = ${doc.id}`)).length) continue;
      // A corrected record counts no more, its correction does.
      const part = partOfCurrent(t);
      const current = sql`${amends(t) ? sql` AND replaced_by IS NULL` : sql``}${part ? sql` AND ${part.met}` : sql``}`;
      const [r] = await there(sql`id <> ${doc.id}${current}`);
      if (!r) continue;
      const f = def.fields.find((x) => x.name === g.field);
      throw new ValidationError([
        {
          target: f && mayReadField(f, ctx.roles) ? `${def.name}.${g.field}` : def.name,
          code: 'DV029',
          message: checkText(g, model.app.languages?.[0]),
        },
      ]);
    }
  }

  /** Trees (object, field, tenant) seen without a loop: no write can make one since. */
  const sound = new Set<string>();

  /**
   * The records of a tree that stand under themselves, from before `checkTree` watched it: they
   * have no top to be found from. Deleted ones count, so a restore cannot bring a loop back.
   */
  async function loopsOf(ctx: Ctx, o: ObjectInfo, field: string): Promise<string[]> {
    const key = `${o.def.name}.${field} ${ctx.tenantId}`;
    if (sound.has(key)) return [];
    const up = ident(field);
    const links = await db.query<{ id: string; up: string }>(
      sql`SELECT id, ${up} AS up FROM ${ref(o.table)}
        WHERE tenant_id = ${ctx.tenantId} AND ${up} IS NOT NULL`,
    );
    const above = new Map(links.map((r) => [r.id, r.up]));
    const seen = new Set<string>();
    const loops: string[] = [];
    for (const id of above.keys()) {
      const path: string[] = [];
      let at: string | undefined = id;
      while (at !== undefined && !seen.has(at)) {
        seen.add(at);
        path.push(at);
        at = above.get(at);
      }
      const start = at === undefined ? -1 : path.indexOf(at);
      if (start >= 0) loops.push(...path.slice(start));
    }
    if (!loops.length) sound.add(key);
    return loops;
  }

  /**
   * No record stands under itself (DV025). Changes of one tree wait for each other, so two people
   * cannot close a loop together; deleted records count, so bringing one back is always fine. A
   * new record cannot close one: nothing links to it yet.
   */
  async function checkTree(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    id: string,
    values: Record<string, unknown>,
    before: Doc | undefined,
  ): Promise<void> {
    for (const f of o.def.fields) {
      const parent = f.tree ? values[f.name] : undefined;
      if (typeof parent !== 'string' || parent === before?.[f.name]) continue;
      const lock = `tree ${app} ${o.def.name}.${f.name} ${ctx.tenantId}`;
      await tx.query(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`);
      const up = ident(f.name);
      // UNION, not UNION ALL: loops from before the tree view end the walk.
      const [loop] = await tx.query(sql`WITH RECURSIVE above(id) AS (
          SELECT ${parent}::uuid
          UNION
          SELECT r.${up} FROM ${ref(o.table)} r JOIN above a ON r.id = a.id
          WHERE r.${up} IS NOT NULL AND r.tenant_id = ${ctx.tenantId}
        ) SELECT id FROM above WHERE id = ${id}`);
      if (loop)
        throw new ValidationError([
          {
            target: `${o.def.name}.${f.name}`,
            code: 'DV025',
            message: `'${f.name}' would put the record under itself`,
          },
        ]);
    }
  }

  return {
    worked,
    withComputed,
    copied,
    copiedAgain,
    askRules,
    askOthers,
    sound,
    loopsOf,
    checkTree,
  };
}

export type RecordValues = ReturnType<typeof createValues>;
