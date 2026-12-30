// SPDX-License-Identifier: AGPL-3.0-or-later
/** Report views (D-108): the server groups and sums; this turns keys and values into text. */
import { markPeers, marksFor, signed, type Mark } from './marks.js';
import { peersNote } from './peers.js';
import { measureText } from './measure-label.js';
import {
  addPeriods,
  changeOf,
  currentOnly,
  parseMeasure,
  parseSides,
  reportColumns,
  yearGroup,
  type DateUnit,
  type Field,
  type ObjectDef,
  type ReportMeasure,
  type ReportViewDef,
  type SpecModel,
  farField,
  linkFilterField,
  isDatePart,
} from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';
import { t } from '../i18n-more.js';
import { formatValue, measured, percentText } from './format.js';
import { crossColumns, partLabel } from './cross.js';
import { heatOf, sideLabel } from './heat.js';
import { dayRange, groupFilter } from './periods.js';
import { COUNT_FIELD, type ChartModel } from './dashboard.js';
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

/** The columns of a cross table (D-295); `columns` and `rows` hold it as one wide table. */
export interface ReportCrossModel {
  /** The group that goes across. */
  label: string;
  /** Each stands over one column per measure; the last one is the total, if there is one. */
  heads: { label: string; href?: string; total?: true; rest?: true }[];
  /** Labels of the measures. */
  measures: string[];
}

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
  cross?: ReportCrossModel;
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
  /** Only on paper: the words below the table, its `{company.name}` still in it, and who signs. */
  footer?: Record<string, string>;
  sign?: string[];
}

