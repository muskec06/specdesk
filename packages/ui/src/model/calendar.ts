// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  can,
  currentOnly,
  type CalendarViewDef,
  type ObjectDef,
  type SpecModel,
  dayStart,
  fromWallClock,
  localDate,
  wallClock,
} from '@specdesk/spec/browser';
import { t } from '../i18n-more.js';
import { label, type Lang } from '../i18n.js';
import { recordTitle } from './format.js';
import type { DataSource, DocLike } from './source.js';
import {
  fieldAt,
  findView,
  fmtOf,
  loadShown,
  objectCell,
  objectDef,
  type ViewOptions,
} from './views.js';
import { tonesOf, type StateTone } from './workflow.js';

/** `day`: the columns of `group_by` side by side. */
export type CalendarMode = 'month' | 'week' | 'day';

/** Records a calendar loads at most per range query (the API maximum page). */
export const CALENDAR_LIMIT = 500;

export interface CalendarEvent {
  id: string;
  version: number;
  href: string;
  title: string;
  /** First and last day shown (YYYY-MM-DD, on the app's calendar). */
  start: string;
  end: string;
  /** HH:MM on the app's clock for datetime fields. */
  time?: string;
  /** Value of `group_by`; empty without one. */
  group?: string;
  /** Minutes from midnight of the first day, on the app's clock; over 1440 on a later day. */
  clock?: { from: number; to: number };
  /** The end as the record has it, HH:MM, when that is less than a day later. */
  till?: string;
  /** Stored values of the date (and end) field, for moves. */
  value: string;
  endValue?: string;
  /** Index of the `color_by` option (categorical order) and its label. */
  color?: number;
  /** Meaning of the value, when its field has tones (D-203); used instead of `color`. */
  tone?: StateTone;
  colorLabel?: string;
}

export interface CalendarDay {
  date: string;
  /** Inside the month shown (month mode) — always true in week mode. */
  inRange: boolean;
  today: boolean;
  events: CalendarEvent[];
}

export interface CalendarViewModel {
  kind: 'calendar';
  object: string;
  view: string;
  title: string;
  /** Time zone of its days (D-240); unset = UTC. */
  timezone?: string;
  /** e.g. "January 2027" or "Week of Jan 11, 2027". */
  label: string;
  mode: CalendarMode;
  anchor: string;
  prev: string;
  next: string;
  field: string;
  endField?: string;
  /** Moving records is not possible: the date field is readonly/computed or no update role. */
  readonly: boolean;
  /** Has a day of columns; `columns` are there when it is shown. */
  groupBy?: string;
  columns?: { key: string; label: string }[];
  /** A week of times is drawn with its hours (faz-42/04b). */
  hours?: true;
  /** Days in display order (whole weeks, Monday first). */
  days: CalendarDay[];
  total: number;
  /** Create link for a day; absent without create permission. */
  newHref?: (date: string, group?: string) => string;
}

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const at = (s: string) => new Date(`${s}T00:00:00Z`);
export const addDays = (s: string, n: number): string => iso(new Date(at(s).getTime() + n * DAY));
/** Whole days from `a` to `b`. */
export const daysBetween = (a: string, b: string): number =>
  Math.round((at(b).getTime() - at(a).getTime()) / DAY);
/** The first of the month `n` months after that of `s`. */
export const monthsOn = (s: string, n: number): string => {
  const d = at(s);
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
};
export const monday = (s: string) => addDays(s, -((at(s).getUTCDay() + 6) % 7));

/** First and last+1 day of what a calendar shows around `anchor`. */
export function calendarRange(mode: CalendarMode, anchor: string): { start: string; end: string } {
  // A day has the people of its week as columns: who has nothing today is seen to be free.
  if (mode !== 'month') {
    const start = monday(anchor);
    return { start, end: addDays(start, 7) };
  }
  const first = `${anchor.slice(0, 7)}-01`;
  const d = at(first);
  const nextMonth = iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)));
  const start = monday(first);
  const end = addDays(monday(addDays(nextMonth, -1)), 7);
  return { start, end };
}

function calendarDef(model: SpecModel, object: string, view: string): CalendarViewDef {
  const v = findView(model, object, view);
  if (v?.type !== 'calendar') throw new Error(`${object}.${view} is not a calendar view`);
  return v;
}

