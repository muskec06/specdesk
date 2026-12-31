// SPDX-License-Identifier: AGPL-3.0-or-later
import { measureText } from './measure-label.js';
import {
  allBlocks,
  can,
  type ObjectDef,
  type Block,
  type DateUnit,
  type Field,
  type ImageFit,
  type ImageHeight,
  isDatePart,
  isFileRef,
  currentOnly,
  type FileRef,
  type I18nText,
  type PageDef,
  type MarkTone,
  type SpecModel,
  localDate,
  wallClock,
  addPeriods,
  changeOf,
  periodStart,
  stretchOf,
  yearBefore,
  yearStart,
} from '@specdesk/spec/browser';
import { label, type Lang, type MessageKey } from '../i18n.js';
import { t } from '../i18n-more.js';
import type { AskSignals, SignalModel } from './signal-values.js';
import type { KeptValue } from './signals.js';
import {
  componentModule,
  NO_DATA,
  contextOf,
  type ComponentContext,
  type ComponentData,
} from './components.js';
import { activityModels, type ActivityModel } from './activity.js';
import { lineTexts } from './lines.js';
import { stepName, withOld } from './old-names.js';
import { loadAttention, type AttentionList } from './attention.js';
import { loadStrip, type StripModel } from './status.js';
import { tonesOf, type StateTone } from './workflow.js';
import { formatValue, measured, periodLabel, recordTitle } from './format.js';
import {
  followFilters,
  followedBlock,
  pageFilters,
  withValues,
  type PageFilterModel,
  type Period,
} from './page-filters.js';
import {
  pickBase,
  insideOf,
  openOf,
  openedPage,
  around,
  pickValue,
  type ChartBlock,
  pickOf,
  pickText,
  pickable,
  hasParts,
  showsPick,
  type ChartPart,
  type PickModel,
} from './picks.js';
import { dayRange, periodRange } from './periods.js';
import {
  SourceError,
  type AggregateRow,
  type AppSource,
  type AuditEntry,
  type DataSource,
  type DocLike,
  type OldNames,
} from './source.js';
import {
  cell as valueCell,
  defaultColumns,
  fieldAt,
  groupText,
  fieldOf,
  fmtOf,
  linkTargets,
  loadTitles,
  objectDef,
  type ViewOptions,
} from './views.js';
import { formView, type FormViewModel, inZone } from './form-view.js';
import { loadListView, type ListViewModel } from './list-view.js';

export { addPeriods, periodStart };
export type { PageFilterModel };

export type News = 'better' | 'worse';
const newsOf = (better: 'up' | 'down' | undefined, by: number): { news?: News } =>
  better && by ? { news: by > 0 === (better === 'up') ? 'better' : 'worse' } : {};
/** Periods of a number's small trend. */
const TREND = 8;

export interface KpiModel {
  kind: 'kpi';
  span: number;
  spanMd: number;
  card?: false;
  /** What its amounts are in, when they were converted (D-248). */
  note?: string;
  label: string;
  /** Formatted like the measured field. */
  value: string;
  /** With a period: the previous period's value and the change in percent. */
  previous?: string;
  change?: number;
  /** With `running` or `before`: what is counted and compared, in words. */
  about?: string;
  /** Whether the change is good news, when the app says which way is (D-226). */
  news?: News;
  period?: string;
  /** The period chosen for the page, when that is what it shows. */
  chosen?: string;
  /** The last periods, oldest first, the current one last; null without a value. */
  trend?: (number | null)[];
  /** The records behind the number. */
  href: string;
}

/** The server gives no more groups than this (AGGREGATE_GROUPS). */
const MOST_GROUPS = 200;

export interface ChartPoint {
  key: string | null;
  /** All groups after the first ones together (`limit`); it cannot be chosen. */
  rest?: true;
  label: string;
  value: number;
  text: string;
  /** Short label for the axis, when it differs. */
  axis?: string;
  /** The same period a year before (`before: year`). */
  before?: { value: number; text: string; change?: number };
  /** Funnel: how many of the step before got here, and the same in words. */
  share?: { percent: number; text: string };
  /** Funnel: those that got to no later step: still open, or in a final state (D-347). */
  stayed?: Record<'open' | 'ended', { value: number; text: string; href: string }>;
  /** Scatter chart: the number across, and the record. */
  x?: { value: number; text: string };
  href?: string;
  /** It has not begun yet: no value, but its place on the line. */
  later?: true;
  /** Meaning of a select value (D-203): a donut colors its parts by it. */
  tone?: StateTone;
  /** With `stack` (D-307): what it is made of, in the order of `ChartModel.stack.parts`. */
  parts?: ({ value: number; text: string; href?: string } | undefined)[];
  /** Past a limit (D-322): its color; the sign is in `text`. */
  mark?: MarkTone;
  /** Too old to be trusted, or never there: pale. */
  old?: true;
  /** The same in words. */
  detail?: string;
}

/** One side of a scatter chart. */
export interface Axis {
  label: string;
  from: number;
  to: number;
  ticks: { value: number; text: string }[];
}

/** One part of a stack, the same in every bar. */
export interface StackPart {
  id: string;
  label: string;
  /** Short label of a column, when it differs. */
  axis?: string;
  /** Place of its color. */
  color?: number;
  tone?: StateTone;
  /** How many choices before it have the same tone: its shade stays when fewer parts are shown. */
  nth?: number;
  /** Records without a value, or all small parts together: gray. */
  plain?: 'none' | 'rest';
}

export interface ChartModel {
  kind: 'chart';
  span: number;
  spanMd: number;
  card?: false;
  /** What its amounts are in, when they were converted (D-248). */
  note?: string;
  label: string;
  chart: 'bar' | 'hbar' | 'line' | 'donut' | 'heat' | 'funnel' | 'scatter';
  /** Scatter chart (D-321): `points` are records, their `value` stands on the y axis. */
  scatter?: { x: Axis; y: Axis; more?: string };
  /** Heat map (D-320): `points` are its rows, `stack.parts` its columns; the lowest and highest shade. */
  heat?: { from: number; to: number; low: string; high: string; left?: string };
  groupLabel: string;
  measureLabel: string;
  points: ChartPoint[];
  /** With `stack`: the field and its parts, the lowest first. */
  stack?: { label: string; parts: StackPart[]; beside?: true };
  /** With `before: year`: what its line and the one of the year before are called. */
  lines?: [string, string];
  /** Up to which day it counts, when the last period is not over. */
  soFar?: string;
  /** Donut of a count or a sum: all parts together. */
  total?: string;
  /** The records of all parts. */
  href?: string;
  /** A click on a part narrows the page: how the address calls these parts (`pickValue`). */
  picks?: string;
  /** The key of the chosen part; undefined when none is. */
  picked?: string | null;
  /** What a chosen part shows when it is opened. */
  inside?: DateUnit;
  /** It shows what is in this period; `back`: how the address calls the one around it, or ''. */
  opened?: { text: string; unit: DateUnit; back: string; part: string };
}

