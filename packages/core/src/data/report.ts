// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Report views (D-108): grouped counts and sums of one object, computed in the database under
 * the same permission and tenant rules as lists, with a total row and runtime filters.
 */
import {
  parseMeasure,
  parseSides,
  type FilterContext,
  type ObjectDef,
  type ReportGroup,
  type ReportMeasure,
  type ReportViewDef,
} from '@specdesk/spec';
import {
  AGGREGATE_FNS,
  AGGREGATE_GROUPS,
  parseAggregate,
  type AggregateQuery,
  type AggregateRow,
  type Measure,
} from './aggregate.js';
import type { Condition, QueryIssue } from './query.js';
import type { Ctx, RecordService } from './records.js';

export interface ReportRow {
  /** One key per group (dates: first day, YYYY-MM-DD; null: no value). */
  keys: (string | null)[];
  /** One value per measure: count as a number, the others as decimal text. */
  values: (number | string | null)[];
}

export interface ReportCross {
  /** Index of the group that goes across. */
  column: number;
  /** One per row of the table; its keys leave out the column's. */
  rows: ReportRow[];
  /** One per column, in the order of its keys. */
  columns: ReportRow[];
}

/** Cells of a cross table at most: its rows are cut where a row would not be whole. */
export const CROSS_CELLS = 5000;

export interface ReportResult {
  object: string;
  view: string;
  groups: ReportGroup[];
  measures: ReportMeasure[];
  /** The filter applied: the view's, with runtime filters replacing those on the same field. */
  filter: string;
  rows: ReportRow[];
  /** The measures over every row of the report (`totals: true`). */
  totals?: (number | string | null)[];
  /** With `columns`: the measures per row and per column, over all their records (D-295). */
  cross?: ReportCross;
  /** More groups exist than AGGREGATE_GROUPS; the first ones are shown. */
  truncated: boolean;
}

