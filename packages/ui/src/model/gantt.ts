// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records with a start and an end on one time line (faz-22/05). */
import {
  can,
  fromWallClock,
  localDate,
  type Field,
  type GanttViewDef,
  type SpecModel,
} from '@specdesk/spec/browser';
import { t } from '../i18n-more.js';
import { label } from '../i18n.js';
import {
  addDays,
  dayOf,
  daysBetween,
  monday,
  monthsOn,
  rangeQueries,
  shiftDays,
  toEvent,
  type CalendarEvent,
} from './calendar.js';
import type { DataSource, DocLike } from './source.js';
import { findView, linkTargets, loadTitles, objectDef, type ViewOptions } from './views.js';

export type GanttScale = 'day' | 'week' | 'month';
export const GANTT_SCALES: readonly GanttScale[] = ['day', 'week', 'month'];
/** Width of one day in pixels. */
export const DAY_PX: Record<GanttScale, number> = { day: 36, week: 10, month: 3 };

/** A record on the line; `endValue` is unset while the record has no end: it takes one day. */
export type GanttBar = CalendarEvent;

export interface GanttGroup {
  /** Unset without `group_by`. */
  label?: string;
  bars: GanttBar[];
}

export interface GanttViewModel {
  kind: 'gantt';
  object: string;
  view: string;
  title: string;
  timezone?: string;
  /** The range shown, in words. */
  label: string;
  scale: GanttScale;
  /** First day shown and the day after the last one. */
  from: string;
  to: string;
  anchor: string;
  today: string;
  prev: string;
  next: string;
  start: string;
  end: string;
  groupBy?: string;
  /** Whether the bar moves as a whole, and whether each of its ends may be drawn. */
  moves: { bar: boolean; start: boolean; end: boolean };
  /** A computed end follows its start by itself and is not sent. */
  endFollows: boolean;
  groups: GanttGroup[];
  shown: number;
  /** Records of the range, more than `shown` when the page limit cut them. */
  total: number;
}

/** What each scale shows around a day: a part before it, so that running work is seen. */
export function ganttRange(scale: GanttScale, anchor: string): { start: string; end: string } {
  if (scale === 'month') {
    const start = monthsOn(anchor, -2);
    return { start, end: monthsOn(start, 18) };
  }
  const start = addDays(monday(anchor), scale === 'day' ? -7 : -28);
  return { start, end: addDays(start, scale === 'day' ? 42 : 182) };
}

/** The page state in the URL: `_at` (a day) and `_scale`; other parameters are filters. */
export function ganttState(query: string, today: string): { scale: GanttScale; anchor: string } {
  const p = new URLSearchParams(query.replace(/^\?/, ''));
  const [a, s] = [p.get('_at'), p.get('_scale') as GanttScale];
  return {
    scale: GANTT_SCALES.includes(s) ? s : 'week',
    anchor: a && /^\d{4}-\d{2}-\d{2}$/.test(a) ? a : today,
  };
}

function ganttDef(model: SpecModel, object: string, view: string): GanttViewDef {
  const v = findView(model, object, view);
  if (v?.type !== 'gantt') throw new Error(`${object}.${view} is not a gantt view`);
  return v;
}

export async function loadGanttView(
  source: DataSource,
  model: SpecModel,
  object: string,
  view: string,
  query: string,
  o: ViewOptions,
): Promise<GanttViewModel> {
  const v = ganttDef(model, object, view);
  const def = objectDef(model, object);
  const today = localDate(o.now ?? new Date(), model.app.timezone);
  const s = { ...ganttState(query, today), today };
  const pages = await Promise.all(
    rangeQueries(def, v, query, ganttRange(s.scale, s.anchor)).map((q) => source.list(object, q)),
  );
  // No record is in both: one starts in the range, the other before it.
  const docs = pages.flatMap((p) => p.rows);
  const group = def.fields.find((f) => f.name === v.group_by);
  const titles = await loadTitles(
    source,
    model,
    linkTargets(def, docs, group?.type === 'link' ? [group] : []),
  );
  const total = pages.reduce((n, p) => n + p.total, 0);
  return ganttView(model, object, view, s, docs, o, titles, total);
}