export interface ListBlockModel {
  kind: 'list';
  span: number;
  spanMd: number;
  card?: false;
  label: string;
  list: ListViewModel;
  href: string;
}

/** Records by day, newest first (faz-12/03a). */
export interface TimelineModel extends Cell {
  kind: 'timeline';
  label: string;
  days: { day: string; items: { title: string; href: string; details: string[] }[] }[];
  href: string;
}

/** Recent activity of an object's records (faz-15/03b). */
export interface ActivityBlockModel extends Cell {
  kind: 'activity';
  label: string;
  items: (ActivityModel & { title: string })[];
  href: string;
}

/** A measure against a goal (faz-12/03a). */
export interface ProgressModel extends Cell {
  kind: 'progress';
  label: string;
  value: string;
  goal: string;
  /** Rounded percent of the goal; may pass 100. */
  percent: number;
  tone: 'success' | 'accent' | 'warning';
  href: string;
}

/** This period against the previous one, per group or as one row (faz-12/03a). */
/** How many records are in each status (faz-32/01). */
export interface StatusModel extends Cell {
  kind: 'status';
  label: string;
  href: string;
  strip: StripModel;
}

/** What needs somebody (faz-32/03). */
export interface AttentionModel extends Cell, AttentionList {
  kind: 'attention';
  label: string;
}

export interface CompareModel extends Cell {
  kind: 'compare';
  label: string;
  period: string;
  /** The period chosen for the page, when that is what it shows. */
  chosen?: string;
  measureLabel: string;
  groupLabel?: string;
  rows: {
    label: string;
    current: string;
    previous: string;
    change?: number;
    direction: 'up' | 'down' | 'flat';
    news?: News;
  }[];
}

/** One picture of an image or gallery block (faz-12/03b). */
export interface Picture {
  /** Browser URL; absent when the source cannot serve files (text form). */
  url?: string;
  alt: string;
  /** The asset path or the file name, for the text form. */
  file: string;
  /** The record title under a record's picture. */
  caption?: string;
  href?: string;
}

export interface ImageModel extends Cell {
  kind: 'image';
  label?: string;
  picture?: Picture;
  fit: ImageFit;
  height: ImageHeight;
}

export interface GalleryModel extends Cell {
  kind: 'gallery';
  label?: string;
  pictures: Picture[];
  fit: ImageFit;
  height: ImageHeight;
  /** The records behind a gallery of record pictures. */
  href?: string;
}

/** One record's fields and recent changes, or a quick-entry form (faz-12/03c). */
export interface RecordBlockModel extends Cell {
  kind: 'record';
  label: string;
  object: string;
  /** Read mode: the record's title and page; absent when no record matches. */
  title?: string;
  href?: string;
  /** `href`: a linked record's page. */
  fields: { name: string; label: string; text: string; href?: string }[];
  /** Newest first. Text form leaves out `at` (it changes on every run). */
  history?: { at: string; action: AuditEntry['action']; what: string; changes: string[] }[];
  /** Quick entry: a create form of the block's fields (`fieldNames` as written). */
  form?: FormViewModel;
  fieldNames?: string[];
}

/** An app component (faz-12/04a): its props, the records it read and its text form. */
export interface ComponentBlockModel extends Cell {
  kind: 'component';
  name: string;
  label?: string;
  props: Record<string, unknown>;
  data: ComponentData;
  /** The values of `data.signals` as they are kept, for `useSignal` to go on from. */
  first?: KeptValue[];
  /** The object `data(props)` read. */
  object?: string;
  /** The component's text form; empty when its module is not loaded. */
  text: string;
  /** No module registered under `name` (the UI shows a notice). */
  missing?: true;
}

export type BlockModel = (
  | (Cell & { kind: 'text'; text: string })
  | KpiModel
  | ChartModel
  | SignalModel
  | ListBlockModel
  | TimelineModel
  | ActivityBlockModel
  | ProgressModel
  | CompareModel
  | StatusModel
  | AttentionModel
  | ImageModel
  | GalleryModel
  | RecordBlockModel
  | ComponentBlockModel
  | (Cell & { kind: 'links'; links: { label: string; href: string }[] })
  /** A block that could not load: `target CODE message`. */
  | (Cell & { kind: 'error'; label: string; lines: string[] })
  | SectionModel
  | TabsModel
) & {
  /** Labels of the page's chosen filters that do not narrow it (faz-30/02a). */
  unfollowed?: string[];
};

/** Where a block sits on the grid (faz-12/02). */
export interface Cell {
  span: number;
  spanMd: number;
  card?: false;
  /** No span written in the spec: see `shareRows`. */
  grow?: true;
  /** What its amounts are in, when they were converted (D-248). */
  note?: string;
}

export interface SectionModel extends Cell {
  kind: 'section';
  label?: string;
  description?: string;
  columns: number;
  collapsible: boolean;
  collapsed: boolean;
  /** A card frame around the whole section. */
  framed: boolean;
  blocks: BlockModel[];
}

export interface TabsModel extends Cell {
  kind: 'tabs';
  tabs: { label: string; blocks: BlockModel[] }[];
}

export interface DashboardModel {
  kind: 'dashboard';
  name: string;
  title: string;
  /** Grid columns on wide screens. */
  columns: number;
  subtitle?: string;
  cover?: string;
  band?: boolean;
  /** Header buttons the user's roles can open. */
  actions: { label: string; href: string }[];
  /** The choices at the top, as they stand now. */
  filters?: PageFilterModel[];
  /** Some chart's parts can be chosen. */
  picks?: true;
  /** The part of a chart the page is narrowed to. */
  pick?: PickModel;
  blocks: BlockModel[];
}

export const cell = (b: Block): Cell => ({
  span: b.span,
  spanMd: b.spanMd,
  ...(b.card === false ? { card: false as const } : {}),
  ...(b.grow ? { grow: true as const } : {}),
});