const NOT_FILTERS = new Set(['group', 'by', 'sort', 'limit', 'offset', ...AGGREGATE_FNS]);
const fieldOf = (key: string) => key.replace(/\[.*$/, '');

/** The view filter with runtime filters on top: a runtime filter replaces the view's on its field. */
export function reportFilter(view: ReportViewDef, runtime: URLSearchParams): string {
  const base = new URLSearchParams(view.filter ?? '');
  const fields = new Set([...runtime.keys()].map(fieldOf));
  const out = new URLSearchParams();
  for (const [k, v] of base) if (!fields.has(fieldOf(k))) out.append(k, v);
  for (const [k, v] of runtime) out.append(k, v);
  return decodeURIComponent(out.toString());
}

/** Conditions of a filter text (measure `where`/`minus`); the spec check already passed it. */
function conditionsOf(rdef: ObjectDef, text: string, ctx: FilterContext): Condition[] {
  const q = parseAggregate(rdef, new URLSearchParams(text), ctx);
  if (Array.isArray(q)) throw new Error(`report filter '${text}': ${q[0]?.message ?? ''}`);
  return q.where ?? [];
}

function measureOf(rdef: ObjectDef, text: string, ctx: FilterContext): Measure {
  const p = parseMeasure(text);
  if (!p) throw new Error(`invalid measure '${text}'`);
  if (p.fn === 'share')
    return {
      fn: 'share',
      where: conditionsOf(rdef, p.where!, ctx),
      ...(p.of ? { of: conditionsOf(rdef, p.of, ctx) } : {}),
    };
  const conds = {
    ...(p.where ? { where: conditionsOf(rdef, p.where, ctx) } : {}),
    ...(p.minus ? { minus: conditionsOf(rdef, p.minus, ctx) } : {}),
  };
  return p.fn === 'count' || !p.field
    ? { fn: 'count', ...conds }
    : { fn: p.fn, field: p.field, ...conds };
}

/**
 * The object as a report sees it: its fields plus `<table>.<field>` for the fields of its
 * child tables (faz-10/01), so runtime filters on child rows parse like the parent's.
 */
export function reportDef(def: ObjectDef): ObjectDef {
  const child = def.fields.flatMap((t) =>
    t.type === 'table' ? (t.fields ?? []).map((f) => ({ ...f, name: `${t.name}.${f.name}` })) : [],
  );
  return child.length ? { ...def, fields: [...def.fields, ...child] } : def;
}

/** The aggregate query of a report, or the problems of its runtime filters. */
export function reportQuery(
  def: ObjectDef,
  view: ReportViewDef,
  runtime: URLSearchParams,
  ctx: FilterContext = {},
): AggregateQuery | QueryIssue[] {
  const issues: QueryIssue[] = [];
  for (const k of runtime.keys())
    if (NOT_FILTERS.has(k))
      issues.push({
        target: k,
        code: 'QL006',
        message: `'${k}' does not apply to a report`,
        hint: 'pass filters only; groups and measures come from the view',
      });
  if (issues.length) return issues;
  const rdef = reportDef(def);
  const parsed = parseAggregate(rdef, new URLSearchParams(reportFilter(view, runtime)), ctx);
  if (Array.isArray(parsed)) return parsed;
  return {
    ...(parsed.where ? { where: parsed.where } : {}),
    groups: view.group_by.map((g) => {
      const sides = parseSides(g.field);
      const group = { field: g.field, ...(g.by ? { by: g.by } : {}) };
      return sides ? { ...group, sides } : group;
    }),
    measures: view.measures.map((m) => measureOf(rdef, m.measure, ctx)),
    limit: AGGREGATE_GROUPS + 1,
  };
}

/** The options of a select, also one of a child table (`lines.kind`). */
function optionsOf(def: ObjectDef, name: string) {
  const [first, child] = name.split('.');
  const f = def.fields.find((x) => x.name === first);
  return (child ? f?.fields?.find((x) => x.name === child) : f)?.options;
}

function compare(a: number | string | null, b: number | string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const x = Number(a);
  const y = Number(b);
  if (!Number.isNaN(x) && !Number.isNaN(y)) return x - y;
  return String(a).localeCompare(String(b));
}

/** Runs a report view for the caller (read permission, own-records rule and tenant apply). */
export async function runReport(
  records: RecordService,
  ctx: Ctx,
  def: ObjectDef,
  view: ReportViewDef,
  runtime: URLSearchParams = new URLSearchParams(),
  now?: Date,
): Promise<ReportResult | QueryIssue[]> {
  const q = reportQuery(def, view, runtime, { userId: ctx.userId, now });
  if (Array.isArray(q)) return q;
  const sides = q.groups?.find((g) => g.sides)?.sides;
  const column = view.columns ? view.group_by.findIndex((g) => g.field === view.columns) : -1;
  const cross = column >= 0;
  /** The report by some of its groups only: averages and shares do not add up from the cells. */
  const by = (keep: (i: number) => boolean, limit: number) => {
    const groups = q.groups!.filter((_, i) => keep(i));
    return records.aggregate(ctx, def.name, {
      ...(q.where ? { where: q.where } : {}),
      ...(sides && !groups.some((g) => g.sides) ? { sides } : {}),
      groups,
      measures: q.measures,
      limit,
    });
  };
  // The totals query runs beside the grouped one (faz-9/07).
  const totals = view.totals
    ? records.aggregate(ctx, def.name, {
        ...(q.where ? { where: q.where } : {}),
        ...(sides ? { sides } : {}),
        measures: q.measures,
      })
    : undefined;
  const most = cross ? CROSS_CELLS : AGGREGATE_GROUPS;
  const [raw, totalRows, rowTotals, columnTotals] = await Promise.all([
    records.aggregate(
      ctx,
      def.name,
      cross
        ? {
            ...q,
            groups: [...q.groups!.filter((_, i) => i !== column), q.groups![column]!],
            limit: most + 1,
          }
        : q,
    ),
    totals,
    cross ? by((i) => i !== column, AGGREGATE_GROUPS + 1) : [],
    cross ? by((i) => i === column, CROSS_CELLS) : [],
  ]);
  const plain = (r: AggregateRow): ReportRow => ({ keys: r.keys!, values: r.values });
  /** Cells are read with the column's group last; here its key goes back to its place. */
  const cell = (r: AggregateRow): ReportRow => ({
    keys: r.keys!.toSpliced(column, 0, r.keys!.at(-1)!).slice(0, -1),
    values: r.values,
  });
  let truncated = raw.length > most;
  let rows: ReportRow[] = raw
    .slice(0, most)
    .map((r) => (cross ? cell(r) : { keys: q.groups!.length ? r.keys! : [], values: r.values }));
  let lines: ReportRow[] = [];
  if (cross) {
    const id = (keys: (string | null)[]) => JSON.stringify(keys);
    const own = (r: ReportRow) => id(r.keys.filter((_, i) => i !== column));
    lines = rowTotals.slice(0, AGGREGATE_GROUPS).map(plain);
    if (truncated) {
      // The cells come row by row, so the row of the first one left out is not whole; without
      // all its cells it would look as if there was nothing there.
      const seen = new Set(rows.map(own));
      seen.delete(own(cell(raw[most]!)));
      lines = lines.filter((r) => seen.has(id(r.keys)));
    }
    truncated ||= rowTotals.length > AGGREGATE_GROUPS;
    const kept = new Set(lines.map((r) => id(r.keys)));
    rows = rows.filter((r) => kept.has(own(r)));
  }
  if (view.sort) {
    const keys = view.sort.split(',').map((k) => {
      const name = k.replace(/^-/, '');
      const g = view.group_by.findIndex((x) => x.field === name);
      const m = view.measures.findIndex((x) => x.measure === name);
      const options =
        g < 0
          ? undefined
          : (view.group_by[g]!.options ?? optionsOf(def, name)?.map((o) => o.value));
      return {
        desc: k.startsWith('-'),
        get: (r: ReportRow) => {
          if (g < 0) return r.values[m]!;
          const key = r.keys[g]!;
          if (!options || key === null) return key;
          // Like a list (D-214): the order of the options, a value that is none of them last.
          const at = options.indexOf(key);
          return at < 0 ? null : at;
        },
      };
    });
    const order = (a: ReportRow, b: ReportRow) => {
      for (const k of keys) {
        const c = compare(k.get(a), k.get(b));
        if (c) return k.desc && k.get(a) !== null && k.get(b) !== null ? -c : c;
      }
      return 0;
    };
    rows.sort(order);
    // A row stands where its total puts it; its place does not hang on the column's key.
    if (cross) {
      const wide = (r: ReportRow) => ({ ...r, keys: r.keys.toSpliced(column, 0, null) });
      lines = lines
        .map(wide)
        .sort(order)
        .map((r) => ({ ...r, keys: r.keys.toSpliced(column, 1) }));
    }
  }
  const result: ReportResult = {
    object: def.name,
    view: view.name,
    groups: view.group_by,
    measures: view.measures,
    filter: reportFilter(view, runtime),
    rows,
    truncated,
  };
  if (cross) result.cross = { column, rows: lines, columns: columnTotals.map(plain) };
  if (totalRows) result.totals = totalRows[0]?.values ?? [];
  return result;
}
