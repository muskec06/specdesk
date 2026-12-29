// SPDX-License-Identifier: AGPL-3.0-or-later
/** Periods of the calendar as days and as query text. */
import {
  addPeriods,
  dayStart,
  isDatePart,
  type DatePart,
  type DateUnit,
  type ObjectDef,
} from '@specdesk/spec/browser';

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

/** List query of one group key: equality, a date range, a part of a date, or "no value". */
export function groupFilter(
  field: { name: string; type: string },
  by: DateUnit | DatePart | undefined,
  key: string | null,
  zone?: string,
): string {
  if (key === null) return `${field.name}[null]=true`;
  if (!by) return `${field.name}=${encodeURIComponent(key)}`;
  if (isDatePart(by)) return `${field.name}[${by}]=${key}`;
  const start = new Date(`${key}T00:00:00Z`);
  const end = addPeriods(start, by, 1);
  const iso = (d: Date) => {
    const day = d.toISOString().slice(0, 10);
    return field.type === 'datetime' ? dayStart(day, zone).toISOString() : day;
  };
  return `${field.name}[gte]=${iso(start)}&${field.name}[lt]=${iso(end)}`;
}