/** Rows of a grid: blocks flow left to right and wrap when the next span does not fit. */
export function gridRows<T extends { span: number }>(blocks: T[], columns: number): T[][] {
  const rows: T[][] = [];
  let used = columns;
  for (const b of blocks) {
    if (used + b.span > columns) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1]!.push(b);
    used += b.span;
  }
  return rows;
}

/** Numbers alone in a row they do not fill take equal shares of it (faz-21/01d). */
export function shareRows(blocks: BlockModel[], columns: number): BlockModel[] {
  return gridRows(blocks, columns).flatMap((row) => {
    const share = columns / row.length;
    return Number.isInteger(share) && row.every((b) => 'grow' in b)
      ? row.map((b) => ({ ...b, span: share }))
      : row;
  });
}

const LOCALE: Record<Lang, string> = { en: 'en-US', tr: 'tr-TR' };

/** Label of a date group key (YYYY-MM-DD, the first day of the unit). */
const dayLabel = (key: string, lang: Lang): string =>
  new Intl.DateTimeFormat(LOCALE[lang], {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  }).format(new Date(`${key}T00:00:00Z`));

/** `count` or `sum:field` → the aggregate parameter and the field measured. */
export function measureOf(measure: string): { param: string; fn: string; field?: string } {
  const [fn = 'count', field] = measure.split(':');
  return fn === 'count' || !field
    ? { param: 'count', fn: 'count' }
    : { param: `${fn}=${field}`, fn, field };
}

export const COUNT_FIELD: Field = {
  name: 'count',
  type: 'int',
  label: { en: 'Count', tr: 'Adet' },
  required: false,
  readonly: true,
  hidden: false,
  unique: false,
  index: false,
};

const errorLines = (e: unknown): string[] =>
  e instanceof SourceError ? e.lines() : [e instanceof Error ? e.message : String(e)];

const periodName = (unit: DateUnit, n: number, lang: Lang): string =>
  t(n > 1 ? 'dash.period.days' : (`dash.period.${unit}` as MessageKey), lang);

async function kpi(
  source: DataSource,
  model: SpecModel,
  b: Extract<Block, { kind: 'kpi' }>,
  o: ViewOptions,
  chosen?: Period,
): Promise<KpiModel> {
  const def = objectDef(model, b.object);
  const m = measureOf(b.measure);
  const fmt = fmtOf(model, o, new Map());
  const { field, ...note } = measured(m.field ? fieldOf(def, m.field, o.lang) : COUNT_FIELD, fmt);
  const text = (v: number | string | null | undefined) =>
    v === null || v === undefined ? '—' : formatValue(field, v, fmt) || '0';
  const base = [b.filter, m.param].filter(Boolean).join('&');
  const out: KpiModel = {
    kind: 'kpi',
    ...cell(b),
    ...note,
    label: b.label
      ? label(b.label, o.lang)
      : `${label(def.label, o.lang)} · ${m.field ? measureText(m.fn, label(field.label, o.lang), o.lang) : t('dash.count', o.lang)}`,
    value: '',
    href: `/${b.object}${b.filter ? `?${b.filter}` : ''}`,
  };
  if (b.date && (b.running || b.before)) {
    const date = b.date;
    const zone = inZone(model, o).timeZone;
    const s = stretchOf(
      wallClock(o.now ?? new Date(), zone),
      chosen,
      b.running ? 'year' : b.period,
    );
    // The year of the last day that counts.
    const from = b.running ? yearStart(addPeriods(s.until, 'day', -1)) : s.from;
    const range = dayRange(def, date, from, s.until, zone);
    const one = async (r: string) =>
      (await source.aggregate(b.object, `${base}&${r}`))[0]?.values[0] ??
      (m.fn === 'count' || m.fn === 'sum' ? 0 : null);
    const [c, p] = await Promise.all([
      one(range),
      b.before ? one(dayRange(def, date, yearBefore(from), yearBefore(s.until), zone)) : undefined,
    ]);
    const num = (x: number | string | null) => (x === null ? null : Number(x));
    out.value = text(c);
    const day = formatValue({ ...COUNT_FIELD, type: 'date' }, from.toISOString().slice(0, 10), fmt);
    const about = b.running
      ? [t('dash.since', o.lang, { day })]
      : [
          chosen?.label ??
            t(
              (b.period === 'day' ? 'period.today' : `period.this_${b.period!}`) as MessageKey,
              o.lang,
            ),
        ];
    if (p !== undefined) {
      out.previous = text(p);
      about.push(
        t(s.until < s.to ? 'dash.beforeSameDays' : 'dash.before', o.lang, {
          value: out.previous,
        }),
      );
      const change = changeOf(num(c), num(p));
      if (change !== undefined) out.change = change;
      Object.assign(out, newsOf(b.better, Number(c ?? 0) - Number(p ?? 0)));
    }
    out.about = about.join(' · ');
    if (chosen) out.chosen = chosen.label;
    out.href = `/${b.object}?${[b.filter, range].filter(Boolean).join('&')}`;
  } else if (b.date && b.period) {
    const zone = inZone(model, o).timeZone;
    // A period chosen for the page stands in for the tile's own.
    const unit = chosen?.unit ?? b.period;
    const n = chosen?.n ?? 1;
    const start = chosen?.start ?? periodStart(wallClock(o.now ?? new Date(), zone), unit);
    const range = (from: Date, count = n) => periodRange(def, b.date!, unit, from, zone, count);
    // Days of somebody's own choice have no row of periods behind them.
    const from =
      n > 1 ? [] : Array.from({ length: TREND }, (_, i) => addPeriods(start, unit, i + 1 - TREND));
    const [cur, prev, past] = await Promise.all([
      source.aggregate(b.object, `${base}&${range(start)}`),
      source.aggregate(b.object, `${base}&${range(addPeriods(start, unit, -n))}`),
      from.length
        ? source.aggregate(
            b.object,
            `${base}&${range(from[0]!, from.length)}&group=${b.date}&by=${unit}`,
          )
        : [],
    ]);
    const none = m.fn === 'count' || m.fn === 'sum' ? 0 : null;
    if (from.length)
      out.trend = from.map((d) => {
        const v = past.find((r) => r.key === d.toISOString().slice(0, 10))?.values[0] ?? none;
        return v === null ? null : Number(v);
      });
    const c = cur[0]?.values[0] ?? null;
    const p = prev[0]?.values[0] ?? null;
    out.value = text(c);
    out.previous = text(p);
    out.period = periodName(unit, n, o.lang);
    if (chosen) out.chosen = chosen.label;
    if (c !== null && p !== null && Number(p) !== 0)
      out.change = Math.round(((Number(c) - Number(p)) / Math.abs(Number(p))) * 100);
    Object.assign(out, newsOf(b.better, Number(c ?? 0) - Number(p ?? 0)));
    out.href = `/${b.object}?${[b.filter, range(start)].filter(Boolean).join('&')}`;
  } else {
    const rows = await source.aggregate(b.object, base);
    out.value = text(rows[0]?.values[0] ?? null);
  }
  return out;
}