/** The page state in the URL: `_at` (a day) and `_mode`; other parameters are filters. */
export function calendarState(
  query: string,
  today: string,
): { mode: CalendarMode; anchor: string } {
  const p = new URLSearchParams(query.replace(/^\?/, ''));
  const a = p.get('_at');
  return {
    mode: (['week', 'day'] as const).find((m) => m === p.get('_mode')) ?? 'month',
    anchor: a && /^\d{4}-\d{2}-\d{2}$/.test(a) ? a : today,
  };
}

/** User filters of the page (the `_` state left out). */
function userFilters(query: string): string {
  const p = new URLSearchParams(query.replace(/^\?/, ''));
  for (const k of [...p.keys()])
    if (k.startsWith('_') || ['sort', 'limit', 'offset'].includes(k)) p.delete(k);
  return p.toString();
}

/** The list queries of a calendar range (D-060). */
export function calendarQueries(
  model: SpecModel,
  object: string,
  view: string,
  query: string,
  range: { start: string; end: string },
): string[] {
  const v = calendarDef(model, object, view);
  const { filter, date_field: start, end_field: end } = v;
  return rangeQueries(objectDef(model, object), { filter, start, end }, query, range);
}

/**
 * The list queries of a range of days: records starting in it and, with an end field, records
 * that start before it and end inside or after it.
 */
export function rangeQueries(
  def: ObjectDef,
  v: { filter?: string | undefined; start: string; end?: string | undefined },
  query: string,
  range: { start: string; end: string },
): string[] {
  const typeOf = (n: string) => def.fields.find((f) => f.name === n)?.type;
  const bound = (n: string, d: string) =>
    typeOf(n) === 'datetime' ? dayStart(d, def.timezone).toISOString() : d;
  const f = v.start;
  const common = [
    currentOnly(def, [v.filter, userFilters(query)].filter(Boolean).join('&')),
  ].filter(Boolean);
  const tail = [`sort=${f}`, `limit=${CALENDAR_LIMIT}`];
  const out = [
    [
      ...common,
      `${f}[gte]=${bound(f, range.start)}`,
      `${f}[lt]=${bound(f, range.end)}`,
      ...tail,
    ].join('&'),
  ];
  if (v.end) {
    const e = v.end;
    out.push(
      [
        ...common,
        `${f}[lt]=${bound(f, range.start)}`,
        `${e}[gte]=${bound(e, range.start)}`,
        ...tail,
      ].join('&'),
    );
  }
  return out;
}

/** Loads the records of the range around the URL state and builds the calendar. */
export async function loadCalendarView(
  source: DataSource,
  model: SpecModel,
  object: string,
  view: string,
  query: string,
  o: ViewOptions,
): Promise<CalendarViewModel> {
  const today = localDate(o.now ?? new Date(), model.app.timezone);
  const { show = [], group_by } = calendarDef(model, object, view);
  const state = calendarState(query, today);
  const { anchor } = state;
  const mode = state.mode === 'day' && !group_by ? 'week' : state.mode;
  const range = calendarRange(mode, anchor);
  const pages = await Promise.all(
    calendarQueries(model, object, view, query, range).map((q) => source.list(object, q)),
  );
  const seen = new Set<string>();
  const docs = pages.flatMap((p) => p.rows).filter((d) => !seen.has(d.id) && !!seen.add(d.id));
  const def = objectDef(model, object);
  const names = mode === 'day' ? [...show, group_by!] : show;
  const { rows, titles } = await loadShown(source, model, def, docs, names);
  return calendarView(model, object, view, { mode, anchor, today, range }, rows, o, titles);
}

/** A stored value as its day and hour here; dates have no hour. */
const local = (x: unknown, zone: string | undefined): string | undefined =>
  typeof x !== 'string' || x.length < 10
    ? undefined
    : x.length === 10
      ? x
      : wallClock(new Date(x), zone).toISOString();
export const dayOf = (x: unknown, zone: string | undefined): string | undefined =>
  local(x, zone)?.slice(0, 10);

/** A stored date moved by whole days; a datetime keeps its time of day. */
export function shiftDays(v: string, n: number, zone: string | undefined): string {
  if (v.length === 10) return addDays(v, n);
  const wall = wallClock(new Date(v), zone).getTime() + n * DAY;
  return fromWallClock(new Date(wall), zone).toISOString();
}

