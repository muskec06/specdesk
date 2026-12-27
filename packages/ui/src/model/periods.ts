// SPDX-License-Identifier: AGPL-3.0-or-later
/** Periods of the calendar as days and as query text. */
import { dayStart, type DateUnit, type ObjectDef } from '@specdesk/spec/browser';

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

/** Query params of `n` periods from the day `from` (UTC parts) on, of the zone's calendar. */
export function periodRange(
  def: ObjectDef,
  date: string,
  unit: DateUnit,
  from: Date,
  zone: string | undefined,
  n = 1,
): string {
  return dayRange(def, date, from, addPeriods(from, unit, n), zone);
}

/** Query params of the days from `from` up to, not with, `to` (UTC parts), of the zone's calendar. */
export function dayRange(
  def: ObjectDef,
  date: string,
  from: Date,
  to: Date,
  zone: string | undefined,
): string {
  const f = def.fields.find((x) => x.name === date);
  const iso = (d: Date) => {
    const day = d.toISOString().slice(0, 10);
    return f?.type === 'datetime' ? dayStart(day, zone).toISOString() : day;
  };
  return `${date}[gte]=${iso(from)}&${date}[lt]=${iso(to)}`;
}

/** List query of one group key: equality, a date range, or "no value". */
export function groupFilter(
  field: { name: string; type: string },
  by: DateUnit | undefined,
  key: string | null,
  zone?: string,
): string {
  if (key === null) return `${field.name}[null]=true`;
  if (!by) return `${field.name}=${encodeURIComponent(key)}`;
  const start = new Date(`${key}T00:00:00Z`);
  const end = addPeriods(start, by, 1);
  const iso = (d: Date) => {
    const day = d.toISOString().slice(0, 10);
    return field.type === 'datetime' ? dayStart(day, zone).toISOString() : day;
  };
  return `${field.name}[gte]=${iso(start)}&${field.name}[lt]=${iso(end)}`;
}