async function chart(
  source: DataSource,
  model: SpecModel,
  b: Extract<Block, { kind: 'chart' }> & Pick<ChartBlock, 'opened'>,
  o: ViewOptions,
  page: PageDef,
  pick: ChartPart | undefined,
  chosen?: Period,
  open?: ReturnType<typeof openOf>,
): Promise<ChartModel> {
  /** The chart if its parts can be chosen. */
  const own = hasParts(b) ? b : undefined;
  if (own && (b.running || b.before))
    return (await import('./year-chart.js')).yearChart(source, model, own, o, page, pick, chosen);
  if (b.chart === 'funnel' || b.chart === 'scatter') {
    const own = await import('./own-charts.js');
    return own[b.chart](source, model, b, o);
  }
  if (b.chart === 'heat') return (await import('./heat.js')).heatChart(source, model, b, o);
  const def = objectDef(model, b.object);
  const m = measureOf(b.measure);
  const { field, ...note } = measured(
    m.field ? fieldOf(def, m.field, o.lang) : COUNT_FIELD,
    fmtOf(model, o, new Map()),
  );
  const group = fieldAt(model, def, b.group, o.lang);
  const split = b.stack ?? b.beside;
  // Names stand in the order of their size, the first ten unless the block says how many.
  const top = b.limit ?? (b.chart === 'hbar' && !b.by && !group.options ? 10 : undefined);
  const q = [
    b.filter,
    `group=${b.group}`,
    b.by ? `by=${b.by}` : '',
    split ? `_stack=${split}` : '',
    top ? `_top=${top}` : '',
    m.param,
  ]
    .filter(Boolean)
    .join('&');
  const counted: AggregateRow[] = await source.aggregate(b.object, q);
  const stacks = split ? await import('./stacks.js') : undefined;
  let rows = stacks ? stacks.folded(counted) : counted;
  const again = isDatePart(b.by) ? { by: b.by, ...(await import('./cross.js')) } : undefined;
  if (again && rows.length)
    rows = [
      ...again
        .partKeys(again.by)
        .map((key) => rows.find((r) => r.key === key) ?? { key, values: [] }),
      ...rows.filter((r) => r.key === null),
    ];
  // Select groups follow the option order of the spec; others come in key order.
  const order = group.options?.map((x) => x.value);
  if (order && !top)
    rows.sort((a, b) => {
      const i = (k: string | null) => (k === null ? order.length : order.indexOf(k));
      return i(a.key) - i(b.key);
    });
  const targets = new Map<string, Set<string>>();
  if (group.type === 'link' && group.to && group.to !== 'user')
    targets.set(group.to, new Set(rows.flatMap((r) => (r.key ? [r.key] : []))));
  const titles = await loadTitles(source, model, targets);
  const fmt = fmtOf(model, o, titles);
  const tones = tonesOf(def, group);
  const keyLabel = (key: string | null) =>
    again
      ? again.groupName(group, key, again.by, fmt, o.lang)
      : groupText(group, key, own?.by, fmt, o.lang);
  const out: ChartModel = {
    kind: 'chart',
    ...cell(b),
    ...note,
    label: b.label
      ? label(b.label, o.lang)
      : `${label(def.label, o.lang)} · ${label(group.label, o.lang)}`,
    chart: b.chart,
    groupLabel: label(group.label, o.lang),
    measureLabel: m.field
      ? measureText(m.fn, label(field.label, o.lang), o.lang)
      : t('dash.count', o.lang),
    ...(b.chart === 'donut' && (m.fn === 'count' || m.fn === 'sum')
      ? {
          total: formatValue(
            field,
            String(rows.reduce((n, r) => n + Number(r.values[0] ?? 0), 0)),
            fmt,
          ),
        }
      : {}),
    href: `/${b.object}${b.filter ? `?${b.filter}` : ''}`,
    ...(own && pickable(page, own) ? { picks: pickBase(own) } : {}),
    ...(pick && showsPick(b, pick) ? { picked: pick.key } : {}),
    ...(own && insideOf(own) ? { inside: insideOf(own)! } : {}),
    ...(open && own?.opened
      ? {
          opened: {
            text: periodLabel(open.key, open.by, o.lang),
            unit: open.by,
            back: around(own, open),
            part: pickValue(pickBase({ ...own, by: open.by }), open.key),
          },
        }
      : {}),
    points: rows.map((r) => {
      const v = r.values[0] ?? (again && (m.fn === 'count' || m.fn === 'sum') ? 0 : null);
      return {
        key: r.key,
        label: r.others ? t('chart.others', o.lang) : keyLabel(r.key),
        ...(r.others ? { rest: true as const } : {}),
        value: v === null ? 0 : Number(v),
        text: v === null ? '—' : formatValue(field, v, fmt) || '0',
        ...(r.key && b.by === 'week' ? { axis: dayLabel(r.key, o.lang) } : {}),
        ...(r.key && again ? { axis: again.partLabel(r.key, again.by, o.lang, true) } : {}),
        ...(r.key && tones?.[r.key] ? { tone: tones[r.key]! } : {}),
      };
    }),
  };
  if (b.marks) {
    const { markBars, hasPeers } = await import('./peers.js');
    const num = (r: AggregateRow) =>
      r.others || r.values[0] === null || r.values[0] === undefined ? null : Number(r.values[0]);
    // The first ten say nothing of what is usual: the median is that of all.
    const all =
      hasPeers(b.marks) && top !== undefined && counted.length >= top
        ? await source.aggregate(
            b.object,
            q
              .split('&')
              .filter((x) => !x.startsWith('_top='))
              .join('&'),
          )
        : rows;
    markBars(
      out,
      b.marks,
      rows.map(num),
      (x) => formatValue(field, String(x), fmt) || '0',
      o.lang,
      { all: all.length < MOST_GROUPS ? all.map(num) : null },
    );
  }
  return stacks
    ? stacks.withParts(source, model, b, o, out, counted, (v) => formatValue(field, v, fmt) || '0')
    : out;
}

