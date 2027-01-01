// SPDX-License-Identifier: AGPL-3.0-or-later
/** Many records: lists with groups and totals, and the sums of reports. */
import {
  linkFilterField,
  modelFor,
  nearOrFar,
  systemFilterFields,
  type Field,
  type ObjectDef,
} from '@specdesk/spec';
import { ident, join, sql, unsafeRaw, type Identifier, type Sql } from '../db/sql.js';
import type { Row } from '../db/types.js';
import { AGGREGATE_GROUPS, POINTS, STACK_PARTS, type AggregateGroup } from './aggregate.js';
import { condition, escapeLike, groupKey, rowCondition } from './conditions.js';
import { DataError } from './errors.js';
import { joinFar } from './far.js';
import { linkedCondition } from './linked.js';
import { historyAccess } from './permissions.js';
import { LIST_LIMIT, queryableFields, type Condition, type ListQuery } from './query.js';
import type { RecordBase } from './record-base.js';
import { guard, unseen, visible, type ObjectInfo } from './record-base.js';
import type { Ctx, Doc, ListGroup, ListResult, RecordService, Totals } from './record-types.js';
import type { RecordValues } from './record-values.js';

/** The records whose history the caller sees (D-195), as a condition; undefined: all. */
export function historyOf(ctx: Ctx, o: ObjectInfo, col?: (field: string) => Sql | Identifier) {
  const conds = historyAccess(o.def, ctx.roles).map((a) =>
    rowCondition(o.def, o.table, a, { userId: ctx.userId }, col),
  );
  return conds.includes(undefined) ? undefined : join(conds as Sql[], ' OR ');
}

/** Whether a role sees only some of the records, so that each has to be asked for. */
export const someRows = (def: ObjectDef): boolean =>
  Object.values(def.permissions).some((p) => p.only !== undefined || p.where !== undefined);

/** Adds the sums of a list to its page: the same sums as those of a report over these records. */
async function addTotals(
  service: Pick<RecordService, 'aggregate'>,
  ctx: Ctx,
  object: string,
  query: ListQuery,
  out: ListResult,
): Promise<void> {
  const fields = query.totals!;
  const ask = {
    where: [
      ...Object.entries(query.filter ?? {}).map(([field, v]): Condition =>
        v === null ? { field, op: 'null', value: true } : { field, op: 'eq', value: v },
      ),
      ...(query.where ?? []),
    ],
    ...(query.assignedToMe ? { assignedToMe: true } : {}),
    ...(query.current ? { current: true } : {}),
    measures: fields.map((field) => ({ fn: 'sum' as const, field })),
  };
  const named = (values: readonly (string | number | null)[] = []): Totals =>
    Object.fromEntries(fields.map((f, i) => [f, (values[i] as string | null | undefined) ?? null]));
  // One after the other: a list shall not take more connections because it has a foot.
  const [all] = await service.aggregate(ctx, object, ask);
  out.totals = named(all?.values);
  if (!query.group || !out.groups?.length) return;
  const { field, by } = query.group;
  const sums = await service.aggregate(ctx, object, {
    ...ask,
    group: by ? { field, by } : { field },
    only: out.groups.map((g) => g.key),
    limit: out.groups.length,
  });
  const of = new Map(sums.map((r) => [r.key, r.values]));
  for (const g of out.groups) g.totals = named(of.get(g.key));
}

/** What a list in groups adds to its rows. */
const GROUP_COLUMNS = ['sd_n', 'sd_key', 'sd_rank', 'sd_at', 'sd_of'];

/**
 * What a select sorts by (D-214): the place of its value among the options as written, so that
 * low, normal, high is that order. A value that is none of them has no place: it comes last.
 */
function optionRank(f: Field | undefined, col: Sql): Sql {
  if (f?.type !== 'select' || !f.options) return col;
  return sql`array_position(${f.options.map((o) => o.value)}::text[], ${col}::text)`;
}

/** Ranks rows by the first search field: starts with the words, contains them, other. */
function searchRank(c: Condition & { op: 'search' }): Sql {
  const first = ident(c.fields[0]!);
  const text = c.value.map(escapeLike).join(' ');
  return sql`CASE WHEN ${first}::text ILIKE ${`${text}%`} THEN 0 WHEN ${first}::text ILIKE ${`%${text}%`} THEN 1 ELSE 2 END`;
}