const fixed = (f: Field) => f.readonly || f.computed !== undefined;

export function ganttView(
  model: SpecModel,
  object: string,
  view: string,
  s: { scale: GanttScale; anchor: string; today: string },
  docs: DocLike[],
  o: ViewOptions,
  titles: Map<string, string> = new Map(),
  total = docs.length,
): GanttViewModel {
  const v = ganttDef(model, object, view);
  const def = objectDef(model, object);
  const fieldOf = (n: string) => def.fields.find((f) => f.name === n)!;
  const zone = model.app.timezone;
  const range = ganttRange(s.scale, s.anchor);

  const groupField = v.group_by ? fieldOf(v.group_by) : undefined;
  const groups = new Map<string, GanttBar[]>();
  let shown = 0;
  const bars = docs
    .flatMap((d) => {
      const bar = toEvent(
        def,
        d,
        { start: v.start, end: v.end, colorBy: v.color_by },
        o.lang,
        zone,
      );
      return bar ? [{ bar, group: groupField ? String(d[groupField.name] ?? '') : '' }] : [];
    })
    .sort(
      (a, b) =>
        a.bar.start.localeCompare(b.bar.start) ||
        a.bar.end.localeCompare(b.bar.end) ||
        a.bar.title.localeCompare(b.bar.title, o.lang),
    );
  for (const { bar, group } of bars) {
    groups.set(group, [...(groups.get(group) ?? []), bar]);
    shown++;
  }
  const options = groupField?.options ?? [];
  const nameOf = (key: string): string => {
    if (!key) return t('gantt.noGroup', o.lang, { field: label(groupField!.label, o.lang) });
    const option = options.find((x) => x.value === key);
    return option ? label(option.label, o.lang) : (titles.get(`${groupField!.to}:${key}`) ?? key);
  };
  /** Options in their order, links by name; records without a value come last. */
  const rank = (key: string) =>
    key ? options.findIndex((x) => x.value === key) : Number.MAX_SAFE_INTEGER;
  const sorted = [...groups]
    .map(([key, list]) => ({ key, label: groupField ? nameOf(key) : '', bars: list }))
    .sort((a, b) => rank(a.key) - rank(b.key) || a.label.localeCompare(b.label, o.lang));

  const step = (n: number) =>
    s.scale === 'month'
      ? monthsOn(s.anchor, 12 * n)
      : addDays(s.anchor, n * (s.scale === 'day' ? 28 : 91));
  const month = (d: string) =>
    new Intl.DateTimeFormat(o.lang === 'tr' ? 'tr-TR' : 'en-US', {
      timeZone: 'UTC',
      month: 'short',
      year: 'numeric',
    }).format(new Date(`${d}T00:00:00Z`));
  const [first, last] = [month(range.start), month(addDays(range.end, -1))];
  const update = can(def, o.roles, 'update');
  const [start, end] = [fieldOf(v.start), fieldOf(v.end)];
  const endFollows = end.computed !== undefined;
  return {
    kind: 'gantt',
    object,
    view,
    title: label(v.label, o.lang),
    ...(zone ? { timezone: zone } : {}),
    label: first === last ? first : `${first} – ${last}`,
    scale: s.scale,
    from: range.start,
    to: range.end,
    anchor: s.anchor,
    today: s.today,
    prev: step(-1),
    next: step(1),
    start: v.start,
    end: v.end,
    ...(v.group_by ? { groupBy: v.group_by } : {}),
    moves: {
      bar: update && !fixed(start) && (endFollows || !fixed(end)),
      start: update && !fixed(start) && !endFollows,
      end: update && !fixed(end),
    },
    endFollows,
    groups: sorted.map((g) => ({ ...(groupField ? { label: g.label } : {}), bars: g.bars })),
    shown,
    total,
  };
}