async function timeline(
  source: DataSource,
  model: SpecModel,
  b: Extract<Block, { kind: 'timeline' }>,
  o: ViewOptions,
  title: string,
): Promise<TimelineModel> {
  const def = objectDef(model, b.object);
  const q = [b.filter, `sort=-${b.date}`, `limit=${b.limit ?? 10}`].filter(Boolean).join('&');
  const rows = (await source.list(b.object, q)).rows;
  const shown = (b.fields ?? []).map((f) => fieldOf(def, f, o.lang));
  const titles = await loadTitles(source, model, linkTargets(def, rows, shown));
  const fmt = fmtOf(model, o, titles);
  const dateField = fieldOf(def, b.date, o.lang);
  const days: TimelineModel['days'] = [];
  for (const r of rows) {
    const v = r[b.date];
    const key =
      typeof v !== 'string'
        ? ''
        : dateField.type === 'datetime'
          ? localDate(new Date(v), fmt.timeZone)
          : v.slice(0, 10);
    const day = key
      ? formatValue({ ...dateField, type: 'date' }, key, fmt)
      : t('dash.none', o.lang);
    let last = days[days.length - 1];
    if (!last || last.day !== day) days.push((last = { day, items: [] }));
    last.items.push({
      title: recordTitle(def, r),
      href: `/${b.object}/${r.id}`,
      details: shown.map((f) => formatValue(f, r[f.name], fmt, r)).filter(Boolean),
    });
  }
  return {
    kind: 'timeline',
    ...cell(b),
    label: title,
    days,
    href: `/${b.object}${b.filter ? `?${b.filter}` : ''}`,
  };
}

async function activity(
  source: DataSource,
  model: SpecModel,
  b: Extract<Block, { kind: 'activity' }>,
  o: ViewOptions,
  title: string,
): Promise<ActivityBlockModel> {
  const def = objectDef(model, b.object);
  const page = source.activity
    ? await source.activity(b.object, { limit: b.limit ?? 10 })
    : { data: [], next: null };
  const ids = [...new Set(page.data.map((e) => e.record_id))];
  const docs = ids.length ? await source.lookup(b.object, ids) : [];
  const names = new Map(docs.map((d) => [d.id, recordTitle(def, d)]));
  const items = await activityModels(source, model, b.object, page.data, o);
  return {
    kind: 'activity',
    ...cell(b),
    label: title,
    items: items.map((a) => ({ ...a, title: names.get(a.recordId) ?? a.recordId })),
    href: `/${b.object}`,
  };
}

async function progress(
  source: DataSource,
  model: SpecModel,
  b: Extract<Block, { kind: 'progress' }>,
  o: ViewOptions,
  title: string,
): Promise<ProgressModel> {
  const def = objectDef(model, b.object);
  const m = measureOf(b.measure);
  const fmt = fmtOf(model, o, new Map());
  const { field, ...note } = measured(m.field ? fieldOf(def, m.field, o.lang) : COUNT_FIELD, fmt);
  const one = async (measure: string, filter?: string) =>
    (
      await source.aggregate(b.object, [filter, measureOf(measure).param].filter(Boolean).join('&'))
    )[0]?.values[0] ?? null;
  const value = Number((await one(b.measure, b.filter)) ?? 0);
  const goal = typeof b.goal === 'number' ? b.goal : Number((await one(b.goal, b.goalFilter)) ?? 0);
  const percent = goal > 0 ? Math.round((value / goal) * 100) : 0;
  return {
    kind: 'progress',
    ...cell(b),
    ...note,
    label: title,
    value: formatValue(field, value, fmt) || '0',
    goal:
      formatValue(
        typeof b.goal === 'number' ? field : measured(goalField(def, b.goal, o), fmt).field,
        goal,
        fmt,
      ) || '0',
    percent,
    tone: percent >= 100 ? 'success' : percent >= 50 ? 'accent' : 'warning',
    href: `/${b.object}${b.filter ? `?${b.filter}` : ''}`,
  };
}

const goalField = (def: ObjectDef, measure: string, o: ViewOptions): Field => {
  const m = measureOf(measure);
  return m.field ? fieldOf(def, m.field, o.lang) : COUNT_FIELD;
};

async function compare(
  source: DataSource,
  model: SpecModel,
  b: Extract<Block, { kind: 'compare' }>,
  o: ViewOptions,
  title: string,
  chosen?: Period,
): Promise<CompareModel> {
  const def = objectDef(model, b.object);
  const m = measureOf(b.measure);
  const { field, ...note } = measured(
    m.field ? fieldOf(def, m.field, o.lang) : COUNT_FIELD,
    fmtOf(model, o, new Map()),
  );
  const zone = inZone(model, o).timeZone;
  const unit = chosen?.unit ?? b.period;
  const n = chosen?.n ?? 1;
  const start = chosen?.start ?? periodStart(wallClock(o.now ?? new Date(), zone), unit);
  const q = (from: Date) =>
    [
      b.filter,
      periodRange(def, b.date, unit, from, zone, n),
      b.group ? `group=${b.group}` : '',
      m.param,
    ]
      .filter(Boolean)
      .join('&');
  const [cur, prev] = await Promise.all([
    source.aggregate(b.object, q(start)),
    source.aggregate(b.object, q(addPeriods(start, unit, -n))),
  ]);
  const group = b.group ? fieldOf(def, b.group, o.lang) : undefined;
  const keys = group ? [...new Set([...cur, ...prev].map((r) => r.key))] : [null];
  const order = group?.options?.map((x) => x.value);
  if (order) {
    const i = (k: string | null) => (k === null ? order.length : order.indexOf(k));
    keys.sort((a, c) => i(a) - i(c));
  }
  const targets = new Map<string, Set<string>>();
  if (group?.type === 'link' && group.to && group.to !== 'user')
    targets.set(group.to, new Set(keys.flatMap((k) => (k ? [k] : []))));
  const fmt = fmtOf(model, o, await loadTitles(source, model, targets));
  const valueOf = (rows: AggregateRow[], key: string | null) =>
    (group ? rows.find((r) => r.key === key) : rows[0])?.values[0] ?? null;
  const text = (v: number | string | null) =>
    v === null ? '—' : formatValue(field, v, fmt) || '0';
  const measureLabel = m.field
    ? measureText(m.fn, label(field.label, o.lang), o.lang)
    : t('dash.count', o.lang);
  return {
    kind: 'compare',
    ...cell(b),
    ...note,
    label: title,
    period: periodName(unit, n, o.lang),
    ...(chosen ? { chosen: chosen.label } : {}),
    measureLabel,
    ...(group ? { groupLabel: label(group.label, o.lang) } : {}),
    rows: keys.map((key) => {
      const c = valueOf(cur, key);
      const p = valueOf(prev, key);
      const dc = Number(c ?? 0);
      const dp = Number(p ?? 0);
      const v = group?.type === 'bool' ? key === 'true' : key;
      return {
        label: !group
          ? measureLabel
          : key === null
            ? t('dash.none', o.lang)
            : formatValue(group, v, fmt) || key,
        current: text(c ?? (p === null ? null : 0)),
        previous: text(p ?? (c === null ? null : 0)),
        ...(dp !== 0 ? { change: Math.round(((dc - dp) / Math.abs(dp)) * 100) } : {}),
        direction: dc > dp ? 'up' : dc < dp ? 'down' : 'flat',
        ...newsOf(b.better, dc - dp),
      };
    }),
  };
}