export function createLists(base: RecordBase, derived: RecordValues) {
  const {
    db,
    model,
    may,
    readOf,
    app,
    info,
    ref,
    seenBy,
    shownTo,
    checkId,
    amends,
    partOfCurrent,
  } = base;

  const { loopsOf } = derived;

  /** `q=` searches only what the caller may read, whatever the query was parsed with. */
  const searchable = (def: ObjectDef, c: Condition & { op: 'search' }) => ({
    ...c,
    fields: c.fields.filter((f) => f === 'record_name' || def.fields.some((x) => x.name === f)),
  });

  /** `session.course.name` (D-285): read from the linked records, as far as the caller may. */
  const farOf = (ctx: Ctx, def: ObjectDef, paths: string[], objects: readonly ObjectDef[]) =>
    joinFar(paths, def, {
      objects,
      tableOf: (to) => info(to).table,
      ref,
      tenant: ctx.tenantId,
      scope: (to, colOf) => {
        const t = info(to);
        return rowCondition(t.def, t.table, readOf(ctx, t.def), { userId: ctx.userId }, colOf);
      },
    });

  /**
   * A filter over one or two links (`machine.hall=north`, D-355): records whose linked record is one of
   * those the caller may read and meets it. One they may not read is as empty as no link, as in
   * the groups of a report. Undefined: the field is no link.
   */
  const overLink = (
    ctx: Ctx,
    def: ObjectDef,
    c: Condition,
    colOf: (field: string) => Sql | Identifier = (f) => ident(f),
  ): Sql | undefined => {
    const [link] = c.field.split('.');
    if (link === c.field || !def.fields.some((f) => f.name === link && f.type === 'link'))
      return undefined;
    const f = linkFilterField(modelFor(model, ctx.roles).objects, def, c.field);
    if (!f) throw new DataError(`${def.name}.${c.field}`, 'DA005', `cannot filter on '${c.field}'`);
    return linkedCondition(c, { ...f, app }, colOf, condition, (object) => {
      const t = info(object);
      const scope = rowCondition(t.def, t.table, readOf(ctx, t.def), { userId: ctx.userId });
      return [sql`tenant_id = ${ctx.tenantId}`, sql`deleted_at IS NULL`, ...(scope ? [scope] : [])];
    });
  };

  /** The rows of a list by group (faz-29/03c): choices in their order, links by their name. */
  function groupedList(
    ctx: Ctx,
    o: ObjectInfo,
    def: ObjectDef,
    g: NonNullable<ListQuery['group']>,
    where: Sql[],
    order: Sql[],
  ): Sql {
    const refuse = (why: string) => new DataError(`${o.def.name}.${g.field}`, 'DA005', why);
    const { objects } = modelFor(model, ctx.roles);
    const f = (nearOrFar(objects, def, g.field) ?? systemFilterFields(def)[g.field]) as
      Field | undefined;
    const date = f?.type === 'date' || f?.type === 'datetime';
    if (!f || !['select', 'link', 'bool', 'text', 'int', 'date', 'datetime'].includes(f.type))
      throw refuse(`cannot group by '${g.field}'`);
    if (date !== (g.by !== undefined))
      throw refuse(date ? `'${g.field}' needs a unit, as :month` : `'${g.field}' is no date`);
    const target = objects.find((x) => f.type === 'link' && x.name === f.to);
    const title = target && `${g.field}.${target.title_field ?? 'record_name'}`;
    const named = objects.map((x) => ({
      ...x,
      fields: [...x.fields, { name: 'record_name', type: 'text' } as Field],
    }));
    const far = farOf(ctx, def, title ? [g.field, title] : [g.field], named);
    const at = far.fields.get(g.field) ?? {
      col: sql`${ident('sd_p', g.field)}`,
      type: o.table.columns.find((c) => c.name === g.field)?.type ?? 'text',
    };
    const key = groupKey(at.col, at.type, g.by, o.def.timezone);
    const rank = title
      ? (far.fields.get(title)?.col ?? at.col)
      : g.by
        ? key
        : f.type === 'select'
          ? optionRank(f, at.col)
          : at.col;
    const dir = unsafeRaw(g.desc ? 'DESC' : 'ASC');
    // The order inside a group is that of the list; its place is counted before the joins.
    return sql`SELECT *, row_number() OVER (PARTITION BY sd_key ORDER BY sd_n) AS sd_at,
        count(*) OVER (PARTITION BY sd_key) AS sd_of
      FROM (SELECT sd_p.*, ${key} AS sd_key, ${rank} AS sd_rank
        FROM (SELECT *, row_number() OVER (ORDER BY ${join(order)}) AS sd_n
          FROM ${ref(o.table)} WHERE ${join(where, ' AND ')}) sd_p ${join(far.joins, ' ')}) sd_g
      ORDER BY sd_rank ${dir} NULLS LAST, sd_key NULLS LAST, sd_n`;
  }

  /** Records the caller has an open assignment on. */
  const assignedTo = (ctx: Ctx, object: string, id: Sql): Sql =>
    sql`${id} IN (SELECT record_id FROM sd_core.assignments
      WHERE tenant_id = ${ctx.tenantId} AND app = ${app} AND object = ${object}
        AND user_id = ${ctx.userId ?? null} AND done_at IS NULL AND removed_at IS NULL)`;

  /**
   * The rate of a record of `o` as SQL (D-248): that of its day or the last one before it, in units
   * of the app's currency; null when there is none. Of two for one day the later typed counts.
   */
  function rateOf(ctx: Ctx, o: ObjectInfo, col: (f: string) => Sql) {
    const { field, date } = o.def.currency!;
    const zone = o.def.timezone ?? 'UTC';
    const local = (f: string) => sql`(${col(f)} AT TIME ZONE ${zone})::date`;
    const made = local('created_at');
    const timed = date && o.def.fields.find((f) => f.name === date)?.type === 'datetime';
    const day = date ? sql`coalesce(${timed ? local(date) : col(date)}, ${made})` : made;
    const currency = col(field);
    return {
      currency,
      day,
      foreign: sql`${currency} <> ${model.app.currency ?? ''}`,
      rate: sql`(SELECT sd_r.rate FROM ${ref(info(model.app.rates!).table)} sd_r
        WHERE sd_r.tenant_id = ${ctx.tenantId} AND sd_r.deleted_at IS NULL
          AND sd_r.currency = ${currency} AND sd_r.date <= ${day} AND sd_r.rate > 0
        ORDER BY sd_r.date DESC, sd_r.id DESC LIMIT 1)`,
    };
  }

  const service: Pick<RecordService, 'list' | 'aggregate'> = {
    async list(ctx, object, query = {}) {
      const o = info(object);
      const scope = rowCondition(o.def, o.table, may(ctx, o.def, 'read'), { userId: ctx.userId });
      const def = seenBy(ctx, o.def);
      const queryable = queryableFields(def);
      const where = [
        sql`tenant_id = ${ctx.tenantId}`,
        query.deleted ? sql`deleted_at IS NOT NULL` : sql`deleted_at IS NULL`,
      ];
      if (scope) where.push(scope);
      if (query.deleted) {
        const mine = rowCondition(o.def, o.table, may(ctx, o.def, 'delete'), {
          userId: ctx.userId,
        });
        if (mine) where.push(mine);
      }
      if (query.assignedToMe) where.push(assignedTo(ctx, object, sql`id`));
      if (query.current) {
        const part = partOfCurrent(o);
        if (part) where.push(part.met);
        if (amends(o)) where.push(sql`replaced_by IS NULL`);
      }
      const conds: Condition[] = [
        ...Object.entries(query.filter ?? {}).map(([field, v]): Condition =>
          v === null ? { field, op: 'null', value: true } : { field, op: 'eq', value: v },
        ),
        ...(query.where ?? []).map((c) => (c.op === 'search' ? searchable(def, c) : c)),
      ];
      for (const c of conds) {
        if (c.op === 'search') {
          where.push(c.fields.length ? condition(c, 'text') : sql`false`);
          continue;
        }
        const far = overLink(ctx, def, c);
        if (far) {
          where.push(far);
          continue;
        }
        if (!queryable.has(c.field))
          throw new DataError(`${object}.${c.field}`, 'DA005', `cannot filter on '${c.field}'`);
        where.push(
          condition(
            c,
            o.table.columns.find((x) => x.name === c.field)?.type ?? 'text',
            undefined,
            undefined,
            {
              tenantId: ctx.tenantId,
              app,
              object,
              seen: c.op === 'was' ? historyOf(ctx, o) : undefined,
            },
          ),
        );
      }
      // A copy: a fragment is read when the query runs.
      const shownWhere = [...where];
      let loops: string[] = [];
      const inLoop = () => sql`id = ANY(${loops}::uuid[])`;
      /** The record above is one of those shown. */
      let underShown = sql`false`;
      if (query.tree) {
        const { field, under } = query.tree;
        if (!def.fields.some((f) => f.name === field && f.tree))
          throw new DataError(
            `${object}.${field}`,
            'DA005',
            `'${field}' is not the parent of a tree view`,
          );
        if (under !== undefined) checkId(object, under);
        const up = sql`${ref(o.table)}.${ident(field)}`;
        // Inside, the plain column names of the conditions are those of the record above.
        underShown = sql`EXISTS (SELECT 1 FROM ${ref(o.table)} above
          WHERE above.id = ${up} AND ${join(shownWhere, ' AND ')})`;
        loops = await loopsOf(ctx, o, field);
        // Records in a loop stand side by side at the top, and under none.
        if (under === undefined)
          where.push(
            loops.length ? sql`(NOT ${underShown} OR ${inLoop()})` : sql`NOT ${underShown}`,
          );
        else {
          where.push(sql`${ident(field)} = ${under}`);
          if (loops.length) where.push(sql`NOT ${inLoop()}`);
        }
      }
      const sorts = query.sort
        ? [query.sort].flat()
        : [{ field: query.deleted ? 'updated_at' : 'created_at', dir: 'desc' as const }];
      const order: Sql[] = [];
      const search = conds.find((c) => c.op === 'search');
      if (search?.fields.length && !query.sort) order.push(searchRank(search));
      for (const k of sorts) {
        if (!queryable.has(k.field)) {
          throw new DataError(`${object}.${k.field}`, 'DA005', `cannot sort on '${k.field}'`);
        }
        const dir = unsafeRaw(k.dir === 'desc' ? 'DESC' : 'ASC');
        const f = def.fields.find((x) => x.name === k.field);
        const by = optionRank(f, sql`${ident(k.field)}`);
        // Never empty; without NULLS LAST the `newest` index gives the order (physical.ts).
        order.push(k.field === 'created_at' ? sql`${by} ${dir}` : sql`${by} ${dir} NULLS LAST`);
      }
      const last = sorts[sorts.length - 1]?.dir === 'desc' ? 'DESC' : 'ASC';
      order.push(sql`id ${unsafeRaw(last)}`);
      const limit = Math.min(
        Math.max(1, Math.trunc(query.limit ?? LIST_LIMIT.default)),
        LIST_LIMIT.max,
      );
      const offset = Math.max(0, Math.trunc(query.offset ?? 0));
      // Page and count run as two queries in parallel: a count window over the page
      // query forces a full scan and sort before LIMIT applies (faz-9/07).
      const page = query.group
        ? groupedList(ctx, o, def, query.group, where, order)
        : sql`SELECT * FROM ${ref(o.table)}
            WHERE ${join(where, ' AND ')}
            ORDER BY ${join(order)}`;
      const [rows, counted] = await guard(o.table, object, () =>
        Promise.all([
          db.query(sql`${page} LIMIT ${limit} OFFSET ${offset}`),
          db.query(
            sql`SELECT count(*)::int8 AS n FROM ${ref(o.table)} WHERE ${join(where, ' AND ')}`,
          ),
        ]),
      );
      const total = Number(counted[0]?.['n'] ?? 0);
      const shown = shownTo(ctx, o.def);
      // A delete is the last write of a deleted record: who changed it last deleted it.
      const when = (r: Row): Row =>
        query.deleted ? { deleted_at: r['deleted_at'], deleted_by: r['updated_by'] } : {};
      const groups: ListGroup[] = [];
      if (query.group)
        for (const r of rows) {
          const key = (r['sd_key'] as string | null) ?? null;
          const last = groups.at(-1);
          if (last?.key === key) last.rows++;
          else groups.push({ key, count: Number(r['sd_of']), at: Number(r['sd_at']), rows: 1 });
        }
      const out: ListResult = {
        rows: rows.map((r) => shown({ ...visible(r, GROUP_COLUMNS), ...when(r) } as Doc)),
        total,
        ...(query.group ? { groups } : {}),
      };
      if (query.totals?.length && !query.deleted && !query.tree)
        try {
          await addTotals(service, ctx, object, query, out);
        } catch (e) {
          if (!(e instanceof DataError) || e.code !== 'DA016') throw e;
          const { target, code, detail: message, hint } = e;
          delete out.totals;
          out.totals_problem = { target, code, message, hint };
        }
      if (!query.tree) return out;
      const up = ident(query.tree.field);
      const below = await db.query<{ id: string; n: number }>(
        sql`SELECT ${up} AS id, count(*)::int AS n FROM ${ref(o.table)}
          WHERE ${join(
            [
              ...shownWhere,
              sql`${up} = ANY(${rows.map((r) => r['id'])}::uuid[])`,
              ...(loops.length ? [sql`NOT ${inLoop()}`] : []),
            ],
            ' AND ',
          )}
          GROUP BY 1`,
      );
      const children = Object.fromEntries(below.map((r) => [r.id, r.n]));
      if (!loops.length || query.tree.under !== undefined) return { ...out, children };
      // Only where the reader sees the record above too: no word about hidden ones.
      const marked = await db.query<{ id: string }>(
        sql`SELECT id FROM ${ref(o.table)}
          WHERE ${join([...shownWhere, underShown, inLoop(), sql`id = ANY(${rows.map((r) => r['id'])}::uuid[])`], ' AND ')}`,
      );
      return { ...out, children, loops: marked.map((r) => r.id) };
    },

    async aggregate(ctx, object, query) {
      const o = info(object);
      const readable = may(ctx, o.def, 'read');
      const def = seenBy(ctx, o.def);
      const queryable = queryableFields(def);
      const groups: AggregateGroup[] =
        query.groups ?? [query.group, query.group && query.stack].flatMap((g) => g ?? []);
      // `lines.item` / `sum:lines.quantity`: the rows of that child table, joined to their
      // parent, which keeps the tenant, delete and own-record rules (faz-10/01).
      const sided =
        groups.find((g) => g.sides) ??
        (query.sides ? { field: '', sides: query.sides } : undefined);
      const named = [
        ...(query.sides ?? []).map((x) => x.field),
        ...groups.flatMap((g) => (g.sides ? g.sides.map((x) => x.field) : [g.field])),
        ...query.measures.flatMap((m) => [
          ...(m.fn === 'count' || m.fn === 'share' ? [] : [m.field]),
          ...[
            ...(m.where ?? []),
            ...(m.minus ?? []),
            ...(m.fn === 'share' ? (m.of ?? []) : []),
          ].map((c) => c.field),
        ]),
        ...(query.where ?? []).map((c) => c.field),
      ];
      const far = farOf(
        ctx,
        def,
        groups.flatMap((g) => (g.sides ? [] : [g.field])),
        modelFor(model, ctx.roles).objects,
      );
      const isLink = (f: string) =>
        def.fields.some((x) => x.type === 'link' && f.startsWith(`${x.name}.`));
      const asked = new Set((query.where ?? []).map((c) => c.field).filter(isLink));
      const dotted = named.filter((f) => f.includes('.') && !far.fields.has(f) && !asked.has(f));
      const childName = dotted[0]?.split('.')[0];
      const childDef = childName
        ? def.fields.find((f) => f.name === childName && f.type === 'table')
        : undefined;
      if (childName && !childDef)
        throw new DataError(
          `${object}.${childName}`,
          'DA005',
          `'${childName}' is not a table field`,
        );
      for (const f of dotted)
        if (f.split('.')[0] !== childName)
          throw new DataError(`${object}.${f}`, 'DA005', 'a report reads one child table');
      const childTable = childName ? o.children.get(childName)! : undefined;
      const childFields = childDef
        ? queryableFields({ ...o.def, fields: childDef.fields ?? [] })
        : undefined;
      const fieldDef = (f: string) =>
        f.includes('.')
          ? childDef?.fields?.find((x) => x.name === f.split('.')[1])
          : o.def.fields.find((x) => x.name === f);
      const convert = query.measures.some(
        (m) => m.fn !== 'count' && m.fn !== 'share' && fieldDef(m.field)?.currency_field,
      );
      // The lookup of a rate has columns of the same names: the record's need theirs in front.
      const P = childTable || convert || far.joins.length ? 'sd_p' : undefined;
      /** Column of a field: `lines.x` in the child row, others in the parent. */
      const col = (f: string): Sql =>
        f.includes('.')
          ? sql`${ident('sd_c', f.split('.')[1]!)}`
          : sql`${P ? ident(P, f) : ident(f)}`;
      const known = (f: string) =>
        f.includes('.') ? (childFields?.has(f.split('.')[1]!) ?? false) : queryable.has(f);
      const colType = (f: string) => {
        const t = f.includes('.') ? childTable! : o.table;
        const name = f.includes('.') ? f.split('.')[1] : f;
        return t.columns.find((x) => x.name === name)?.type ?? 'text';
      };
      const where = [sql`${col('tenant_id')} = ${ctx.tenantId}`, sql`${col('deleted_at')} IS NULL`];
      const scope = rowCondition(o.def, o.table, readable, { userId: ctx.userId }, col);
      if (scope) where.push(scope);
      // Only the record that counts, unless the question is about the others (D-250).
      if (amends(o) && !named.includes('replaced_by'))
        where.push(sql`${col('replaced_by')} IS NULL`);
      const part = partOfCurrent(o, col);
      if (part && !query.where?.some((c) => c.op === 'eq' && c.field === part.link))
        where.push(part.met);
      if (query.assignedToMe) where.push(assignedTo(ctx, object, col('id')));
      const seen = historyOf(ctx, o, col);
      const history = { tenantId: ctx.tenantId, app, object, seen };
      for (const c of query.where ?? []) {
        if (c.op === 'search') {
          const own = searchable(def, c);
          where.push(own.fields.length ? condition(own, 'text', undefined, col) : sql`false`);
          continue;
        }
        const away = overLink(ctx, def, c, col);
        if (away) {
          where.push(away);
          continue;
        }
        if (!known(c.field))
          throw new DataError(`${object}.${c.field}`, 'DA005', `cannot filter on '${c.field}'`);
        where.push(condition(c, colType(c.field), col(c.field), col, history));
      }
      const rate = convert ? rateOf(ctx, o, col) : undefined;
      /** An amount in the app's currency (D-248), rounded to cents as a person would. */
      const amount = (f: string): Sql =>
        rate && fieldDef(f)?.currency_field
          ? sql`CASE WHEN ${rate.foreign} THEN round(${col(f)} * ${rate.rate}, 2) ELSE ${col(f)} END`
          : col(f);
      const conds = (list: readonly Condition[]): Sql =>
        join(
          list.map((c) => {
            if (!known(c.field))
              throw new DataError(`${object}.${c.field}`, 'DA005', `cannot filter on '${c.field}'`);
            return condition(c, colType(c.field), col(c.field), col, history);
          }),
          ' AND ',
        );
      if (sided && (sided.by || groups.filter((g) => g.sides).length > 1))
        throw new DataError(object, 'DA005', 'one group over sides, without a date unit');
      const values = query.measures.map((m, i) => {
        if (m.fn === 'share') {
          if (sided) throw new DataError(object, 'DA005', 'share does not add up over sides');
          const of = m.of?.length ? sql` FILTER (WHERE ${conds(m.of)})` : sql``;
          const hit = conds([...m.where, ...(m.of ?? [])]);
          return sql`round(100.0 * count(*) FILTER (WHERE ${hit}) / nullif(count(*)${of}, 0), 1)::text AS ${ident(`v${i}`)}`;
        }
        const filter = m.where?.length ? sql` FILTER (WHERE ${conds(m.where)})` : sql``;
        // Signed values (faz-10/02): `minus` rows and `-` sides count negative.
        const signed = (x: Sql): Sql => {
          const s = sided && m.fn !== 'count' ? sql`${x} * sd_s.sign` : x;
          return m.minus?.length ? sql`CASE WHEN ${conds(m.minus)} THEN -(${s}) ELSE ${s} END` : s;
        };
        if (m.fn === 'count')
          return m.minus?.length
            ? sql`coalesce(sum(${signed(sql`1`)})${filter}, 0)::int8 AS ${ident(`v${i}`)}`
            : sql`count(*)${filter}::int8 AS ${ident(`v${i}`)}`;
        if (!known(m.field))
          throw new DataError(`${object}.${m.field}`, 'DA005', `cannot aggregate '${m.field}'`);
        if (sided && m.fn !== 'sum')
          throw new DataError(
            `${object}.${m.field}`,
            'DA005',
            `${m.fn} does not add up over sides`,
          );
        if (m.minus?.length && m.fn !== 'sum')
          throw new DataError(`${object}.${m.field}`, 'DA005', `${m.fn} cannot take minus`);
        const fn = unsafeRaw(m.fn);
        const scale = fieldDef(m.field)?.scale;
        const expr =
          m.fn === 'avg' && scale !== undefined
            ? sql`round(avg(${amount(m.field)})${filter}, ${scale})`
            : sql`${fn}(${signed(amount(m.field))})${filter}`;
        return sql`(${expr})::text AS ${ident(`v${i}`)}`;
      });
      const keys = groups.map((g) => {
        if (g.sides) {
          for (const x of g.sides)
            if (!known(x.field))
              throw new DataError(`${object}.${x.field}`, 'DA005', `cannot group by '${x.field}'`);
          return sql`sd_s.k::text`;
        }
        const away = far.fields.get(g.field);
        if (!away && !known(g.field))
          throw new DataError(`${object}.${g.field}`, 'DA005', `cannot group by '${g.field}'`);
        return groupKey(
          away?.col ?? col(g.field),
          away?.type ?? colType(g.field),
          g.by,
          o.def.timezone,
        );
      });
      if (query.only && keys[0]) {
        const some = sql`${keys[0]} = ANY(${query.only.filter((k) => k !== null)}::text[])`;
        where.push(query.only.includes(null) ? sql`(${some} OR ${keys[0]} IS NULL)` : some);
      }
      const near = childTable
        ? sql`${ref(childTable)} sd_c JOIN ${ref(o.table)} sd_p ON sd_c.parent_id = sd_p.id`
        : P
          ? sql`${ref(o.table)} sd_p`
          : ref(o.table);
      const base = far.joins.length ? sql`${near} ${join(far.joins, ' ')}` : near;
      // A group over sides: each row once per side with a value (faz-10/02).
      const from = sided?.sides
        ? sql`${base} CROSS JOIN LATERAL (VALUES ${join(
            sided.sides.map((x) => sql`(${col(x.field)}, ${unsafeRaw(String(x.sign))})`),
          )}) AS sd_s(k, sign)`
        : base;
      if (sided) where.push(sql`sd_s.k IS NOT NULL`);
      const keyCols = keys.length
        ? join(keys.map((k, i) => sql`${k} AS ${ident(`sd_k${i}`)}`))
        : sql`NULL::text AS sd_k0`;
      const positions = join(keys.map((_, i) => unsafeRaw(String(i + 1))));
      const order = join(
        keys.map((key, i) => {
          const g = groups[i]!;
          const f = g.sides ? undefined : (far.fields.get(g.field)?.def ?? fieldDef(g.field));
          const place = sql`${unsafeRaw(String(i + 1))} NULLS LAST`;
          return f?.type === 'select' ? sql`${optionRank(f, key)} NULLS LAST, ${place}` : place;
        }),
      );
      if (rate) {
        const used = query.measures.flatMap((m) =>
          m.fn === 'count' || m.fn === 'share' || !fieldDef(m.field)?.currency_field
            ? []
            : [
                m.where?.length
                  ? sql`(${col(m.field)} <> 0 AND ${conds(m.where)})`
                  : sql`${col(m.field)} <> 0`,
              ],
        );
        const [none] = await guard(o.table, object, () =>
          db.query<{ name: string; currency: string; day: string }>(
            sql`SELECT ${col('record_name')} AS name, ${rate.currency} AS currency, (${rate.day})::text AS day
              FROM ${from}
              WHERE ${join([...where, rate.foreign, sql`(${join(used, ' OR ')})`, sql`${rate.rate} IS NULL`], ' AND ')}
              ORDER BY 3, 1 LIMIT 1`,
          ),
        );
        if (none && unseen(ctx, o.def)(o.def.currency!.field))
          throw new DataError(object, 'DA016', 'a rate for a currency is missing');
        if (none)
          throw new DataError(
            `${object}.${o.def.currency!.field}`,
            'DA016',
            `no rate for ${none.currency} on ${none.day} (${none.name}); rates are in ${model.app.rates}`,
            {
              hint: `add a ${model.app.rates} record: ${none.currency}, dated ${none.day} or earlier`,
            },
          );
      }
      if (query.points) {
        const xy = query.measures.flatMap((m) => ('field' in m ? [m.field] : []));
        const named = def.fields.find((f) => f.name === def.title_field && f.type === 'text');
        const title = named
          ? sql`coalesce(nullif(${col(named.name)}, ''), ${col('record_name')})`
          : col('record_name');
        const rows = await guard(o.table, object, () =>
          db.query<{ id: string; title: string; x: string; y: string }>(sql`SELECT
              ${col('id')}::text AS id, ${title} AS title,
              (${amount(xy[0]!)})::text AS x, (${amount(xy[1]!)})::text AS y
            FROM ${from}
            WHERE ${join([...where, ...xy.map((f) => sql`${col(f)} IS NOT NULL`)], ' AND ')}
            ORDER BY ${col('created_at')} DESC, ${col('id')} DESC LIMIT ${POINTS + 1}`),
        );
        return rows.map((r) => ({ key: r.id, title: r.title, values: [r.x, r.y] }));
      }
      if (query.reached) {
        const f = query.reached;
        // How far each record got along the steps, and whether it can still go on.
        const place = sql`array_position(${query.steps ?? []}::text[], s.state)`;
        const furthest = query.steps
          ? sql`, f AS (SELECT max(${place}) AS at,
              bool_or(r.state = ANY(${o.def.workflow!.final}::text[])) AS ended
              FROM s JOIN r USING (id) GROUP BY id)`
          : sql``;
        const stayed = query.steps
          ? sql`, (SELECT count(*) FROM f WHERE NOT ended AND at = ${place}) AS open,
              (SELECT count(*) FROM f WHERE ended AND at = ${place}) AS ended`
          : sql``;
        // The state a record is in counts too: a record may be older than its history. Each line
        // of the history names the state before and the one after.
        const rows = await guard(o.table, object, () =>
          db.query<{ state: string; n: string; open?: string; ended?: string }>(sql`WITH r AS (
              SELECT ${col('id')} AS id, ${col(f)}::text AS state,
                ${seen ? sql`(${seen})` : sql`true`} AS seen FROM ${from}
              WHERE ${join(where, ' AND ')}),
            s AS (SELECT id, state FROM r UNION
              SELECT r.id, was.state FROM r JOIN sd_core.audit a ON a.record_id = r.id AND r.seen
              CROSS JOIN LATERAL (VALUES (a.changes -> ${f} ->> 0), (a.changes -> ${f} ->> 1)) AS was(state)
              WHERE a.tenant_id = ${ctx.tenantId} AND a.app = ${app} AND a.object = ${object}
                AND a.changes -> ${f} IS NOT NULL)
            ${furthest}
            SELECT state, count(*) AS n${stayed} FROM s WHERE state IS NOT NULL GROUP BY 1 ORDER BY 1`),
        );
        return rows.map((r) => ({
          key: r.state,
          values: [r.n, ...(query.steps ? [r.open ?? 0, r.ended ?? 0] : [])].map(Number),
        }));
      }
      if (query.stack || query.top) {
        const vs = query.measures.map((_, i) => ident(`v${i}`));
        const v0 = sql`${vs[0]!}::numeric`;
        const adds = query.measures.every((m) => m.fn === 'count' || m.fn === 'sum');
        const top = query.top;
        // Every part and group ranked by all it holds; the small ones become one. Without `top` the
        // groups stand in their own order and the largest keys drop out, as below.
        const rows = await guard(o.table, object, () =>
          db.query(sql`WITH g AS (SELECT ${keyCols}${query.stack ? sql`` : sql`, NULL::text AS sd_k1`}, ${join(values)}
              FROM ${from} WHERE ${join(where, ' AND ')} GROUP BY ${positions}),
            t AS (SELECT *, coalesce(sum(${v0}) OVER (PARTITION BY sd_k1), 0) AS sd_t,
              sum(${v0}) OVER (PARTITION BY sd_k0) AS sd_u FROM g),
            n AS (SELECT *, dense_rank() OVER (ORDER BY sd_t DESC, sd_k1 NULLS LAST) AS sd_n,
              dense_rank() OVER (ORDER BY ${top ? sql`sd_u DESC NULLS LAST, ` : sql``}sd_k0 NULLS LAST) AS sd_d FROM t),
            p AS (SELECT *, sd_n >= ${STACK_PARTS} AND max(sd_n) OVER () > ${STACK_PARTS} AS sd_rest,
              ${top ? sql`sd_d > ${top}` : sql`false`} AS sd_others FROM n)
          SELECT CASE WHEN sd_others THEN NULL ELSE sd_k0 END AS sd_k0, sd_others,
            CASE WHEN sd_rest THEN NULL ELSE sd_k1 END AS sd_k1, sd_rest,
            ${join(vs.map((v) => sql`sum(${v}::numeric)::text AS ${v}`))}
          FROM p WHERE ${top && adds ? sql`true` : sql`sd_d <= ${top ?? query.limit ?? AGGREGATE_GROUPS}`}
          GROUP BY 1, 2, 3, 4
          ORDER BY 2, ${top ? sql`min(sd_d)` : sql`1 NULLS LAST`}, min(sd_n)`),
        );
        return rows.map((r) => ({
          key: r['sd_k0'] as string | null,
          ...(r['sd_others'] ? { others: true as const } : {}),
          ...(query.stack ? { stack: r['sd_k1'] as string | null } : {}),
          ...(query.stack && r['sd_rest'] ? { rest: true as const } : {}),
          values: query.measures.map((m, i) => {
            const v = r[`v${i}`] as string | null;
            return m.fn === 'count' ? Number(v) : v;
          }),
        }));
      }
      const rows = await guard(o.table, object, () =>
        db.query(sql`SELECT ${keyCols}, ${join(values)} FROM ${from}
          WHERE ${join(where, ' AND ')}
          ${keys.length ? sql`GROUP BY ${positions} ORDER BY ${order} LIMIT ${query.limit ?? AGGREGATE_GROUPS}` : sql``}`),
      );
      return rows.map((r) => ({
        key: (r['sd_k0'] as string | null) ?? null,
        ...(query.groups
          ? { keys: query.groups.map((_, i) => (r[`sd_k${i}`] as string | null) ?? null) }
          : {}),
        values: query.measures.map((m, i) => {
          const v = r[`v${i}`];
          if (v === null || v === undefined) return m.fn === 'count' ? 0 : null;
          return m.fn === 'count' ? Number(v) : String(v);
        }),
      }));
    },
  };
  return service;
}
