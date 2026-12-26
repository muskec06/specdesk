// SPDX-License-Identifier: AGPL-3.0-or-later
/** Report views (D-108): the server groups and sums; this turns keys and values into text. */
import { measureText } from './measure-label.js';
import {
  currentOnly,
  parseMeasure,
  parseSides,
  type DateUnit,
  type Field,
  type ObjectDef,
  type ReportViewDef,
  type SpecModel,
  dayStart,
  farField,
} from '@specdesk/spec/browser';
import { label, t, type Lang } from '../i18n.js';
import { formatValue, measured, percentText } from './format.js';
import { addPeriods, COUNT_FIELD, type ChartModel } from './dashboard.js';
import { periodLabel } from './format.js';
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
  rows: ReportRowModel[];
  /** With two or more groups: rows under each first-level group, with its subtotal. */
  sections?: ReportSection[];
  totals?: string[];
  /** The same as numbers. */
  totalValues?: (number | null)[];
  /** The chart of the first measure over the first-level groups (`chart:` set). */
  chartModel?: ChartModel;
  /** What its amounts are in, when they were converted (D-248). */
  note?: string;
  /** Label of the total row. */
  totalLabel: string;
  truncated: boolean;
  chart?: ReportViewDef['chart'];
}

export interface ReportRowModel {
  keys: (string | null)[];
  cells: string[];
  values: (number | null)[];
  /** The list of the records behind the row; none for a group over links, which no list filters. */
  href?: string;
}

export interface ReportSection {
  key: string | null;
  label: string;
  /** One text per measure; blank for averages and shares (they do not add up). */
  subtotal: string[];
  href?: string;
  /** Indexes into `rows`. */
  rows: number[];
}

/** List query of one group key: equality, a date range, or "no value". */
export function groupFilter(
  field: { name: string; type: string },
  by: DateUnit | undefined,
  key: string | null,
  zone?: string,
): string {
  if (key === null) return `${field.name}[null]=true`;
  if (!by) return `${field.name}=${encodeURIComponent(key)}`;
  const start = new Date(`${key}T00:00:00Z`);
  const end = addPeriods(start, by, 1);
  const iso = (d: Date) => {
    const day = d.toISOString().slice(0, 10);
    return field.type === 'datetime' ? dayStart(day, zone).toISOString() : day;
  };
  return `${field.name}[gte]=${iso(start)}&${field.name}[lt]=${iso(end)}`;
}

