// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `running` and `before: year` (D-296): the year so far, beside the same days a year before.
 * Days are UTC midnights that stand for days of the app's calendar; ends are not included.
 */
import type { DatePart, DateUnit, ReportMeasure } from './model.js';

/** A part of a date that comes again, not a period with a first day (D-320). */
export const isDatePart = (by: string | undefined): by is DatePart =>
  by === 'weekday' || by === 'hour';

/** First day of the period that holds `d`, both by their UTC parts; weeks start on Monday. */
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

export interface Stretch {
  from: Date;
  to: Date;
  /** What is counted ends here: the day after today, while the stretch is still going on. */
  until: Date;
}

export const yearStart = (d: Date): Date => periodStart(d, 'year');
/**
 * The same day a year before. An end moves the same way, so 29 February counts with the 28th:
 * up to the 28th means up to 1 March, not included, in both years.
 */
export const yearBefore = (d: Date): Date => addPeriods(d, 'year', -1);

/** The days of the chosen period, else of the year `today` is in. */
export function stretchOf(
  today: Date,
  chosen: { unit: DateUnit; n: number; start: Date } | undefined,
  unit: DateUnit = 'year',
): Stretch {
  const day = periodStart(today, 'day');
  const from = chosen?.start ?? periodStart(day, unit);
  const to = addPeriods(from, chosen?.unit ?? unit, chosen?.n ?? 1);
  return { from, to, until: untilOf(from, to, day) };
}

/** Where counting ends: the day after `day`, while it is between the two. */
export function untilOf(from: Date, to: Date, day: Date): Date {
  const next = addPeriods(day, 'day', 1);
  return next > from && next < to ? next : to;
}

/** First days of the periods that hold the days from `from` up to `to`. */
export function periodsOf(from: Date, to: Date, unit: DateUnit): Date[] {
  const out: Date[] = [];
  for (let d = periodStart(from, unit); d < to; d = addPeriods(d, unit, 1)) out.push(d);
  return out;
}

/** Each value added to the ones before it in the same year. */
export function runUp(starts: readonly Date[], values: readonly (number | null)[]): number[] {
  let sum = 0;
  return starts.map((d, i) => {
    if (i && d.getUTCFullYear() !== starts[i - 1]!.getUTCFullYear()) sum = 0;
    return (sum += values[i] ?? 0);
  });
}

/** Percent of a change; none from nothing. */
export const changeOf = (now: number | null, before: number | null): number | undefined =>
  now === null || before === null || before === 0
    ? undefined
    : Math.round(((now - before) / Math.abs(before)) * 100);

/** A column of a report: a measure, or what `before: year` puts beside it. */
export interface ReportColumn extends ReportMeasure {
  /** The value a year before, or the change from it in percent. */
  part?: 'before' | 'change';
}

/** The columns of a report's measures, as its values come: with `before`, three for one. */
export const reportColumns = (measures: readonly ReportMeasure[]): ReportColumn[] =>
  measures.flatMap((m): ReportColumn[] =>
    m.before ? [m, { ...m, part: 'before' }, { ...m, part: 'change' }] : [m],
  );

/** The group of a report that `running` and `before` go along, by its place; -1: none. */
export const yearGroup = (groups: readonly { field: string; by?: string }[]): number =>
  groups.findIndex((g) => (g.by === 'month' || g.by === 'quarter') && !/[.|]/.test(g.field));
