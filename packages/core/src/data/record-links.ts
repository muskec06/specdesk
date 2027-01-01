// SPDX-License-Identifier: AGPL-3.0-or-later
/** Links of a write: found by key, checked with their filters, and what is fetched over them. */
import { fillFilter, filterRefs, mayReadField, type Field, type ObjectDef } from '@specdesk/spec';
import { ident, join, sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { condition, rowCondition } from './conditions.js';
import { fillCopies } from './copies.js';
import { parseQuery, type Condition } from './query.js';
import type { RecordBase } from './record-base.js';
import { alike, visible } from './record-base.js';
import type { Ctx, Doc, Input } from './record-types.js';
import { isUuid } from './uuid.js';
import {
  fitsPattern,
  patternText,
  ValidationError,
  type FieldIssue,
  type LinkRef,
  type Validated,
} from './validate.js';

/** The links of a stored record, its child rows included, as `<object>:<id>`. */
function storedLinks(def: ObjectDef, doc: Doc): Set<string> {
  const out = new Set<string>();
  const scan = (fields: readonly Field[], row: Record<string, unknown>) => {
    for (const f of fields) {
      const v = row[f.name];
      if (f.type === 'link' && typeof v === 'string') out.add(`${f.to}:${v}`);
      if (f.type === 'table' && Array.isArray(v))
        for (const r of v as Record<string, unknown>[]) scan(f.fields ?? [], r);
    }
  };
  scan(def.fields, doc);
  return out;
}

/** A filter as people read it: `customer=Acme Ltd`, not `customer=Acme%20Ltd`. */
function plainFilter(filter: string): string {
  try {
    return decodeURIComponent(filter);
  } catch {
    return filter;
  }
}

/** Whether a link of the object is narrowed by a value that is copied from another record. */
function narrowedByCopy(def: ObjectDef): boolean {
  const copies = (fields: readonly Field[], n: string) =>
    (fields.find((x) => x.name === n) ?? def.fields.find((x) => x.name === n))?.fetch !== undefined;
  return def.fields.some(
    (f) =>
      filterRefs(f.filter).some((n) => copies(def.fields, n)) ||
      (f.fields ?? []).some((c) => filterRefs(c.filter).some((n) => copies(f.fields!, n))),
  );
}

export function createLinks(base: RecordBase) {
  const { model, physical, db, readOf, objects, ref, rowScope, seenBy, amends } = base;

  /** Throws ValidationError for schema issues and for links outside the tenant (DV010). */
  /**
   * Links by key (faz-10/03): a link value that is not an id is looked up in the target's
   * record name, title field and unique fields (case and outer spaces ignored); a user by
   * email among the tenant's active members (faz-17/04c2), or by name when one alone has it.
   */
  async function resolveKeys(
    ctx: Ctx,
    object: string,
    def: ObjectDef,
    input: Input,
  ): Promise<{ input: Input; issues: FieldIssue[] }> {
    const issues: FieldIssue[] = [];
    const cache = new Map<string, Promise<{ id: string; name: string }[]>>();
    const lookup = (to: string, key: string) => {
      const k = `${to}\u0000${key.trim().toLowerCase()}`;
      if (!cache.has(k) && to === 'user')
        cache.set(
          k,
          db
            .query<{ id: string; name: string }>(
              sql`SELECT u.id, u.email AS name
            FROM sd_core.memberships m JOIN sd_core.users u ON u.id = m.user_id
            WHERE m.tenant_id = ${ctx.tenantId} AND u.active AND m.active
              AND lower(u.email) = lower(${key.trim()}::text)`,
            )
            .then((hits) =>
              hits.length
                ? hits
                : db.query<{ id: string; name: string }>(sql`SELECT u.id, '' AS name
                  FROM sd_core.memberships m JOIN sd_core.users u ON u.id = m.user_id
                  WHERE m.tenant_id = ${ctx.tenantId} AND u.active AND m.active
                    AND NOT u.integration
                    AND lower(trim(u.full_name)) = lower(${key.trim()}::text) LIMIT 6`),
            ),
        );
      if (!cache.has(k)) {
        const t = objects.get(to)!;
        const cols = [
          'record_name',
          ...seenBy(ctx, t.def)
            .fields.filter((f) => (f.unique || f.name === t.def.title_field) && f.type !== 'table')
            .map((f) => f.name),
        ];
        // The database makes both sides small: it and JavaScript differ about İ.
        const v = sql`lower(${key.trim()}::text)`;
        cache.set(
          k,
          db.query<{ id: string; name: string }>(
            sql`SELECT id, record_name AS name FROM ${ref(t.table)} WHERE tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${rowScope(ctx, objects.get(to)!, readOf(ctx, t.def))} AND (${join(
              [...new Set(cols)].map((c) => {
                const hit = sql`lower(trim(${ident(c)}::text)) = ${v}`;
                // A value names the corrected record, not the one it replaced (D-250).
                return amends(t) && c !== 'record_name'
                  ? sql`(${hit} AND replaced_by IS NULL)`
                  : hit;
              }),
              ' OR ',
            )}) ORDER BY record_name LIMIT 6`,
          ),
        );
      }
      return cache.get(k)!;
    };
    const resolve = async (fields: readonly Field[], row: Input, at: string): Promise<Input> => {
      const out: Input = { ...row };
      for (const f of fields) {
        const v = row[f.name];
        if (f.type !== 'link' || typeof v !== 'string' || !v.trim() || isUuid(v)) continue;
        if (!f.to || (f.to !== 'user' && !objects.has(f.to))) continue;
        const hits = await lookup(f.to, v);
        if (hits.length === 1) out[f.name] = hits[0]!.id;
        else if (hits.length && f.to === 'user')
          issues.push({
            target: `${at}.${f.name}`,
            code: 'DV020',
            message: `'${v}' is the name of several users: say which by email`,
          });
        else
          issues.push(
            hits.length
              ? {
                  target: `${at}.${f.name}`,
                  code: 'DV020',
                  message: `'${v}' matches ${hits.length > 5 ? 'more than 5' : hits.length} ${f.to} records: ${hits
                    .slice(0, 5)
                    .map((h) => `${h.name} (${h.id})`)
                    .join(', ')}`,
                }
              : { target: `${at}.${f.name}`, code: 'DV019', message: `no ${f.to} '${v}'` },
          );
      }
      return out;
    };
    let out = await resolve(def.fields, input, object);
    for (const t of def.fields)
      if (t.type === 'table' && Array.isArray(out[t.name]))
        out = {
          ...out,
          [t.name]: await Promise.all(
            (out[t.name] as Input[]).map((r, i) =>
              r && typeof r === 'object'
                ? resolve(t.fields ?? [], r, `${object}.${t.name}[${i}]`)
                : r,
            ),
          ),
        };
    return { input: out, issues };
  }

  /**
   * Stored links whose filter names a field this write changes (D-194), so that a new
   * customer does not keep the old customer's contact.
   */
  function dependentLinks(
    def: ObjectDef,
    { values }: Validated,
    before: Doc,
    /** What is written with its copies. */
    known = values,
  ): LinkRef[] {
    const changed = (n: string) =>
      Object.hasOwn(known, n) && String(known[n] ?? '') !== String(before[n] ?? '');
    const out: LinkRef[] = [];
    const add = (f: Field, id: unknown, target: string, row?: Record<string, unknown>) => {
      if (typeof id !== 'string') return;
      out.push({ target, object: f.to!, id, filter: f.filter!, ...(row ? { row } : {}) });
    };
    for (const f of def.fields) {
      if (Object.hasOwn(values, f.name)) continue;
      if (f.type === 'link' && filterRefs(f.filter).some(changed))
        add(f, before[f.name], `${def.name}.${f.name}`);
      const own = new Set(f.fields?.map((c) => c.name));
      for (const c of f.fields ?? [])
        if (c.type === 'link' && filterRefs(c.filter).some((n) => !own.has(n) && changed(n)))
          ((before[f.name] as Record<string, unknown>[] | undefined) ?? []).forEach((row, i) =>
            add(c, row[c.name], `${def.name}.${f.name}[${i}].${c.name}`, row),
          );
    }
    return out;
  }

  /**
   * DV013 in words: `contact Ann does not match customer=Acme`. Only what the caller may read
   * is named: other records keep their id, other fields their `{field}`.
   */
  async function mismatches(
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    links: LinkRef[],
    record: Record<string, unknown>,
  ): Promise<FieldIssue[]> {
    const refsOf = (l: LinkRef) => {
      const table = /^\w+\.(\w+)\[/.exec(l.target)?.[1];
      const parent = def.fields.find((f) => f.name === table);
      return filterRefs(l.filter).map((name) => {
        const own = l.row !== undefined && Object.hasOwn(l.row, name);
        const child = own ? parent?.fields?.find((f) => f.name === name) : undefined;
        const f = child ?? def.fields.find((x) => x.name === name);
        const shown =
          f && mayReadField(f, ctx.roles) && (!child || mayReadField(parent!, ctx.roles));
        return { name, f, value: own ? l.row![name] : record[name], shown };
      });
    };
    const wanted = new Map<string, Set<string>>();
    const want = (object: string | undefined, id: unknown) => {
      if (object === undefined || !isUuid(id)) return;
      wanted.set(object, (wanted.get(object) ?? new Set()).add(id as string));
    };
    for (const l of links) {
      want(l.object, l.id);
      for (const r of refsOf(l)) if (r.shown && r.f?.type === 'link') want(r.f.to, r.value);
    }
    const titles = new Map<string, string>();
    for (const [object, ids] of wanted) {
      const o = objects.get(object);
      if (!o) continue;
      const title = o.def.fields.find((f) => f.name === o.def.title_field);
      const col = title && mayReadField(title, ctx.roles) ? title.name : 'record_name';
      const rows = await tx.query<{ id: string; name: string | null }>(
        sql`SELECT id, coalesce(nullif(${ident(col)}::text, ''), record_name) AS name FROM ${ref(o.table)} WHERE id = ANY(${[...ids]}::uuid[]) AND tenant_id = ${ctx.tenantId}${rowScope(ctx, o, readOf(ctx, o.def))}`,
      );
      for (const r of rows) if (r.name) titles.set(r.id, r.name);
    }
    return links.map((l) => {
      const refs = new Map(refsOf(l).map((r) => [r.name, r]));
      const filter = fillFilter(l.filter!, (n) => {
        const r = refs.get(n);
        if (r?.value === null || r?.value === undefined || r.value === '') return undefined;
        return r.shown ? (titles.get(String(r.value)) ?? r.value) : `{${n}}`;
      });
      return {
        target: l.target,
        code: 'DV013',
        message: `${l.object} ${titles.get(l.id) ?? l.id} does not match ${plainFilter(filter)}`,
      };
    });
  }

  /** The values of a write with the copies it will get, and its links beside them. */
  async function withCopies(
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    checked: Validated,
    before: Doc | undefined,
  ): Promise<{ values: Record<string, unknown>; links: LinkRef[] }> {
    const values = structuredClone(checked.values);
    const rows = new Map([[checked.values, values]]);
    for (const f of def.fields)
      if (f.type === 'table' && Array.isArray(values[f.name]))
        (checked.values[f.name] as Record<string, unknown>[]).forEach((r, i) =>
          rows.set(r, (values[f.name] as Record<string, unknown>[])[i]!),
        );
    await fillFetched(tx, ctx, def, values, before, true);
    await fillCopies(tx, model, physical, ctx.tenantId, def, values, before);
    const links = checked.links.map((l) => ({
      ...l,
      ...(l.row && { row: rows.get(l.row) ?? l.row }),
    }));
    return { values, links };
  }

  async function checkLinks(
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    checked: Validated,
    before?: Doc,
    now?: Date,
    /** The values come from the spec (a transition), not from the user. */
    trusted = false,
  ): Promise<void> {
    const narrowed = narrowedByCopy(def);
    let links =
      before && !narrowed
        ? [...checked.links, ...dependentLinks(def, checked, before)]
        : checked.links;
    let written = checked.values;
    const issues = [...checked.issues];
    const found = new Set<string>();
    // Links already stored stay valid for someone who cannot read the linked record.
    const stored = before ? storedLinks(def, before) : new Set<string>();
    /** Looks for the linked records; those that are not there are told (DV010). */
    const there = async (links: readonly LinkRef[]): Promise<void> => {
      const byObject = new Map<string, Set<string>>();
      for (const l of links) {
        if (!byObject.has(l.object)) byObject.set(l.object, new Set());
        byObject.get(l.object)!.add(l.id);
      }
      for (const [target, ids] of byObject) {
        if (target === 'user') {
          const members = await tx.query<{ id: string }>(
            sql`SELECT user_id AS id FROM sd_core.memberships WHERE tenant_id = ${ctx.tenantId} AND user_id = ANY(${[...ids]}::uuid[])`,
          );
          for (const r of members) found.add(`user:${r.id}`);
          continue;
        }
        const t = objects.get(target);
        if (!t) continue;
        // A user links only what they may read (D-195); fetched values would show the rest.
        const readable = trusted
          ? undefined
          : rowCondition(t.def, t.table, readOf(ctx, t.def), { userId: ctx.userId });
        const offered = new Set(links.flatMap((l) => (l.offered === undefined ? [] : [l.id])));
        const kept = readable
          ? [...ids].filter((id) => stored.has(`${target}:${id}`) || offered.has(id))
          : [];
        const rows = await tx.query<{ id: string }>(
          sql`SELECT id FROM ${ref(t.table)} WHERE id = ANY(${[...ids]}::uuid[]) AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${readable ? sql` AND (${readable} OR id = ANY(${kept}::uuid[]))` : sql``}`,
        );
        for (const r of rows) found.add(`${target}:${r.id}`);
      }
      for (const l of links) {
        if (!found.has(`${l.object}:${l.id}`)) {
          issues.push({
            target: l.target,
            code: 'DV010',
            message: `${l.object} ${l.id} not found`,
          });
        }
      }
    };
    await there(links);
    if (narrowed) {
      // A copy of a record that is not there, or not theirs to read, would tell of it.
      if (issues.length) throw new ValidationError(issues);
      const filled = await withCopies(tx, ctx, def, checked, before);
      written = filled.values;
      const more = before ? dependentLinks(def, checked, before, written) : [];
      links = [...filled.links, ...more];
      await there(more);
    }
    // Link filters (D-067): one query per target and filter, `{field}` filled in (D-194).
    const all = { ...before, ...written };
    const filtered = new Map<string, { filter: string; refs: LinkRef[] }>();
    for (const l of links.flatMap((l) => (l.offered ? [l, { ...l, filter: l.offered }] : [l])))
      if (l.filter !== undefined && found.has(`${l.object}:${l.id}`)) {
        const filter = fillFilter(l.filter, (n) =>
          l.row && Object.hasOwn(l.row, n) ? l.row[n] : all[n],
        );
        const key = `${l.object}?${filter}`;
        const group = filtered.get(key) ?? { filter, refs: [] };
        group.refs.push(l);
        filtered.set(key, group);
      }
    const mismatched: LinkRef[] = [];
    for (const { filter, refs } of filtered.values()) {
      const target = refs[0]!.object;
      const t = objects.get(target)!;
      const q = parseQuery(t.def, new URLSearchParams(filter), {
        userId: ctx.userId,
        now,
      });
      // The spec check refuses such filters (SD044); without it, refuse the link.
      if (Array.isArray(q)) {
        for (const l of refs)
          issues.push({
            target: l.target,
            code: 'DV013',
            message: `filter ${l.filter} cannot be applied: ${q[0]!.message}`,
          });
        continue;
      }
      const conds: Condition[] = [
        ...Object.entries(q.filter ?? {}).map(([field, v]): Condition =>
          v === null ? { field, op: 'null', value: true } : { field, op: 'eq', value: v },
        ),
        ...(q.where ?? []),
      ];
      const where = conds.map((c) =>
        condition(c, t.table.columns.find((x) => x.name === c.field)?.type ?? 'text'),
      );
      const ok = new Set(
        (
          await tx.query<{ id: string }>(
            sql`SELECT id FROM ${ref(t.table)} WHERE id = ANY(${refs.map((r) => r.id)}::uuid[]) AND tenant_id = ${ctx.tenantId}${where.length ? sql` AND ${join(where, ' AND ')}` : sql``}`,
          )
        ).map((r) => r.id),
      );
      for (const l of refs) if (!ok.has(l.id)) mismatched.push(l);
    }
    if (mismatched.length) issues.push(...(await mismatches(tx, ctx, def, mismatched, all)));
    if (issues.length) throw new ValidationError(issues);
  }

  /**
   * Fetched fields (D-067): empty fields with `fetch: <link>.<field>` copy the linked
   * record's value, one query per link of the path and target object. Required fetched fields still empty
   * afterwards are reported.
   */
  async function fillFetched(
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    values: Record<string, unknown>,
    before: Doc | undefined,
    /** Only to know the values: what is missing is told by the save itself. */
    quiet = false,
  ): Promise<void> {
    const wants: {
      row: Record<string, unknown>;
      field: Field;
      target: string;
      object: string;
      id: unknown;
      /** What is left of the path: more links, then the field. */
      rest: string[];
    }[] = [];
    const empty = (v: unknown) => v === null || v === undefined || v === '';
    const scan = (
      fields: readonly Field[],
      row: Record<string, unknown>,
      base: Record<string, unknown> | undefined,
      prefix: string,
      /** A row of a table as it was; rows are written whole. */
      was = base,
    ) => {
      for (const f of fields) {
        if (f.fetch === undefined || f.live) continue; // live: fillCopies
        const [linkName = '', ...rest] = f.fetch.split('.');
        // Another link, and nobody typed a value for it: the old copy goes.
        if (
          f.refetch &&
          was &&
          Object.hasOwn(row, linkName) &&
          (row[linkName] ?? null) !== (was[linkName] ?? null) &&
          (!Object.hasOwn(row, f.name) || alike(f, row[f.name], was[f.name]))
        )
          row[f.name] = null;
        // On update, only fields whose value or link is being written.
        if (base && !Object.hasOwn(row, f.name) && !Object.hasOwn(row, linkName)) continue;
        const cur = Object.hasOwn(row, f.name) ? row[f.name] : base?.[f.name];
        if (!empty(cur)) continue;
        const link = fields.find((x) => x.name === linkName);
        const id = Object.hasOwn(row, linkName) ? row[linkName] : base?.[linkName];
        wants.push({
          row,
          field: f,
          target: `${prefix}.${f.name}`,
          object: link?.to ?? '',
          id,
          rest,
        });
      }
    };
    scan(def.fields, values, before, def.name);
    for (const f of def.fields)
      if (f.type === 'table' && Array.isArray(values[f.name]))
        (values[f.name] as Record<string, unknown>[]).forEach((row, i) =>
          scan(
            f.fields ?? [],
            row,
            undefined,
            `${def.name}.${f.name}[${i}]`,
            (before?.[f.name] as Record<string, unknown>[] | undefined)?.find(
              (r) => r['id'] !== undefined && r['id'] === row['id'],
            ),
          ),
        );
    for (;;) {
      const byObject = new Map<string, typeof wants>();
      for (const w of wants)
        if (w.rest.length && !empty(w.id) && objects.has(w.object))
          byObject.set(w.object, [...(byObject.get(w.object) ?? []), w]);
      if (!byObject.size) break;
      for (const [object, ws] of byObject) {
        const t = objects.get(object)!;
        const cols = [...new Set(ws.map((w) => w.rest[0]!))];
        const rows = await tx.query(
          sql`SELECT id, ${join(cols.map((c) => ident(c)))} FROM ${ref(t.table)} WHERE id = ANY(${ws.map((w) => String(w.id))}::uuid[]) AND tenant_id = ${ctx.tenantId}`,
        );
        const byId = new Map(rows.map((r) => [r['id'] as string, visible(r)]));
        for (const w of ws) {
          const name = w.rest.shift()!;
          const v = byId.get(String(w.id))?.[name];
          if (w.rest.length) {
            w.object = t.def.fields.find((f) => f.name === name)?.to ?? '';
            w.id = v;
          } else if (!empty(v)) w.row[w.field.name] = v;
        }
      }
    }
    if (quiet) return;
    const issues = wants
      .filter((w) => w.field.required && empty(w.row[w.field.name]))
      .map((w): FieldIssue => ({
        target: w.target,
        code: 'DV001',
        message: `'${w.field.name}' is required (nothing to fetch from ${w.field.fetch})`,
      }));
    // The source has no pattern of its own, or another one.
    for (const w of wants)
      if (!fitsPattern(w.field, w.row[w.field.name]))
        issues.push({ target: w.target, code: 'DV030', message: patternText(w.field) });
    if (issues.length) throw new ValidationError(issues);
  }

  return { resolveKeys, dependentLinks, mismatches, checkLinks, fillFetched };
}

export type RecordLinks = ReturnType<typeof createLinks>;