export interface GanttColumn {
  day: string;
  days: number;
  label: string;
  /** Saturday or Sunday, in the day scale. */
  rest: boolean;
}

/** The two rows above the bars: months or years, and under them days, weeks or months. */
export function ganttColumns(
  vm: Pick<GanttViewModel, 'scale' | 'from' | 'to'>,
  lang: ViewOptions['lang'],
): { bands: GanttColumn[]; columns: GanttColumn[] } {
  const text = (day: string, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-US', { timeZone: 'UTC', ...opts }).format(
      new Date(`${day}T00:00:00Z`),
    );
  const cut = (
    next: (day: string) => string,
    name: Intl.DateTimeFormatOptions,
    weekend = false,
  ): GanttColumn[] => {
    const out: GanttColumn[] = [];
    for (let day = vm.from; day < vm.to;) {
      const to = next(day) < vm.to ? next(day) : vm.to;
      const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
      out.push({
        day,
        days: daysBetween(day, to),
        label: text(day, name),
        rest: weekend && weekday % 6 === 0,
      });
      day = to;
    }
    return out;
  };
  if (vm.scale === 'month')
    return {
      bands: cut((d) => `${Number(d.slice(0, 4)) + 1}-01-01`, { year: 'numeric' }),
      columns: cut((d) => monthsOn(d, 1), { month: 'short' }),
    };
  const bands = cut((d) => monthsOn(d, 1), { month: 'long', year: 'numeric' });
  return {
    bands,
    columns:
      vm.scale === 'week'
        ? cut((d) => addDays(d, 7), { month: 'short', day: 'numeric' })
        : cut((d) => addDays(d, 1), { day: 'numeric' }, true),
  };
}

/** Which part of a bar is drawn: the whole of it or one end. */
export type GanttPart = 'bar' | 'start' | 'end';

/** Where a bar lies after `part` moved `days`; an end stays on its side of the other. */
export function movedBar(
  bar: Pick<GanttBar, 'start' | 'end'>,
  part: GanttPart,
  days: number,
): { start: string; end: string } {
  const start = part === 'end' ? bar.start : addDays(bar.start, days);
  const end = part === 'start' ? bar.end : addDays(bar.end, days);
  if (part === 'start') return { start: start < end ? start : end, end };
  return { start, end: end > start ? end : start };
}

/**
 * Saves new days of a bar with the version it was read at: times of day stay, and only what
 * changed is sent. Without an end, drawing the end sets it, at the start's time of day.
 */
export async function saveBar(
  source: DataSource,
  vm: Pick<GanttViewModel, 'object' | 'start' | 'end' | 'endFollows' | 'timezone'>,
  bar: GanttBar,
  to: { start: string; end: string },
  model: SpecModel,
): Promise<DocLike> {
  const patch: Record<string, unknown> & { version: number } = { version: bar.version };
  if (to.start !== bar.start)
    patch[vm.start] = shiftDays(bar.value, daysBetween(bar.start, to.start), vm.timezone);
  if (!vm.endFollows) {
    if (bar.endValue) {
      // An end before the start is drawn on it; it moves from where it really is.
      const n = daysBetween(bar.end, to.end);
      if (n) patch[vm.end] = shiftDays(bar.endValue, n, vm.timezone);
    } else if (daysBetween(to.start, to.end) > 0) {
      const at = shiftDays(bar.value, daysBetween(bar.start, to.end), vm.timezone);
      const timed = (n: string) =>
        objectDef(model, vm.object).fields.find((f) => f.name === n)?.type === 'datetime';
      if (!timed(vm.end)) patch[vm.end] = dayOf(at, vm.timezone);
      else
        patch[vm.end] = timed(vm.start)
          ? at
          : fromWallClock(new Date(`${at}T00:00:00Z`), vm.timezone).toISOString();
    }
  }
  return source.update(vm.object, bar.id, patch);
}
