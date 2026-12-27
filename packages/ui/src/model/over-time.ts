// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `running` and `before: year` (D-296): the year so far, beside the same days a year before.
 * Days are UTC midnights that stand for days of the app's calendar; ends are not included.
 */
import type { DateUnit } from '@specdesk/spec/browser';
import { addPeriods, periodStart } from './periods.js';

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
  const next = addPeriods(day, 'day', 1);
  return { from, to, until: next > from && next < to ? next : to };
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