/** Context helpers of a component for one object (see ComponentContext). */
export function componentContext(
  model: SpecModel,
  object: string | undefined,
  o: ViewOptions,
): ComponentContext {
  const def = object ? model.objects.find((d) => d.name === object) : undefined;
  return contextOf(def, fmtOf(model, o, new Map()));
}

async function componentBlock(
  source: DataSource,
  model: SpecModel,
  b: Extract<Block, { kind: 'component' }>,
  o: ViewOptions,
  readable: (object: string) => boolean,
  follow: (object: string) => { filter: string; unfollowed: string[] },
  ask: () => Promise<AskSignals>,
): Promise<ComponentBlockModel | undefined> {
  const base = {
    kind: 'component' as const,
    ...cell(b),
    name: b.name,
    ...(b.label ? { label: label(b.label, o.lang) } : {}),
    props: b.props,
  };
  const mod = componentModule(b.name);
  if (!mod) return { ...base, data: NO_DATA, text: '', missing: true };
  const want = mod.data?.(b.props as never);
  // The same rule as built-in blocks: a block over an object the user cannot read is left out.
  if (want && !model.objects.some((d) => d.name === want.object))
    throw new Error(`${b.name}: data() reads unknown object '${want.object}'`);
  if (want && !readable(want.object)) return undefined;
  const { filter, unfollowed } = want ? follow(want.object) : { filter: '', unfollowed: [] };
  const query = [want?.query, filter].filter(Boolean).join('&');
  const page = want ? await source.list(want.object, query) : undefined;
  const data: ComponentData = page
    ? { rows: page.rows, total: page.total, signals: [] }
    : { ...NO_DATA };
  let first: KeptValue[] | undefined;
  const watch = mod.signals?.(b.props as never, data);
  if (watch?.length) {
    const { loadKept, signalsNow } = await import('./signal-values.js');
    const now = (o.now ?? new Date()).getTime();
    first = await loadKept(model, watch, await ask(), now);
    data.signals = signalsNow(model, first, now, o.lang);
  }
  const ctx = componentContext(model, want?.object, o);
  return {
    ...base,
    data,
    ...(first ? { first } : {}),
    ...(want ? { object: want.object } : {}),
    ...(unfollowed.length ? { unfollowed } : {}),
    text: mod.text(b.props as never, data, ctx),
  };
}

/** Fields a quick-entry form shows by default: the required ones it can edit. */
function entryFields(def: ObjectDef): string[] {
  return def.fields
    .filter(
      (f) =>
        f.required &&
        !f.readonly &&
        !f.hidden &&
        f.computed === undefined &&
        f.type !== 'table' &&
        f.type !== 'attachment',
    )
    .map((f) => f.name);
}

/** A create form of `fields` (default: the required editable ones), in one column. */
export function quickEntry(
  model: SpecModel,
  object: string,
  fields: string[] | undefined,
  o: ViewOptions,
  extra: Parameters<typeof formView>[4] = {},
): FormViewModel {
  const names = fields ?? entryFields(objectDef(model, object));
  const vm = formView(model, object, undefined, o, extra);
  vm.fields = names
    .map((n) => vm.fields.find((f) => f.name === n))
    .filter((f): f is FormViewModel['fields'][number] => f !== undefined);
  vm.sections = [{ kind: 'section', columns: 1, fields: vm.fields.map((f) => f.name) }];
  return vm;
}

async function recordBlock(
  source: DataSource,
  model: SpecModel,
  b: Extract<Block, { kind: 'record' }>,
  o: ViewOptions,
  title: string,
): Promise<RecordBlockModel | undefined> {
  const def = objectDef(model, b.object);
  const base = { kind: 'record' as const, ...cell(b), label: title, object: b.object, fields: [] };
  if (b.form) {
    if (!can(def, o.roles, 'create')) return undefined;
    return {
      ...base,
      form: quickEntry(model, b.object, b.fields, o),
      ...(b.fields ? { fieldNames: b.fields } : {}),
    };
  }
  let doc: DocLike | undefined;
  if (b.id !== undefined) doc = await source.get(b.object, b.id);
  else if (!b.mine || o.userId) {
    const q = [
      b.filter,
      b.mine ? `created_by=${o.userId}` : '',
      `sort=${b.sort ?? '-updated_at'}`,
      'limit=1',
    ]
      .filter(Boolean)
      .join('&');
    doc = (await source.list(b.object, q)).rows[0];
  }
  if (!doc) return base;
  const names = (b.fields ?? defaultColumns(def).slice(1)).filter(
    (n) => fieldOf(def, n, o.lang).type !== 'table',
  );
  const shown = names.map((n) => fieldOf(def, n, o.lang));
  const titles = await loadTitles(source, model, linkTargets(def, [doc], shown));
  const fmt = fmtOf(model, o, titles);
  const out: RecordBlockModel = {
    ...base,
    title: recordTitle(def, doc),
    href: `/${b.object}/${doc.id}`,
    fields: shown.map((f) => {
      const c = valueCell(f, doc[f.name], fmt, doc);
      return {
        name: f.name,
        label: label(f.label, o.lang),
        text: c.text || '—',
        ...(c.href ? { href: c.href } : {}),
      };
    }),
  };
  if (b.history) {
    const show = (name: string, v: unknown, old?: OldNames) =>
      def.fields.some((f) => f.name === name)
        ? formatValue(withOld(fieldOf(def, name, o.lang), v, old), v, fmt, doc) || '—'
        : String(v ?? '—');
    const entries = (await source.history(b.object, doc.id)).slice(-b.history).reverse();
    out.history = entries.map((e) => {
      return {
        at: formatValue({ ...COUNT_FIELD, name: 'at', type: 'datetime' }, e.at, fmt),
        action: e.action,
        what: e.transition
          ? stepName(def, e.transition, o.lang, e.names)
          : t(`history.${e.action}`, o.lang),
        changes:
          e.action === 'update' || e.action === 'transition'
            ? Object.entries(e.changes).flatMap(
                ([k, c]) =>
                  lineTexts(
                    def.fields.find((f) => f.name === k),
                    c,
                    fmt,
                    [doc, doc],
                    e.names,
                  ) ?? [
                    `${label(fieldOf(def, k, o.lang).label, o.lang)}: ${show(k, c[0], e.names)} → ${show(k, c[1], e.names)}`,
                  ],
              )
            : [],
      };
    });
  }
  return out;
}

