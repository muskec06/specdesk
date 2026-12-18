// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  can,
  type Block,
  type DateUnit,
  type Field,
  type PageDef,
  type SpecModel,
} from '@specdesk/spec/browser';
import { label, t, type Lang, type MessageKey } from '../i18n.js';
import { formatValue } from './format.js';
import { SourceError, type AggregateRow, type DataSource } from './source.js';
import {
  fieldOf,
  fmtOf,
  loadListView,
  loadTitles,
  objectDef,
  type ListViewModel,
  type ViewOptions,
} from './views.js';

export interface KpiModel {
  kind: 'kpi';
  span: number;
  spanMd: number;
  card?: false;
  label: string;
  /** Formatted like the measured field. */
  value: string;
  /** With a period: the previous period's value and the change in percent. */
  previous?: string;
  change?: number;
  period?: string;
  /** The records behind the number. */
  href: string;
}

export interface ChartPoint {
  key: string | null;
  label: string;
  value: number;
  text: string;
}

export interface ChartModel {
  kind: 'chart';
  span: number;
  spanMd: number;
  card?: false;
  label: string;
  chart: 'bar' | 'line' | 'donut';
  groupLabel: string;
  measureLabel: string;
  points: ChartPoint[];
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

export type BlockModel =
  | (Cell & { kind: 'text'; text: string })
  | KpiModel
  | ChartModel
  | ListBlockModel
  | (Cell & { kind: 'links'; links: { label: string; href: string }[] })
  /** A block that could not load: `target CODE message`. */
  | (Cell & { kind: 'error'; label: string; lines: string[] })
  | SectionModel
  | TabsModel;

/** Where a block sits on the grid (faz-12/02). */
export interface Cell {
  span: number;
  spanMd: number;
  card?: false;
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
  blocks: BlockModel[];
}

const cell = (b: Block): Cell => ({
  span: b.span,
  spanMd: b.spanMd,
  ...(b.card === false ? { card: false as const } : {}),
});

/** First day of the period that holds `d` (UTC; weeks start on Monday). */
export function periodStart(d: Date, unit: DateUnit): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (unit) {
    case 'year':
      return new Date(Date.UTC(y, 0, 1));
    case 'quarter':
      return new Date(Date.UTC(y, m - (m % 3), 1));
    case 'month':
      return new Date(Date.UTC(y, m, 1));
    case 'week': {
      const day = (d.getUTCDay() + 6) % 7;
      return new Date(Date.UTC(y, m, d.getUTCDate() - day));
    }
    default:
      return new Date(Date.UTC(y, m, d.getUTCDate()));
  }
}

/** `d` moved by `n` periods. */
export function addPeriods(d: Date, unit: DateUnit, n: number): Date {
  const r = new Date(d);
  if (unit === 'year') r.setUTCFullYear(r.getUTCFullYear() + n);
  else if (unit === 'quarter') r.setUTCMonth(r.getUTCMonth() + 3 * n);
  else if (unit === 'month') r.setUTCMonth(r.getUTCMonth() + n);
  else r.setUTCDate(r.getUTCDate() + (unit === 'week' ? 7 : 1) * n);
  return r;
}

const LOCALE: Record<Lang, string> = { en: 'en-US', tr: 'tr-TR' };

