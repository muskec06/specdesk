// SPDX-License-Identifier: AGPL-3.0-or-later
import { daysBetween, shiftDate, shiftMonths } from '@specdesk/spec';
import type { DayTools } from './types.js';

/** What a date field holds. The day of a time depends on the clock of the app: a formula knows it. */
function day(v: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)))
    throw new Error(`'${String(v)}' is not a day like 2026-01-31`);
  return v;
}
function whole(n: number): number {
  if (!Number.isFinite(Number(n))) throw new Error(`'${String(n)}' is not a number of days`);
  return Math.trunc(Number(n));
}

export const dayTools: DayTools = {
  addDays: (d, n) => shiftDate(day(d), whole(n)),
  addMonths: (d, n) => shiftMonths(day(d), whole(n)),
  daysBetween: (from, to) => daysBetween(day(from), day(to)),
};