/** A record on its days; nothing without a start. */
export function toEvent(
  def: ObjectDef,
  d: DocLike,
  v: { start: string; end?: string | undefined; colorBy?: string | undefined },
  lang: Lang,
  zone: string | undefined,
): CalendarEvent | undefined {
  const start = dayOf(d[v.start], zone);
  if (!start) return undefined;
  const endRaw = v.end ? dayOf(d[v.end], zone) : undefined;
  const ev: CalendarEvent = {
    id: d.id,
    version: d.version,
    href: `/${def.name}/${d.id}`,
    title: recordTitle(def, d),
    start,
    end: endRaw && endRaw > start ? endRaw : start,
    value: String(d[v.start]),
  };
  if (v.end && typeof d[v.end] === 'string') ev.endValue = d[v.end] as string;
  if (def.fields.find((f) => f.name === v.start)?.type === 'datetime') {
    ev.time = local(d[v.start], zone)!.slice(11, 16);
    const from = minutes(ev.time);
    // Without an end, or with one that is a day only, it takes half an hour to be seen.
    const till = v.end ? local(d[v.end], zone) : undefined;
    const to =
      till && till.length > 10
        ? daysBetween(start, till.slice(0, 10)) * 1440 + minutes(till.slice(11, 16))
        : 0;
    if (to > from ? to - from < 1440 : to > 0 && to !== from) ev.till = clockText(to % 1440);
    ev.clock = { from, to: to > from ? to : from + 30 };
  }
  const color = v.colorBy ? def.fields.find((f) => f.name === v.colorBy) : undefined;
  const ci = color?.options?.findIndex((x) => x.value === d[color.name]) ?? -1;
  if (color && ci >= 0) {
    const tone = tonesOf(def, color.name)?.[color.options![ci]!.value];
    if (tone) ev.tone = tone;
    else ev.color = ci;
    ev.colorLabel = label(color.options![ci]!.label, lang);
  }
  return ev;
}

const minutes = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clockText = (m: number): string =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** `09:00–09:45`: the end only when the record says one. */
export const eventTime = (e: CalendarEvent): string | undefined =>
  e.till ? `${e.time}–${e.till}` : e.time;

/** An entry between two minutes of one day; those at the same time stand side by side in lanes. */
export interface HourBlock {
  event: CalendarEvent;
  from: number;
  to: number;
  lane: number;
  lanes: number;
}

/**
 * The entries of a day by their hours: what goes on over midnight has a part on each day, what
 * takes a day or more stands above the hours. `startOf`: where an entry being moved is now.
 */
export function hourDay(
  events: readonly CalendarEvent[],
  date: string,
  startOf: (e: CalendarEvent) => string = (e) => e.start,
): { allDay: CalendarEvent[]; blocks: HourBlock[] } {
  const allDay: CalendarEvent[] = [];
  const blocks: HourBlock[] = [];
  for (const event of events) {
    const { clock } = event;
    if (!clock || clock.to - clock.from >= 1440) {
      allDay.push(event);
      continue;
    }
    const off = daysBetween(startOf(event), date) * 1440;
    const from = Math.max(0, clock.from - off);
    const to = Math.min(1440, clock.to - off);
    // One that ends at midnight is not on the day after.
    if (from < to) blocks.push({ event, from, to, lane: 0, lanes: 1 });
  }
  blocks.sort((a, b) => a.from - b.from || b.to - a.to);
  let group: HourBlock[] = [];
  let ends: number[] = [];
  const close = () => {
    for (const b of group) b.lanes = ends.length;
    group = [];
    ends = [];
  };
  for (const b of blocks) {
    if (ends.every((e) => e <= b.from)) close();
    const free = ends.findIndex((e) => e <= b.from);
    b.lane = free < 0 ? ends.length : free;
    ends[b.lane] = b.to;
    group.push(b);
  }
  close();
  return { allDay, blocks };
}

/** The hours a week shows: a working day, and more when something is earlier or later. */
export function hourSpan(blocks: readonly HourBlock[]): { from: number; to: number } {
  return {
    from: Math.min(8, ...blocks.map((b) => Math.floor(b.from / 60))),
    to: Math.max(18, ...blocks.map((b) => Math.ceil(b.to / 60))),
  };
}