/** The shown report as CSV for people: labels, formatted cells, the total row (UTF-8 BOM). */
export function reportCsv(vm: ReportViewModel): string {
  const cell = (raw: string) => {
    // Text starting with = + @ would run as a formula in a spreadsheet (as in the export, D-105).
    const s = /^[=+@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const line = (cells: string[]) => cells.map(cell).join(',');
  const lines = [line(vm.columns.map((c) => c.label)), ...vm.rows.map((r) => line(r.cells))];
  if (vm.totals)
    lines.push(
      line([
        ...Array.from({ length: vm.groups }, (_, i) => (i === 0 ? vm.totalLabel : '')),
        ...vm.totals,
      ]),
    );
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

/** Averages and shares of parts say nothing about the whole. */
const adds = (fn: string) => fn !== 'avg' && fn !== 'share';

/** Marks a `share` column: percent with one decimal (D-200). */
const SHARE_FIELD: Field = { ...COUNT_FIELD, name: 'share', type: 'decimal', scale: 1 };

function combine(fn: string, xs: (number | null)[]): number | null {
  const n = xs.filter((x): x is number => x !== null);
  if (!adds(fn) || !n.length) return null;
  if (fn === 'min') return Math.min(...n);
  if (fn === 'max') return Math.max(...n);
  return n.reduce((a, b) => a + b, 0);
}

/** A report field: the parent's, or `<table>.<field>` of a child table (faz-10/01). */
function reportField(model: SpecModel, def: ObjectDef, name: string, lang: Lang): Field {
  const sides = parseSides(name);
  if (sides) {
    // `to_warehouse|-from_warehouse` (faz-10/02): named after the linked object, or the sides.
    const first = reportField(model, def, sides[0]!.field, lang);
    const target = first.to ? model.objects.find((x) => x.name === first.to) : undefined;
    const text = target
      ? target.label
      : {
          [lang]: sides
            .map((x) => label(reportField(model, def, x.field, lang).label, lang))
            .join(' / '),
        };
    return { ...first, name, label: text };
  }
  const far = farField(model.objects, def, name)?.field;
  if (far) return far;
  const [table, sub] = name.split('.');
  if (sub === undefined) return fieldOf(def, name, lang);
  const f = def.fields.find((x) => x.name === table)?.fields?.find((x) => x.name === sub);
  return f ? { ...f, name } : fieldOf(def, name, lang);
}

/** Drops child-row filters (`lines.item=…`): a list filters its own fields only. */
const parentOnly = (q: string) =>
  q
    .split('&')
    .filter((p) => p && !/^[a-z0-9_]+\./.test(p) && !/^-?[a-z0-9_]+\|/.test(p))
    .join('&');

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
  const groups = v.group_by.map((g) => ({
    ...g,
    field: reportField(model, def, g.field, o.lang),
  }));
  const measures = v.measures.map((m) => {
    const x = parseMeasure(m.measure) ?? { fn: 'count' };
    const share = x.fn === 'share';
    const field = x.field
      ? reportField(model, def, x.field, o.lang)
      : share
        ? SHARE_FIELD
        : COUNT_FIELD;
    const cond = [x.where, x.of && `of ${x.of}`, x.minus && `minus ${x.minus}`]
      .filter(Boolean)
      .join(' ');
    const base = x.field
      ? measureText(x.fn, label(field.label, o.lang), o.lang)
      : t(share ? 'report.share' : 'dash.count', o.lang);
    return {
      ...measured(field, fmtOf(model, o, new Map())),
      label: m.label ? label(m.label, o.lang) : cond ? `${base} (${cond})` : base,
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
    v === null
      ? '—'
      : measures[i]!.field === SHARE_FIELD
        ? percentText(v, o.lang)
        : formatValue(measures[i]!.field, v, fmt) || '0';
  const numberText = (i: number, x: number | null): string => {
    if (x === null) return '';
    const f = measures[i]!.field;
    return valueText(i, f === COUNT_FIELD ? x : x.toFixed(f.scale ?? 2));
  };
  const fns = v.measures.map((m) => parseMeasure(m.measure)?.fn ?? 'count');
  const base = currentOnly(def, data.filter);
  const far = v.group_by.map((g) => !!farField(model.objects, def, g.field));
  const hrefOf = (keys: (string | null)[]): { href?: string } => {
    if (keys.some((_, i) => far[i])) return {};
    return {
      href: `/${object}?${parentOnly(
        [
          base,
          ...keys.map((k, i) =>
            groupFilter(groups[i]!.field, groups[i]!.by, k, model.app.timezone),
          ),
        ]
          .filter(Boolean)
          .join('&'),
      )}`,
    };
  };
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
        ...(g.by ? { period: true as const } : {}),
      })),
      ...measures.map((m, i): Column => ({
        field: v.measures[i]!.measure,
        label: m.label,
        type: m.field.type,
        align: 'right',
        ...(m.field === COUNT_FIELD
          ? { scale: 0 }
          : m.field.type === 'int'
            ? {}
            : { scale: m.field.scale ?? 2 }),
        ...(m.field === SHARE_FIELD ? { share: true as const } : {}),
      })),
    ],
    groups: groups.length,
    rows: data.rows.map((r) => ({
      keys: r.keys,
      cells: [...r.keys.map((k, i) => keyText(i, k)), ...r.values.map((x, i) => valueText(i, x))],
      values: r.values.map((x) => (x === null ? null : Number(x))),
      ...hrefOf(r.keys),
    })),
    truncated: data.truncated,
    totalLabel: t('report.total', o.lang),
  };
  const note = measures.find((m) => m.note)?.note;
  if (note) vm.note = note;
  if (data.totals) {
    vm.totals = data.totals.map((x, i) => valueText(i, x));
    vm.totalValues = data.totals.map((x) => (x === null ? null : Number(x)));
  }
  if (groups.length > 1) {
    const by = new Map<string | null, number[]>();
    vm.rows.forEach((r, i) => by.set(r.keys[0]!, [...(by.get(r.keys[0]!) ?? []), i]));
    vm.sections = [...by].map(([key, idx]) => ({
      key,
      label: keyText(0, key),
      subtotal: fns.map((fn, m) =>
        numberText(
          m,
          combine(
            fn,
            idx.map((i) => vm.rows[i]!.values[m]!),
          ),
        ),
      ),
      ...hrefOf([key]),
      rows: idx,
    }));
  }
  if (v.chart) {
    vm.chart = v.chart;
    // The chart shows the measure the report is sorted by, else the first one. Averages do not
    // add up: over first-level groups it takes the first measure that does.
    const sorted = v.measures.findIndex(
      (x) => x.measure === v.sort?.split(',')[0]!.replace(/^-/, ''),
    );
    const lead = Math.max(sorted, 0);
    if (sorted >= 0 && vm.sections && adds(fns[sorted]!)) {
      // Groups follow the sort by their subtotal, as the bars do.
      const total = (rows: number[]) =>
        combine(
          fns[sorted]!,
          rows.map((i) => vm.rows[i]!.values[sorted]!),
        ) ?? 0;
      const dir = v.sort!.startsWith('-') ? -1 : 1;
      vm.sections.sort((a, b) => dir * (total(a.rows) - total(b.rows)));
    }
    const m = !vm.sections || adds(fns[lead]!) ? lead : fns.findIndex(adds);
    const secs = m >= 0 ? vm.sections : undefined;
    const mi = Math.max(m, 0);
    const points = secs
      ? secs.map((sec) => ({
          key: sec.key,
          label: sec.label,
          value: combine(
            fns[mi]!,
            sec.rows.map((i) => vm.rows[i]!.values[mi]!),
          ),
        }))
      : vm.rows.map((r) => ({
          key: r.keys[0] ?? null,
          label: r.cells.slice(0, groups.length).join(' · '),
          value: r.values[mi]!,
        }));
    vm.chartModel = {
      kind: 'chart',
      span: 4,
      spanMd: 2,
      label: vm.title,
      chart: v.chart,
      groupLabel: vm.columns[0]?.label ?? '',
      measureLabel: measures[mi]!.label,
      points: points.map((p) => ({
        key: p.key,
        label: p.label,
        value: p.value ?? 0,
        text: p.value === null ? '—' : numberText(mi, p.value),
      })),
    };
  }
  return vm;
}
