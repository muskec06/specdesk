// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  can,
  type CalendarViewDef,
  type SpecModel,
  dayStart,
  fromWallClock,
  localDate,
  wallClock,
} from '@specdesk/spec/browser';
import { label, t } from '../i18n.js';
import { recordTitle } from './format.js';
import type { DataSource, DocLike } from './source.js';
import { findView, objectDef, type ViewOptions } from './views.js';
import { tonesOf, type StateTone } from './workflow.js';

export type CalendarMode = 'month' | 'week';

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
  /** Days in display order (whole weeks, Monday first). */
  days: CalendarDay[];
  total: number;
  /** Create link for a day; absent without create permission. */
  newHref?: (date: string) => string;
}

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const at = (s: string) => new Date(`${s}T00:00:00Z`);
export const addDays = (s: string, n: number): string => iso(new Date(at(s).getTime() + n * DAY));
const monday = (s: string) => addDays(s, -((at(s).getUTCDay() + 6) % 7));

/** First and last+1 day of what a calendar shows around `anchor`. */
export function calendarRange(mode: CalendarMode, anchor: string): { start: string; end: string } {
  if (mode === 'week') {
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
    mode: p.get('_mode') === 'week' ? 'week' : 'month',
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

/**
 * The list queries of a calendar range (D-060): records starting in the range and, with
 * an end field, records that start before it and end inside or after its start.
 */
export function calendarQueries(
  model: SpecModel,
  object: string,
  view: string,
  query: string,
  range: { start: string; end: string },
): string[] {
  const v = calendarDef(model, object, view);
  const def = objectDef(model, object);
  const typeOf = (n: string) => def.fields.find((f) => f.name === n)?.type;
  const bound = (n: string, d: string) =>
    typeOf(n) === 'datetime' ? dayStart(d, def.timezone).toISOString() : d;
  const f = v.date_field;
  const common = [v.filter, userFilters(query)].filter(Boolean);
  const tail = [`sort=${f}`, `limit=${CALENDAR_LIMIT}`];
  const out = [
    [
      ...common,
      `${f}[gte]=${bound(f, range.start)}`,
      `${f}[lt]=${bound(f, range.end)}`,
      ...tail,
    ].join('&'),
  ];
  if (v.end_field) {
    const e = v.end_field;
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
  const { mode, anchor } = calendarState(query, today);
  const range = calendarRange(mode, anchor);
  const pages = await Promise.all(
    calendarQueries(model, object, view, query, range).map((q) => source.list(object, q)),
  );
  const seen = new Set<string>();
  const docs = pages.flatMap((p) => p.rows).filter((d) => !seen.has(d.id) && !!seen.add(d.id));
  return calendarView(model, object, view, { mode, anchor, today, range }, docs, o);
}

/** Calendar screen data from loaded records. */
export function calendarView(
  model: SpecModel,
  object: string,
  view: string,
  s: { mode: CalendarMode; anchor: string; today: string; range: { start: string; end: string } },
  docs: DocLike[],
  o: ViewOptions,
): CalendarViewModel {
  const v = calendarDef(model, object, view);
  const def = objectDef(model, object);
  const field = def.fields.find((f) => f.name === v.date_field)!;
  const colorField = v.color_by ? def.fields.find((f) => f.name === v.color_by) : undefined;
  const zone = model.app.timezone;
  /** A stored value as its day and hour here; dates have no hour. */
  const local = (x: unknown): string | undefined =>
    typeof x !== 'string' || x.length < 10
      ? undefined
      : x.length === 10
        ? x
        : wallClock(new Date(x), zone).toISOString();
  const day = (x: unknown) => local(x)?.slice(0, 10);
  const events: CalendarEvent[] = [];
  for (const d of docs) {
    const start = day(d[v.date_field]);
    if (!start) continue;
    const endRaw = v.end_field ? day(d[v.end_field]) : undefined;
    const ev: CalendarEvent = {
      id: d.id,
      version: d.version,
      href: `/${object}/${d.id}`,
      title: recordTitle(def, d),
      start,
      end: endRaw && endRaw > start ? endRaw : start,
      value: String(d[v.date_field]),
    };
    if (v.end_field && typeof d[v.end_field] === 'string') ev.endValue = d[v.end_field] as string;
    if (field.type === 'datetime') ev.time = local(d[v.date_field])!.slice(11, 16);
    const cv = colorField ? d[colorField.name] : undefined;
    const ci = colorField?.options?.findIndex((x) => x.value === cv) ?? -1;
    if (colorField && ci >= 0) {
      const tone = tonesOf(def, colorField.name)?.[colorField.options![ci]!.value];
      if (tone) ev.tone = tone;
      else ev.color = ci;
      ev.colorLabel = label(colorField.options![ci]!.label, o.lang);
    }
    events.push(ev);
  }
  const days: CalendarDay[] = [];
  const month = s.anchor.slice(0, 7);
  for (let d = s.range.start; d < s.range.end; d = addDays(d, 1))
    days.push({
      date: d,
      inRange: s.mode === 'week' || d.slice(0, 7) === month,
      today: d === s.today,
      events: events.filter((e) => e.start <= d && d <= e.end),
    });
  const fmt = (opts: Intl.DateTimeFormatOptions, d: string) =>
    new Intl.DateTimeFormat(o.lang === 'tr' ? 'tr-TR' : 'en-US', {
      timeZone: 'UTC',
      ...opts,
    }).format(at(d));
  const step = (n: number) => {
    if (s.mode === 'week') return addDays(s.anchor, 7 * n);
    const a = at(`${month}-01`);
    return iso(new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + n, 1)));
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
        : fmt({ month: 'long', year: 'numeric' }, `${month}-01`),
    mode: s.mode,
    anchor: s.anchor,
    prev: step(-1),
    next: step(1),
    field: v.date_field,
    readonly: field.readonly || field.computed !== undefined || !can(def, o.roles, 'update'),
    days,
    total: events.length,
  };
  if (zone) vm.timezone = zone;
  if (v.end_field) vm.endField = v.end_field;
  if (can(def, o.roles, 'create'))
    vm.newHref = (date) =>
      `/${object}/new?${v.date_field}=${field.type === 'datetime' ? `${date}T09:00` : date}`;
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
  const delta = Math.round((at(to).getTime() - at(ev.start).getTime()) / DAY);
  const shift = (v: string) => {
    if (v.length === 10) return addDays(v, delta);
    const wall = wallClock(new Date(v), vm.timezone).getTime() + delta * DAY;
    return fromWallClock(new Date(wall), vm.timezone).toISOString();
  };
  const patch: Record<string, unknown> & { version: number } = {
    version: ev.version,
    [vm.field]: shift(ev.value),
  };
  if (vm.endField && ev.endValue) patch[vm.endField] = shift(ev.endValue);
  return source.update(vm.object, ev.id, patch);
}