/** The first file of an attachment value (one file or a list). */
function firstFile(v: unknown): FileRef | undefined {
  if (Array.isArray(v)) return v.find(isFileRef);
  return isFileRef(v) ? v : undefined;
}

/** image and gallery blocks: assets as they are, or the attachment field of records. */
async function pictures(
  source: DataSource,
  model: SpecModel,
  b: Extract<Block, { kind: 'image' | 'gallery' }>,
  o: ViewOptions,
): Promise<ImageModel | GalleryModel> {
  const base = {
    ...cell(b),
    ...(b.label ? { label: label(b.label, o.lang) } : {}),
    fit: b.fit,
    height: b.height,
  };
  const urls = source as Partial<Pick<AppSource, 'assetUrl' | 'fileUrl'>>;
  const allowed = (to: string | undefined) =>
    to !== undefined && linkAllowed(model, to, o.roles) ? { href: to } : {};
  const asset = (src: string, alt: I18nText | undefined, to: string | undefined): Picture => ({
    ...(urls.assetUrl ? { url: urls.assetUrl(src) } : {}),
    alt: alt ? label(alt, o.lang) : '',
    file: src,
    ...allowed(to),
  });
  let found: Picture[] = [];
  if (b.kind === 'image' && b.src !== undefined) found = [asset(b.src, b.alt, b.to)];
  else if (b.kind === 'gallery' && b.images) found = b.images.map((i) => asset(i.src, i.alt, i.to));
  else if (b.object !== undefined && b.field !== undefined) {
    const def = objectDef(model, b.object);
    const field = def.fields.find((f) => f.name === b.field);
    const want = b.kind === 'image' ? 1 : (b.limit ?? 8);
    // Attachment fields cannot be filtered on, so read a page of records and keep those with a file.
    const q = [b.filter, 'sort=-updated_at', 'limit=50'].filter(Boolean).join('&');
    const rows = (await source.list(b.object, q)).rows;
    for (const r of rows) {
      const f = firstFile(r[b.field]);
      if (!f) continue;
      const title = recordTitle(def, r);
      const multiple = field?.type === 'attachment' && field.multiple;
      found.push({
        ...(urls.fileUrl
          ? { url: urls.fileUrl(b.object, r.id, b.field, multiple ? f.id : undefined) }
          : {}),
        alt: b.kind === 'image' && b.alt ? label(b.alt, o.lang) : title,
        file: f.name,
        caption: title,
        ...(b.kind === 'image' && b.to !== undefined
          ? allowed(b.to)
          : { href: `/${b.object}/${r.id}` }),
      });
      if (found.length >= want) break;
    }
  }
  if (b.kind === 'image')
    return { kind: 'image', ...base, ...(found[0] ? { picture: found[0] } : {}) };
  return {
    kind: 'gallery',
    ...base,
    pictures: found,
    ...(b.object !== undefined ? { href: `/${b.object}${b.filter ? `?${b.filter}` : ''}` } : {}),
  };
}

