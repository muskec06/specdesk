// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Report views (D-108): grouped counts and sums of one object, computed in the database under
 * the same permission and tenant rules as lists, with a total row and runtime filters.
 */
import type { ObjectDef, ReportGroup, ReportMeasure, ReportViewDef } from '@specdesk/spec';
import {
  AGGREGATE_FNS,
  AGGREGATE_GROUPS,
  parseAggregate,
  type AggregateQuery,
  type Measure,
} from './aggregate.js';
import type { QueryIssue } from './query.js';
import type { Ctx, RecordService } from './records.js';

export interface ReportRow {
  /** One key per group (dates: first day, YYYY-MM-DD; null: no value). */
  keys: (string | null)[];
  /** One value per measure: count as a number, the others as decimal text. */
  values: (number | string | null)[];
}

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

function measureOf(m: string): Measure {
  const [fn, field] = m.split(':');
  return fn === 'count' || !field
    ? { fn: 'count' }
    : { fn: fn as Exclude<Measure['fn'], 'count'>, field };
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
  const parsed = parseAggregate(reportDef(def), new URLSearchParams(reportFilter(view, runtime)));
  if (Array.isArray(parsed)) return parsed;
  return {
    ...(parsed.where ? { where: parsed.where } : {}),
    groups: view.group_by.map((g) => ({ ...g })),
    measures: view.measures.map((m) => measureOf(m.measure)),
    limit: AGGREGATE_GROUPS + 1,
  };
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
): Promise<ReportResult | QueryIssue[]> {
  const q = reportQuery(def, view, runtime);
  if (Array.isArray(q)) return q;
  // The totals query runs beside the grouped one (faz-9/07).
  const totals = view.totals
    ? records.aggregate(ctx, def.name, {
        ...(q.where ? { where: q.where } : {}),
        measures: q.measures,
      })
    : undefined;
  const [raw, totalRows] = await Promise.all([records.aggregate(ctx, def.name, q), totals]);
  const truncated = raw.length > AGGREGATE_GROUPS;
  const rows: ReportRow[] = raw
    .slice(0, AGGREGATE_GROUPS)
    .map((r) => ({ keys: q.groups!.length ? r.keys! : [], values: r.values }));
  if (view.sort) {
    const keys = view.sort.split(',').map((k) => {
      const name = k.replace(/^-/, '');
      const g = view.group_by.findIndex((x) => x.field === name);
      const m = view.measures.findIndex((x) => x.measure === name);
      return {
        desc: k.startsWith('-'),
        get: (r: ReportRow) => (g >= 0 ? r.keys[g]! : r.values[m]!),
      };
    });
    rows.sort((a, b) => {
      for (const k of keys) {
        const c = compare(k.get(a), k.get(b));
        if (c) return k.desc && k.get(a) !== null && k.get(b) !== null ? -c : c;
      }
      return 0;
    });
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
  if (totalRows) result.totals = totalRows[0]?.values ?? [];
  return result;
}
