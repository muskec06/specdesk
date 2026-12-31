// SPDX-License-Identifier: AGPL-3.0-or-later
import { daysBetween, isDay, shiftDate, shiftMonths } from '@specdesk/spec';
import type { DayTools } from './types.js';

/** What a date field holds. The day of a time depends on the clock of the app: a formula knows it. */
function day(v: string): string {
  // Date.parse takes 30 February for 2 March.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !isDay(v))
    throw new Error(`'${String(v)}' is not a day like 2026-01-31`);
  return v;
}
function whole(n: number): number {
  if (n === null || String(n).trim() === '' || !Number.isFinite(Number(n)))
    throw new Error(`'${String(n)}' is not a number of days`);
  return Math.trunc(Number(n));
}

function within(d: () => string): string {
  let out = '';
  try {
    out = d();
  } catch {
    // So far away that it is no time any more.
  }
  if (!isDay(out)) throw new Error('that day is not between the years 1 and 9999');
  return out;
}

export const dayTools: DayTools = {
  addDays: (d, n) => {
    const [from, by] = [day(d), whole(n)];
    return within(() => shiftDate(from, by));
  },
  addMonths: (d, n) => {
    const [from, by] = [day(d), whole(n)];
    return within(() => shiftMonths(from, by));
  },
  daysBetween: (from, to) => daysBetween(day(from), day(to)),
};