/** Calendar screen data from loaded records. */
export function calendarView(
  model: SpecModel,
  object: string,
  view: string,
  s: { mode: CalendarMode; anchor: string; today: string; range: { start: string; end: string } },
  docs: DocLike[],
  o: ViewOptions,
  titles: Map<string, string> = new Map(),
): CalendarViewModel {
  const v = calendarDef(model, object, view);
  const def = objectDef(model, object);
  const field = def.fields.find((f) => f.name === v.date_field)!;
  const zone = model.app.timezone;
  const fields = { start: v.date_field, end: v.end_field, colorBy: v.color_by };
  const shown = (v.show ?? []).map((n) => fieldAt(model, def, n, o.lang));
  const words = fmtOf(model, o, titles);
  const events = docs.flatMap((d) => {
    const ev = toEvent(def, d, fields, o.lang, zone);
    if (!ev) return [];
    const said = shown.map((f) => objectCell(def, f, d[f.name], words, d).text).filter(Boolean);
    if (v.group_by) ev.group = String(d[v.group_by] ?? '');
    return [said.length ? { ...ev, title: said.join(' · ') } : ev];
  });
  const days: CalendarDay[] = [];
  const month = s.anchor.slice(0, 7);
  const one = s.mode === 'day';
  const [from, end] = one ? [s.anchor, addDays(s.anchor, 1)] : [s.range.start, s.range.end];
  for (let d = from; d < end; d = addDays(d, 1))
    days.push({
      date: d,
      inRange: s.mode !== 'month' || d.slice(0, 7) === month,
      today: d === s.today,
      events: events.filter((e) => e.start <= d && d <= e.end),
    });
  const fmt = (opts: Intl.DateTimeFormatOptions, d: string) =>
    new Intl.DateTimeFormat(o.lang === 'tr' ? 'tr-TR' : 'en-US', {
      timeZone: 'UTC',
      ...opts,
    }).format(at(d));
  const step = (n: number) => {
    if (s.mode !== 'month') return addDays(s.anchor, (one ? 1 : 7) * n);
    return monthsOn(s.anchor, n);
  };
  const vm: CalendarViewModel = {
    kind: 'calendar',
    object,
    view,
    title: label(v.label, o.lang),
    label:
      s.mode === 'week'
        ? t('dash.week', o.lang, {
            day: fmt({ month: 'short', day: 'numeric', year: 'numeric' }, s.range.start),
          })
        : one
          ? fmt({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }, s.anchor)
          : fmt({ month: 'long', year: 'numeric' }, `${month}-01`),
    mode: s.mode,
    anchor: s.anchor,
    prev: step(-1),
    next: step(1),
    field: v.date_field,
    // Moving goes by days: a day of columns has nowhere to move to.
    readonly: one || field.readonly || field.computed !== undefined || !can(def, o.roles, 'update'),
    days,
    total: one ? days[0]!.events.length : events.length,
  };
  const by = def.fields.find((f) => f.name === v.group_by);
  if (by) vm.groupBy = by.name;
  if (by && one) {
    const used = new Set(events.map((e) => e.group!));
    // Options in their order, all of them; linked records by name, those of the week.
    const keys = by.options
      ? by.options.map((x) => ({ key: x.value, label: label(x.label, o.lang) }))
      : [...used]
          .filter(Boolean)
          .map((key) => ({ key, label: titles.get(`${by.to}:${key}`) ?? key }))
          .sort((a, b) => a.label.localeCompare(b.label, o.lang));
    const none = t('gantt.noGroup', o.lang, { field: label(by.label, o.lang) });
    vm.columns = [...keys, ...(used.has('') || !keys.length ? [{ key: '', label: none }] : [])];
  }
  if (zone) vm.timezone = zone;
  if (s.mode !== 'month' && field.type === 'datetime') vm.hours = true;
  if (v.end_field) vm.endField = v.end_field;
  if (can(def, o.roles, 'create'))
    vm.newHref = (date, group) =>
      `/${object}/new?${v.date_field}=${field.type === 'datetime' ? `${date}T09:00` : date}` +
      (group ? `&${v.group_by!}=${encodeURIComponent(group)}` : '');
  return vm;
}

/**
 * Moves a record by whole days: a PATCH of the date field (and the end field by the same
 * amount) with the record's version. Datetimes keep their time of day.
 */
export async function reschedule(
  source: DataSource,
  vm: CalendarViewModel,
  ev: Pick<CalendarEvent, 'id' | 'version' | 'start' | 'value' | 'endValue'>,
  to: string,
): Promise<DocLike> {
  const delta = daysBetween(ev.start, to);
  const shift = (v: string) => shiftDays(v, delta, vm.timezone);
  const patch: Record<string, unknown> & { version: number } = {
    version: ev.version,
    [vm.field]: shift(ev.value),
  };
  if (vm.endField && ev.endValue) patch[vm.endField] = shift(ev.endValue);
  return source.update(vm.object, ev.id, patch);
}
