// SPDX-License-Identifier: AGPL-3.0-or-later
/** Report views (D-108): the server groups and sums; this turns keys and values into text. */
import type { ReportViewDef, SpecModel } from '@specdesk/spec/browser';
import { label, t } from '../i18n.js';
import { formatValue } from './format.js';
import { COUNT_FIELD, measureOf, periodLabel } from './dashboard.js';
import type { DataSource } from './source.js';
import {
  fieldOf,
  findView,
  fmtOf,
  loadTitles,
  objectDef,
  type Column,
  type ViewOptions,
} from './views.js';

export interface ReportViewModel {
  kind: 'report';
  object: string;
  view: string;
  title: string;
  /** Filter applied (view filter with runtime filters on top). */
  filter: string;
  /** Group columns first, then one column per measure. */
  columns: Column[];
  groups: number;
  rows: { keys: (string | null)[]; cells: string[]; values: (number | null)[] }[];
  totals?: string[];
  /** Label of the total row. */
  totalLabel: string;
  truncated: boolean;
  chart?: ReportViewDef['chart'];
}

export async function loadReportView(
  source: DataSource,
  model: SpecModel,
  object: string,
  view: string,
  query: string,
  o: ViewOptions,
): Promise<ReportViewModel> {
  const def = objectDef(model, object);
  const v = findView(model, object, view);
  if (v?.type !== 'report') throw new Error(`${object}.${view} is not a report view`);
  if (!source.report) throw new Error('this source cannot run reports');
  const data = await source.report(object, view, query);
  const groups = v.group_by.map((g) => ({ ...g, field: fieldOf(def, g.field, o.lang) }));
  const measures = v.measures.map((m) => {
    const x = measureOf(m.measure);
    const field = x.field ? fieldOf(def, x.field, o.lang) : COUNT_FIELD;
    return {
      field,
      label: m.label
        ? label(m.label, o.lang)
        : x.field
          ? `${x.fn} ${label(field.label, o.lang)}`
          : t('dash.count', o.lang),
    };
  });
  const targets = new Map<string, Set<string>>();
  groups.forEach((g, i) => {
    if (g.field.type !== 'link' || !g.field.to || g.field.to === 'user') return;
    const ids = targets.get(g.field.to) ?? new Set<string>();
    for (const r of data.rows) if (r.keys[i]) ids.add(r.keys[i]!);
    targets.set(g.field.to, ids);
  });
  const fmt = fmtOf(model, o, await loadTitles(source, model, targets));
  const keyText = (i: number, key: string | null): string => {
    const g = groups[i]!;
    if (key === null) return t('dash.none', o.lang);
    if (g.by) return periodLabel(key, g.by, o.lang);
    return formatValue(g.field, g.field.type === 'bool' ? key === 'true' : key, fmt) || key;
  };
  const valueText = (i: number, v: number | string | null): string =>
    v === null ? '—' : formatValue(measures[i]!.field, v, fmt) || '0';
  const vm: ReportViewModel = {
    kind: 'report',
    object,
    view,
    title: label(v.label, o.lang),
    filter: data.filter,
    columns: [
      ...groups.map((g): Column => ({
        field: g.field.name,
        label: label(g.field.label, o.lang),
        type: g.field.type,
        align: 'left',
      })),
      ...measures.map((m, i): Column => ({
        field: v.measures[i]!.measure,
        label: m.label,
        type: m.field.type,
        align: 'right',
      })),
    ],
    groups: groups.length,
    rows: data.rows.map((r) => ({
      keys: r.keys,
      cells: [...r.keys.map((k, i) => keyText(i, k)), ...r.values.map((x, i) => valueText(i, x))],
      values: r.values.map((x) => (x === null ? null : Number(x))),
    })),
    truncated: data.truncated,
    totalLabel: t('report.total', o.lang),
  };
  if (data.totals) vm.totals = data.totals.map((x, i) => valueText(i, x));
  if (v.chart) vm.chart = v.chart;
  return vm;
}