/** A link shows only when its target screen opens for these roles: read, or create for `/new`. */
export function linkAllowed(model: SpecModel, to: string, roles: string[] | undefined): boolean {
  if (to.startsWith('/p/')) return true;
  const [object = '', id] = to.replace(/^\//, '').split('?')[0]!.split('/');
  const def = model.objects.find((d) => d.name === object);
  return !!def && can(def, roles, id === 'new' ? 'create' : 'read');
}

/** Loads every block of a dashboard page; a block that fails shows its error alone. */
export async function loadDashboard(
  source: DataSource,
  model: SpecModel,
  page: PageDef,
  o: ViewOptions,
  /** Of the page's address: the choices of its filters. */
  query = '',
): Promise<DashboardModel> {
  const filters = pageFilters(model, page, query, o);
  const open = openOf(model, page, query, o);
  page = openedPage(page, open);
  const pick = pickOf(model, page, query, o);
  const parts = await Promise.all(
    [open, pick].flatMap((x) =>
      x ? [pickText(source, model, x, o).then((text) => ({ pick: x, text }))] : [],
    ),
  );
  const last = parts.at(-1);
  /** All signals of the page are asked for together. */
  let ask: AskSignals | undefined;
  const asking = async () => {
    const { askTogether } = await import('./signal-values.js');
    return (ask ??= askTogether(source));
  };
  const readable = (object: string) => can(objectDef(model, object), o.roles, 'read');
  const one = async (block: Block): Promise<BlockModel | undefined> => {
    const { b, period, unfollowed } = followedBlock(model, page, filters, block, o, parts);
    const m = await draw(b, period);
    return m && unfollowed.length ? { ...m, unfollowed } : m;
  };
  const draw = async (b: Block, period: Period | undefined): Promise<BlockModel | undefined> => {
    if (b.kind === 'section') {
      const blocks = await many(b.blocks, b.columns);
      if (!blocks.length) return undefined;
      return {
        kind: 'section',
        ...cell(b),
        ...(b.label ? { label: label(b.label, o.lang) } : {}),
        ...(b.description ? { description: label(b.description, o.lang) } : {}),
        columns: b.columns,
        collapsible: b.collapsible ?? false,
        collapsed: b.collapsed ?? false,
        framed: b.card ?? false,
        blocks,
      };
    }
    if (b.kind === 'tabs') {
      const tabs = await Promise.all(
        b.tabs.map(async (t) => ({
          label: label(t.label, o.lang),
          blocks: await many(t.blocks, b.span),
        })),
      );
      const shown = tabs.filter((t) => t.blocks.length);
      return shown.length ? { kind: 'tabs', ...cell(b), tabs: shown } : undefined;
    }
    if (b.kind === 'text') return { kind: 'text', ...cell(b), text: label(b.text, o.lang) };
    if (b.kind === 'links')
      return {
        kind: 'links',
        ...cell(b),
        links: b.links
          .filter((l) => linkAllowed(model, l.to, o.roles))
          .map((l) => ({ label: label(l.label, o.lang), href: l.to })),
      };
    if (b.kind === 'component') {
      try {
        return await componentBlock(
          source,
          model,
          b,
          o,
          readable,
          (object) => followFilters(model, page, filters, object, o, undefined, parts),
          asking,
        );
      } catch (e) {
        const title = b.label ? label(b.label, o.lang) : b.name;
        return { kind: 'error', ...cell(b), label: title, lines: errorLines(e) };
      }
    }
    if (b.kind === 'image' || b.kind === 'gallery') {
      if (b.object !== undefined && !readable(b.object)) return undefined;
      try {
        return await pictures(source, model, b, o);
      } catch (e) {
        const title = b.label ? label(b.label, o.lang) : t('dash.image', o.lang);
        return { kind: 'error', ...cell(b), label: title, lines: errorLines(e) };
      }
    }
    if (b.kind === 'attention') {
      const title = b.label ? label(b.label, o.lang) : t('attention.title', o.lang);
      try {
        const list = await loadAttention(source, model, b.from, b.limit, o);
        return list && { kind: 'attention', ...cell(b), label: title, ...list };
      } catch (e) {
        return { kind: 'error', ...cell(b), label: title, lines: errorLines(e) };
      }
    }
    if (b.kind === 'signal') {
      if (b.object !== undefined && !readable(b.object)) return undefined;
      const name = b.signal;
      const def = model.app.signals?.find((s) => s.name === name);
      if (!def) return undefined;
      try {
        const { loadSignalBlock } = await import('./signal-values.js');
        return await loadSignalBlock(source, model, b, o, await asking());
      } catch (e) {
        const title = label(b.label ?? def.label, o.lang);
        return { kind: 'error', ...cell(b), label: title, lines: errorLines(e) };
      }
    }
    if (!readable(b.object)) return undefined;
    // What a corrected record replaced stays out of the tiles and of what they open (D-250).
    if (b.kind !== 'activity' && !(b.kind === 'record' && (b.form || b.id))) {
      const filter = currentOnly(objectDef(model, b.object), b.filter ?? '');
      if (filter) b = { ...b, filter };
    }
    const title = b.label
      ? label(b.label, o.lang)
      : label(objectDef(model, b.object).label, o.lang);
    try {
      if (b.kind === 'kpi') return await kpi(source, model, b, o, period);
      if (b.kind === 'chart') {
        // A chart by the opened period's own unit keeps all of them and marks it.
        const mark = open && !(pick && showsPick(b, pick)) && showsPick(b, open) ? open : pick;
        return await chart(source, model, b, o, page, mark, period, open);
      }
      if (b.kind === 'timeline') return await timeline(source, model, b, o, title);
      if (b.kind === 'activity') return await activity(source, model, b, o, title);
      if (b.kind === 'progress') return await progress(source, model, b, o, title);
      if (b.kind === 'compare') return await compare(source, model, b, o, title, period);
      if (b.kind === 'status') {
        const to = `/${b.object}?${b.filter ? `${b.filter}&` : ''}`;
        const strip = await loadStrip(source, model, b.object, b.field, o, { fixed: b.filter, to });
        return { kind: 'status', ...cell(b), label: title, href: to.slice(0, -1), strip };
      }
      if (b.kind === 'record') return await recordBlock(source, model, b, o, title);
      const viewLabel =
        b.view && b.view !== 'list'
          ? model.views?.find((x) => x.object === b.object && x.name === b.view)?.label
          : undefined;
      const shown = [b.filter, b.sort && `sort=${b.sort}`].filter(Boolean).join('&');
      const ask = [shown, `limit=${b.limit ?? 5}`].filter(Boolean).join('&');
      const list = await loadListView(source, model, b.object, ask, o, b.view ?? 'list', {
        flat: true,
      });
      return {
        kind: 'list',
        ...cell(b),
        // A view of its own is called by its name: "Open calls", not "Service call".
        label: !b.label && viewLabel ? label(viewLabel, o.lang) : title,
        list,
        href: `/${b.object}${shown ? `?${shown}` : ''}`,
      };
    } catch (e) {
      return { kind: 'error', ...cell(b), label: title, lines: errorLines(e) };
    }
  };
  const many = async (bs: Block[], columns: number): Promise<BlockModel[]> =>
    shareRows(
      (await Promise.all(bs.map(one))).filter((b): b is BlockModel => b !== undefined),
      columns,
    );
  /** A picked record by its name, a text with the values to choose from. */
  const named = async (f: PageFilterModel): Promise<PageFilterModel> => {
    if (f.kind === 'value') return withValues(source, model, page, f, o);
    if (f.kind !== 'link' || !f.to || !f.value || f.value.startsWith('$')) return f;
    const titles = await loadTitles(source, model, new Map([[f.to, new Set([f.value])]]));
    return { ...f, text: titles.get(`${f.to}:${f.value}`) ?? f.text };
  };
  const [blocks, shownFilters] = await Promise.all([
    many(page.blocks, page.columns),
    Promise.all(filters.map(named)),
  ]);
  const h = page.header;
  return {
    kind: 'dashboard',
    name: page.name,
    title: label(page.label, o.lang),
    columns: page.columns,
    ...(h?.subtitle ? { subtitle: label(h.subtitle, o.lang) } : {}),
    ...(h?.cover ? { cover: h.cover } : {}),
    ...(h?.band ? { band: true } : {}),
    actions: (h?.actions ?? [])
      .filter((l) => linkAllowed(model, l.to, o.roles))
      .map((l) => ({ label: label(l.label, o.lang), href: l.to })),
    ...(shownFilters.length ? { filters: shownFilters } : {}),
    ...(open || allBlocks(page.blocks).some((b) => hasParts(b) && pickable(page, b))
      ? { picks: true as const }
      : {}),
    ...(last
      ? {
          pick: {
            // A part of the opened period names it better; one of another field stands beside it.
            text: parts
              .filter((x) => x === last || x.pick.field.name !== last.pick.field.name)
              .map((x) => x.text)
              .join(' · '),
            href: `/${last.pick.object}?${currentOnly(
              objectDef(model, last.pick.object),
              followFilters(model, page, filters, last.pick.object, o, undefined, parts).filter,
            )}`,
          },
        }
      : {}),
    blocks,
  };
}