/** Label of a date group key (YYYY-MM-DD, the first day of the unit). */
export function periodLabel(key: string, unit: DateUnit, lang: Lang): string {
  const d = new Date(`${key}T00:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(LOCALE[lang], { timeZone: 'UTC', ...o }).format(d);
  switch (unit) {
    case 'year':
      return String(d.getUTCFullYear());
    case 'quarter':
      return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
    case 'month':
      return f({ month: 'short', year: 'numeric' });
    case 'week':
      return t('dash.week', lang, { day: f({ month: 'short', day: 'numeric', year: 'numeric' }) });
    default:
      return f({ month: 'short', day: 'numeric', year: 'numeric' });
  }
}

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

async function kpi(
  source: DataSource,
  model: SpecModel,
  b: Extract<Block, { kind: 'kpi' }>,
  o: ViewOptions,
): Promise<KpiModel> {
  const def = objectDef(model, b.object);
  const m = measureOf(b.measure);
  const field = m.field ? fieldOf(def, m.field, o.lang) : COUNT_FIELD;
  const fmt = fmtOf(model, o, new Map());
  const text = (v: number | string | null | undefined) =>
    v === null || v === undefined ? '—' : formatValue(field, v, fmt) || '0';
  const base = [b.filter, m.param].filter(Boolean).join('&');
  const out: KpiModel = {
    kind: 'kpi',
    ...cell(b),
    label: b.label
      ? label(b.label, o.lang)
      : `${label(def.label, o.lang)} · ${m.field ? `${m.fn} ${label(field.label, o.lang)}` : t('dash.count', o.lang)}`,
    value: '',
    href: `/${b.object}${b.filter ? `?${b.filter}` : ''}`,
  };
  if (b.date && b.period) {
    const dateField = def.fields.find((f) => f.name === b.date);
    const iso = (d: Date) =>
      dateField?.type === 'datetime' ? d.toISOString() : d.toISOString().slice(0, 10);
    const start = periodStart(o.now ?? new Date(), b.period);
    const range = (from: Date) =>
      `${b.date}[gte]=${iso(from)}&${b.date}[lt]=${iso(addPeriods(from, b.period!, 1))}`;
    const prevStart = addPeriods(start, b.period, -1);
    const [cur, prev] = await Promise.all([
      source.aggregate(b.object, `${base}&${range(start)}`),
      source.aggregate(b.object, `${base}&${range(prevStart)}`),
    ]);
    const c = cur[0]?.values[0] ?? null;
    const p = prev[0]?.values[0] ?? null;
    out.value = text(c);
    out.previous = text(p);
    out.period = t(`dash.period.${b.period}` as MessageKey, o.lang);
    if (c !== null && p !== null && Number(p) !== 0)
      out.change = Math.round(((Number(c) - Number(p)) / Math.abs(Number(p))) * 100);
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
  b: Extract<Block, { kind: 'chart' }>,
  o: ViewOptions,
): Promise<ChartModel> {
  const def = objectDef(model, b.object);
  const m = measureOf(b.measure);
  const field = m.field ? fieldOf(def, m.field, o.lang) : COUNT_FIELD;
  const group = fieldOf(def, b.group, o.lang);
  const q = [b.filter, `group=${b.group}`, b.by ? `by=${b.by}` : '', m.param]
    .filter(Boolean)
    .join('&');
  const rows: AggregateRow[] = await source.aggregate(b.object, q);
  // Select groups follow the option order of the spec; others come in key order.
  const order = group.options?.map((x) => x.value);
  if (order)
    rows.sort((a, b) => {
      const i = (k: string | null) => (k === null ? order.length : order.indexOf(k));
      return i(a.key) - i(b.key);
    });
  const targets = new Map<string, Set<string>>();
  if (group.type === 'link' && group.to && group.to !== 'user')
    targets.set(group.to, new Set(rows.flatMap((r) => (r.key ? [r.key] : []))));
  const titles = await loadTitles(source, model, targets);
  const fmt = fmtOf(model, o, titles);
  const keyLabel = (key: string | null): string => {
    if (key === null) return t('dash.none', o.lang);
    if (b.by) return periodLabel(key, b.by, o.lang);
    const v = group.type === 'bool' ? key === 'true' : key;
    return formatValue(group, v, fmt) || key;
  };
  return {
    kind: 'chart',
    ...cell(b),
    label: b.label
      ? label(b.label, o.lang)
      : `${label(def.label, o.lang)} · ${label(group.label, o.lang)}`,
    chart: b.chart,
    groupLabel: label(group.label, o.lang),
    measureLabel: m.field ? `${m.fn} ${label(field.label, o.lang)}` : t('dash.count', o.lang),
    points: rows.map((r) => {
      const v = r.values[0] ?? null;
      return {
        key: r.key,
        label: keyLabel(r.key),
        value: v === null ? 0 : Number(v),
        text: v === null ? '—' : formatValue(field, v, fmt) || '0',
      };
    }),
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
): Promise<DashboardModel> {
  const readable = (object: string) => can(objectDef(model, object), o.roles, 'read');
  const one = async (b: Block): Promise<BlockModel | undefined> => {
    if (b.kind === 'section') {
      const blocks = await many(b.blocks);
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
        b.tabs.map(async (t) => ({ label: label(t.label, o.lang), blocks: await many(t.blocks) })),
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
    if (!readable(b.object)) return undefined;
    const title = b.label
      ? label(b.label, o.lang)
      : label(objectDef(model, b.object).label, o.lang);
    try {
      if (b.kind === 'kpi') return await kpi(source, model, b, o);
      if (b.kind === 'chart') return await chart(source, model, b, o);
      const query = [b.filter, `limit=${b.limit ?? 5}`].filter(Boolean).join('&');
      const list = await loadListView(source, model, b.object, query, o, b.view ?? 'list');
      return {
        kind: 'list',
        ...cell(b),
        label: title,
        list,
        href: `/${b.object}${b.filter ? `?${b.filter}` : ''}`,
      };
    } catch (e) {
      return { kind: 'error', ...cell(b), label: title, lines: errorLines(e) };
    }
  };
  const many = async (bs: Block[]): Promise<BlockModel[]> =>
    (await Promise.all(bs.map(one))).filter((b): b is BlockModel => b !== undefined);
  const blocks = await many(page.blocks);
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
    blocks,
  };
}