export interface ReportRowModel {
  keys: (string | null)[];
  cells: string[];
  values: (number | null)[];
  /** The list of the records behind the row; none for a group over two links, which no list filters. */
  href?: string;
  /** What its numbers mean (D-298), by their place in `values`. */
  marks?: (Mark | undefined)[];
  /** Of a cross table: the records behind each head of its columns. */
  hrefs?: (string | undefined)[];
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

/** The cells of a row for a text: a sign before a number with a meaning. */
export const signedCells = (vm: ReportViewModel, r: ReportRowModel): string[] =>
  r.cells.map((c, i) => signed(c, r.marks?.[i - vm.groups]));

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

/** Marks the change from a year before: whole percent (D-297). */
const CHANGE_FIELD: Field = { ...COUNT_FIELD, name: 'change', type: 'int' };

function combine(fn: string, xs: (number | null)[]): number | null {
  const n = xs.filter((x): x is number => x !== null);
  if (!adds(fn) || !n.length) return null;
  if (fn === 'min') return Math.min(...n);
  if (fn === 'max') return Math.max(...n);
  return n.reduce((a, b) => a + b, 0);
}

/** A report field: the parent's, or `<table>.<field>` of a child table (faz-10/01). */
export function reportField(model: SpecModel, def: ObjectDef, name: string, lang: Lang): Field {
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

/** What a measure is called, and the field its values are written as. */
export function measureName(
  model: SpecModel,
  def: ObjectDef,
  m: ReportMeasure,
  lang: Lang,
): { field: Field; name: string } {
  const x = parseMeasure(m.measure) ?? { fn: 'count' };
  const share = x.fn === 'share';
  const field = x.field
    ? reportField(model, def, x.field, lang)
    : share
      ? SHARE_FIELD
      : COUNT_FIELD;
  const cond = [x.where, x.of && `of ${x.of}`, x.minus && `minus ${x.minus}`]
    .filter(Boolean)
    .join(' ');
  const base = x.field
    ? measureText(x.fn, label(field.label, lang), lang)
    : t(share ? 'report.share' : 'dash.count', lang);
  const plain = cond ? `${base} (${cond})` : base;
  const name = m.label
    ? label(m.label, lang)
    : m.running
      ? t('dash.runningOf', lang, { what: plain })
      : plain;
  return { field, name };
}

/** Drops child-row filters (`lines.item=…`): a list filters its own fields only. */
const parentOnly = (def: ObjectDef, q: string) =>
  q
    .split('&')
    .filter((p) => {
      const table = /^([a-z0-9_]+)\./.exec(p)?.[1];
      const child = table && def.fields.some((f) => f.name === table && f.type === 'table');
      return p && !child && !/^-?[a-z0-9_]+\|/.test(p);
    })
    .join('&');

export { SHARE_FIELD };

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
  // One per value; `running` and `before` (D-297) make a measure more than what it counts.
  const shown = reportColumns(v.measures);
  const along = yearGroup(v.group_by);
  const measures = shown.map((m) => {
    const { field, name } = measureName(model, def, m, o.lang);
    if (m.part === 'change')
      return { field: CHANGE_FIELD, label: t('report.changeOf', o.lang, { what: name }) };
    return {
      ...measured(field, fmtOf(model, o, new Map())),
      label: m.part ? t('report.beforeOf', o.lang, { what: name }) : name,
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
    if (isDatePart(g.by)) return partLabel(key, g.by, o.lang);
    if (g.by) return periodLabel(key, g.by, o.lang);
    return formatValue(g.field, g.field.type === 'bool' ? key === 'true' : key, fmt) || key;
  };
  const valueText = (i: number, v: number | string | null): string =>
    v === null
      ? '—'
      : measures[i]!.field === SHARE_FIELD
        ? percentText(v, o.lang)
        : measures[i]!.field === CHANGE_FIELD
          ? `${Number(v) > 0 ? '+' : ''}${v}%`
          : formatValue(measures[i]!.field, v, fmt) || '0';
  const numberText = (i: number, x: number | null): string => {
    if (x === null) return '';
    const f = measures[i]!.field;
    return valueText(i, f === COUNT_FIELD || f === CHANGE_FIELD ? x : x.toFixed(f.scale ?? 2));
  };
  const fns = shown.map((m) => parseMeasure(m.measure)?.fn ?? 'count');
  /** Measures as values together, over groups with the date among them or not. */
  const together = (rows: (readonly (number | null)[] | undefined)[], overDate: boolean) => {
    const xs = shown.map((m, i) =>
      m.running && overDate
        ? null
        : combine(
            fns[i]!,
            rows.map((r) => r?.[i] ?? null),
          ),
    );
    return xs.map((x, i) =>
      shown[i]!.part === 'change' ? (changeOf(xs[i - 2]!, xs[i - 1]!) ?? null) : x,
    );
  };
  /** Whether a measure adds up over the first-level groups. */
  const sums = (i: number) => adds(fns[i]!) && !(shown[i]!.running && along > 0);
  const span = data.span;
  /** The days of the report; its date stands in no other part of a list's filter then. */
  const days = (key: string | null | undefined, by: string | undefined) => {
    if (!span) return '';
    const start = new Date(`${key ?? span.from}T00:00:00Z`);
    const from = new Date(`${span.from}T00:00:00Z`);
    const until = new Date(`${span.until}T00:00:00Z`);
    const end = key && by ? addPeriods(start, by as DateUnit, 1) : until;
    return dayRange(
      def,
      span.field,
      start < from ? from : start,
      end > until ? until : end,
      model.app.timezone,
    );
  };
  const base = currentOnly(def, data.filter)
    .split('&')
    .filter((x) => !span || /^[a-z0-9_.]+/.exec(x)?.[0] !== span.field)
    .join('&');
  /** Groups that no filter of a list can name: over two links. */
  const far = v.group_by.map(
    (g) => !!farField(model.objects, def, g.field) && !linkFilterField(model.objects, def, g.field),
  );
  /** One key per group; undefined: any. */
  const hrefOf = (keys: (string | null | undefined)[]): { href?: string } => {
    if (keys.some((k, i) => k !== undefined && far[i])) return {};
    return {
      href: `/${object}?${parentOnly(
        def,
        [
          base,
          ...(span ? [days(keys[along], groups[along]!.by)] : []),
          ...keys.map((k, i) =>
            k === undefined || (span && i === along)
              ? ''
              : groupFilter(groups[i]!.field, groups[i]!.by, k, model.app.timezone),
          ),
        ]
          .filter(Boolean)
          .join('&'),
      )}`,
    };
  };
  const num = (x: number | string | null) => (x === null ? null : Number(x));
  const vm: ReportViewModel = {
    kind: 'report',
    object,
    view,
    title: label(v.label, o.lang),
    filter: data.filter,
    columns: [
      ...groups.map((g): Column => ({
        field: g.field.name,
        label: sideLabel(label(g.field.label, o.lang), g.by, o.lang),
        type: isDatePart(g.by) ? 'text' : g.field.type,
        align: 'left',
        ...(g.by && !isDatePart(g.by) ? { period: true as const } : {}),
      })),
      ...measures.map((m, i): Column => ({
        field: `${shown[i]!.measure}${shown[i]!.running ? '@running' : ''}${shown[i]!.part ? `@${shown[i]!.part}` : ''}`,
        label: m.label,
        type: m.field.type,
        align: 'right',
        ...(m.field === COUNT_FIELD
          ? { scale: 0 }
          : m.field === CHANGE_FIELD
            ? { scale: 0 }
            : m.field.type === 'int'
              ? {}
              : { scale: m.field.scale ?? 2 }),
        ...(m.field === SHARE_FIELD || m.field === CHANGE_FIELD ? { share: true as const } : {}),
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
  const lastDay = (end: string) =>
    addPeriods(new Date(`${end}T00:00:00Z`), 'day', -1)
      .toISOString()
      .slice(0, 10);
  const dayText = (x: string) => formatValue({ ...COUNT_FIELD, type: 'date' }, x, fmt);
  const note = [
    span &&
      t(shown.some((m) => m.part) ? 'report.spanBefore' : 'report.span', o.lang, {
        from: dayText(span.from),
        to: dayText(lastDay(span.until)),
      }),
    measures.find((m) => m.note)?.note,
  ]
    .filter(Boolean)
    .join(' · ');
  if (note) vm.note = note;
  if (data.totals) {
    vm.totals = data.totals.map((x, i) => valueText(i, x));
    vm.totalValues = data.totals.map((x) => (x === null ? null : Number(x)));
  }
  if (groups.length > 1 && !data.cross) {
    const by = new Map<string | null, number[]>();
    vm.rows.forEach((r, i) => by.set(r.keys[0]!, [...(by.get(r.keys[0]!) ?? []), i]));
    vm.sections = [...by].map(([key, idx]) => ({
      key,
      label: keyText(0, key),
      subtotal: together(
        idx.map((i) => vm.rows[i]!.values),
        along > 0,
      ).map((x, m) => numberText(m, x)),
      ...hrefOf([key]),
      rows: idx,
    }));
  }
  /** The choices of a group in the order of the spec. */
  const optionsOf = (i: number) =>
    groups[i]!.field.type === 'select'
      ? (v.group_by[i]!.options ??
        groups[i]!.field.options?.map((x) => (typeof x === 'string' ? x : x.value)))
      : undefined;
  /** Puts one group across: the columns, rows and totals of `vm` become those of a wide table. */
  const crossTable = (cross: NonNullable<typeof data.cross>): void => {
    const g = groups[cross.column]!;
    const c = cross.column;
    const date = g.field.type === 'date' || g.field.type === 'datetime';
    const lead = Math.max(fns.findIndex(adds), 0);
    const { keys, rest } = crossColumns(
      cross.columns.map((x) => ({ key: x.keys[0]!, size: Math.abs(Number(x.values[lead] ?? 0)) })),
      {
        by: g.by,
        date,
        desc: !!v.sort?.split(',').includes(`-${g.field.name}`),
        options: optionsOf(c),
        text: (k) => keyText(c, k),
        lang: o.lang,
      },
    );
    type Cells = (number | string | null)[] | undefined;
    const id = (row: (string | null)[], key: string | null) => JSON.stringify([...row, key]);
    const cells = new Map(
      data.rows.map((r) => [id(r.keys.toSpliced(c, 1), r.keys[c]!), r.values] as const),
    );
    const ofColumn = new Map<string | null, Cells>(
      cross.columns.map((x) => [x.keys[0]!, x.values] as const),
    );
    /** Values and texts of one row: its columns, the others together, its total. */
    const wide = (at: (key: string | null) => Cells, total: Cells) => {
      const parts = keys.map((k) => {
        const x = at(k);
        return measures.map((_, m) => ({
          value: x ? num(x[m]!) : null,
          text: x ? valueText(m, x[m]!) : '',
        }));
      });
      if (rest.length)
        parts.push(
          together(
            rest.map((k) => at(k)?.map(num)),
            c === along,
          ).map((value, m) => ({ value, text: numberText(m, value) })),
        );
      if (total) parts.push(total.map((x, m) => ({ value: num(x), text: valueText(m, x) })));
      const flat = parts.flat();
      return { values: flat.map((x) => x.value), texts: flat.map((x) => x.text) };
    };
    /** One key per group from those of a row and one of a column. */
    const place = (row: (string | null | undefined)[], key: string | null | undefined) =>
      row.toSpliced(c, 0, key);
    const heads: ReportCrossModel['heads'] = keys.map((k) => ({
      label: keyText(c, k),
      ...hrefOf(place(cross.rows[0]?.keys.map(() => undefined) ?? [], k)),
    }));
    if (rest.length)
      heads.push({
        label: t(date ? 'report.earlier' : 'report.others', o.lang, {
          n: rest.length,
        }),
        rest: true,
      });
    if (v.totals) heads.push({ label: vm.totalLabel, total: true });
    const across = vm.columns[c]!.label;
    const many = measures.length > 1;
    const ofMeasure = vm.columns.slice(groups.length);
    vm.cross = { label: across, heads, measures: measures.map((m) => m.label) };
    vm.groups = groups.length - 1;
    vm.columns = [
      ...vm.columns.slice(0, groups.length).toSpliced(c, 1),
      ...heads.flatMap((h, i) =>
        ofMeasure.map((m) => ({
          ...m,
          field: `${m.field}@${i}`,
          label: many ? `${h.label} · ${m.label}` : h.label,
        })),
      ),
    ];
    vm.rows = cross.rows.map((r) => {
      const w = wide((k) => cells.get(id(r.keys, k)), v.totals ? r.values : undefined);
      return {
        keys: r.keys,
        cells: [...r.keys.map((k, i) => keyText(i < c ? i : i + 1, k)), ...w.texts],
        values: w.values,
        ...hrefOf(place(r.keys, undefined)),
        hrefs: keys.map((k) =>
          cells.has(id(r.keys, k)) ? hrefOf(place(r.keys, k)).href : undefined,
        ),
      };
    });
    if (data.totals) {
      const w = wide((k) => ofColumn.get(k), data.totals);
      vm.totals = w.texts;
      vm.totalValues = w.values;
    }
    // One measure has no place in the head of the table.
    if (!many)
      vm.note = [t('report.cells', o.lang, { what: measures[0]!.label }), vm.note]
        .filter(Boolean)
        .join(' · ');
  };
  if (data.cross) crossTable(data.cross);
  // Limits are for one group: not for totals, nor for what is left over put together.
  const kept = vm.cross ? vm.cross.heads.filter((h) => !h.total && !h.rest).length : 1;
  const places = shown.flatMap((m, i) =>
    m.marks && !m.part
      ? [{ marks: m.marks, m: i, at: Array.from({ length: kept }, (_, h) => h * shown.length + i) }]
      : [],
  );
  for (const p of places) {
    if (p.marks.bar) for (const j of p.at) vm.columns[vm.groups + j]!.bar = p.m;
    const cells = vm.rows.flatMap((r) => p.at.map((j) => ({ r, j })));
    const marks = marksFor(
      p.marks,
      cells.map(({ r, j }) => r.values[j] ?? null),
    );
    // Of a report that was cut short the others are not known.
    if ((p.marks.below_peers || p.marks.above_peers) && !vm.truncated) {
      const inGroups = !vm.cross && vm.groups > 1;
      const medians = markPeers(
        p.marks,
        cells.map(({ r, j }) => ({
          value: r.values[j] ?? null,
          pool: inGroups ? JSON.stringify(r.keys[0]) : String(j),
        })),
        marks,
        (x) => numberText(p.m, x),
      );
      if (vm.rows.length) {
        const [only] = medians.values();
        const of = inGroups ? 'ofGroup' : vm.cross ? 'ofColumn' : 'ofAll';
        const median = only === undefined ? undefined : numberText(p.m, only);
        vm.note = [vm.note, peersNote(p.marks, measures[p.m]!.label, of, median, o.lang)]
          .filter(Boolean)
          .join(' · ');
      }
    }
    marks.forEach((mark, k) => {
      if (!mark) return;
      const { r, j } = cells[k]!;
      r.marks ??= r.values.map(() => undefined);
      r.marks[j] = mark;
    });
  }
  if (v.chart === 'funnel' || v.chart === 'scatter') {
    // Of the same records as the table, by their own question (D-348).
    vm.chart = v.chart;
    const own = await import('./own-charts.js');
    const all = hrefOf(groups.map(() => undefined)).href!;
    const filter = all.slice(all.indexOf('?') + 1);
    vm.chartModel = await own[v.chart](
      source,
      model,
      {
        kind: 'chart',
        span: 4,
        spanMd: 2,
        object,
        label: v.label,
        chart: v.chart,
        group: def.workflow?.field ?? '',
        measure: 'count',
        ...(filter ? { filter } : {}),
        ...(v.steps ? { steps: v.steps } : {}),
        ...(v.x && v.y ? { x: v.x, y: v.y } : {}),
      },
      o,
    );
  } else if (v.chart) {
    vm.chart = v.chart;
    // The chart shows the measure the report is sorted by, else the first one. Averages do not
    // add up: over first-level groups it takes the first measure that does.
    const sorted = shown.findIndex((x) => x.measure === v.sort?.split(',')[0]!.replace(/^-/, ''));
    const lead = Math.max(sorted, 0);
    if (sorted >= 0 && vm.sections && sums(sorted)) {
      // Groups follow the sort by their subtotal, as the bars do.
      const total = (rows: number[]) =>
        combine(
          fns[sorted]!,
          rows.map((i) => vm.rows[i]!.values[sorted]!),
        ) ?? 0;
      const dir = v.sort!.startsWith('-') ? -1 : 1;
      vm.sections.sort((a, b) => dir * (total(a.rows) - total(b.rows)));
    }
    const m = !vm.sections || sums(lead) ? lead : fns.findIndex((_, i) => sums(i));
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
      : (data.cross?.rows.map((r) => ({ ...r, values: r.values.map(num) })) ?? vm.rows).map(
          (r, i) => ({
            key: r.keys[0] ?? null,
            label: vm.rows[i]!.cells.slice(0, vm.groups).join(' · '),
            value: r.values[mi]!,
          }),
        );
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
    if (v.chart === 'heat') {
      // Its cells are those of the table, so every measure has a place in it.
      const c = data.cross?.column ?? 1;
      const side = (i: number) => ({
        label: sideLabel(label(groups[i]!.field.label, o.lang), groups[i]!.by, o.lang),
        by: groups[i]!.by,
        date: ['date', 'datetime'].includes(groups[i]!.field.type),
        options: optionsOf(i),
        text: (k: string | null) => keyText(i, k),
        desc: !!v.sort?.split(',').includes(`-${groups[i]!.field.name}`),
      });
      vm.chartModel = {
        ...vm.chartModel,
        groupLabel: side(1 - c).label,
        measureLabel: measures[lead]!.label,
        ...heatOf(
          data.rows.map((r) => ({
            row: r.keys[1 - c]!,
            column: r.keys[c]!,
            value: num(r.values[lead]!),
          })),
          side(1 - c),
          side(c),
          {
            lang: o.lang,
            adds: ['count', 'sum'].includes(fns[lead]!),
            text: (x) => numberText(lead, x),
            href: (row, column) => hrefOf(c === 1 ? [row, column] : [column, row]).href,
          },
        ),
      };
    }
    // Months alone on a line stand beside those of the year before.
    if (span && v.chart === 'line' && groups.length === 1 && shown[mi + 1]?.part === 'before') {
      const y = Number(span.from.slice(0, 4));
      const oneYear = lastDay(span.until).startsWith(String(y));
      vm.chartModel.lines = oneYear
        ? [String(y), String(y - 1)]
        : [t('dash.shown', o.lang), t('dash.yearBefore', o.lang)];
      vm.chartModel.points = vm.chartModel.points.map((p, i) => {
        const [, old, change] = vm.rows[i]!.values.slice(mi, mi + 3);
        return {
          ...p,
          ...(oneYear ? { axis: p.label.replace(String(y), '').trim() } : {}),
          before: {
            value: old ?? 0,
            text: valueText(mi + 1, vm.rows[i]!.values[mi + 1]!),
            ...(change === null || change === undefined ? {} : { change }),
          },
        };
      });
    }
  }
  if (v.footer) vm.footer = v.footer;
  if (v.sign) vm.sign = v.sign.map((x) => label(x, o.lang));
  return vm;
}
