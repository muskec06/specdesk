// SPDX-License-Identifier: AGPL-3.0-or-later
/** Copies of a record: by a person (D-223) and on a rhythm (D-249). */
import { bareDoc } from './compute.js';
import type { Field, ObjectDef } from './model.js';
import { fromWallClock, wallClock } from './zone.js';

const isEmpty = (v: unknown): boolean =>
  v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

/** How a copy made on a rhythm differs from one a person makes. */
export interface CopyMove {
  /** The day of the copy: what defaults to today says this. */
  day: string;
  /** Moves the other dates of the record (YYYY-MM-DD) along. */
  date: (date: string) => string;
  /** Fields that start empty. */
  skip: readonly string[];
}

/**
 * The values a copy of `doc` starts with (D-223): what a person could have typed here. Left out
 * are readonly and computed fields, the workflow state, files and unique values; a date that
 * defaults to today or now starts again, and what is worked out is worked out again. `def` is the object as the caller's roles see it, so
 * fields they may not read or write are not copied either. `left`: the unique and file fields
 * that had a value, and those with `copy: false`.
 */
export function copyValues(
  def: ObjectDef,
  doc: Record<string, unknown>,
  move?: CopyMove,
): { values: Record<string, unknown>; left: Field[] } {
  const left: Field[] = [];
  const moved = (f: Field, v: unknown): unknown => {
    if (!move || typeof v !== 'string') return v;
    if (f.type === 'date') return move.date(v.slice(0, 10));
    if (f.type !== 'datetime') return v;
    // The same time of the clock on the other day.
    const wall = wallClock(new Date(v), def.timezone).toISOString();
    const at = new Date(`${move.date(wall.slice(0, 10))}${wall.slice(10)}`);
    return fromWallClock(at, def.timezone).toISOString();
  };
  const take = (fields: readonly Field[], from: Record<string, unknown>, top: boolean) => {
    const values: Record<string, unknown> = {};
    for (const f of fields) {
      const v = from[f.name];
      if (f.hidden || f.readonly || f.computed !== undefined) continue;
      if (f.name === def.workflow?.field || (top && move?.skip.includes(f.name))) continue;
      if (f.type === 'date' && f.default === 'today') {
        if (move) values[f.name] = move.day;
        continue;
      }
      if (isEmpty(v) || (f.type === 'datetime' && f.default === 'now')) continue;
      // Nobody is there to fill in a record that comes back by itself: it takes what it must have.
      const own = f.copy === false && !(move && f.required);
      if (f.unique || f.type === 'attachment' || own) {
        if (!left.includes(f)) left.push(f);
      } else
        // New rows: without their ids the server stores them as rows of the copy.
        values[f.name] =
          f.type === 'table'
            ? (v as Record<string, unknown>[]).map((r) => take(f.fields ?? [], r, false))
            : moved(f, v);
    }
    return values;
  };
  return { values: take(def.fields, bareDoc(def, doc), true), left };
}

/**
 * What a corrected record takes over (D-250): everything people or hooks wrote, unique values and
 * hidden fields too; not what transitions and expressions set, and not files, which belong to one
 * record.
 */
export function amendValues(def: ObjectDef, doc: Record<string, unknown>): Record<string, unknown> {
  const take = (fields: readonly Field[], from: Record<string, unknown>) => {
    const values: Record<string, unknown> = {};
    for (const f of fields) {
      const v = from[f.name];
      if (f.readonly || f.computed !== undefined || f.name === def.workflow?.field) continue;
      if (f.type === 'attachment') continue;
      if (f.type === 'table')
        values[f.name] = ((v as Record<string, unknown>[] | undefined) ?? []).map((r) =>
          take(f.fields ?? [], r),
        );
      else if (!isEmpty(v)) values[f.name] = v;
      // Emptied on purpose: the default does not come back.
      else if (f.default !== undefined && !f.required) values[f.name] = null;
    }
    return values;
  };
  return take(def.fields, bareDoc(def, doc));
}

/**
 * What a part of a corrected record hands on to its copy there (faz-45/01c): all that is stored,
 * its state and readonly values too, for it stays as far as it was. Not files, and not a value
 * only one record may have.
 */
export function partValues(def: ObjectDef, doc: Record<string, unknown>): Record<string, unknown> {
  const own = (f: Field) =>
    f.computed === undefined && !f.rollup && !f.live && f.type !== 'attachment' && !f.unique;
  const take = (fields: readonly Field[], from: Record<string, unknown>) =>
    Object.fromEntries(
      fields.filter(own).map((f): [string, unknown] => {
        const v = from[f.name];
        return f.type === 'table'
          ? [
              f.name,
              ((v as Record<string, unknown>[] | undefined) ?? []).map((r) =>
                take(f.fields ?? [], r),
              ),
            ]
          : [f.name, v ?? null];
      }),
    );
  return take(def.fields, doc);
}

export const REPEAT_EVERY = ['day', 'week', 'month', 'year'] as const;
export type RepeatEvery = (typeof REPEAT_EVERY)[number];

const DAY = 86_400_000;
const time = (date: string) => Date.parse(`${date}T00:00:00Z`);
const text = (t: number) => new Date(t).toISOString().slice(0, 10);

/** `date` moved by whole months, at most to the last day of that month, then by days. */
export function moveDate(date: string, months: number, days = 0): string {
  const d = new Date(time(date));
  const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1);
  const last = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0);
  return text(Math.min(first + (d.getUTCDate() - 1) * DAY, last) + days * DAY);
}

/** The `n`th day (0: the first) of a rhythm that begins on `start`: Jan 31, Feb 28, Mar 31. */
export function repeatDay(start: string, every: RepeatEvery, step: number, n: number): string {
  const k = step * n;
  if (every === 'month' || every === 'year') return moveDate(start, every === 'year' ? 12 * k : k);
  return moveDate(start, 0, every === 'week' ? 7 * k : k);
}

/** The first day of the rhythm after `after`. */
export function nextRepeat(start: string, every: RepeatEvery, step: number, after: string): string {
  const gone = (time(after) - time(start)) / DAY;
  const about = { day: 1, week: 7, month: 31, year: 366 }[every] * step;
  // Never past the day looked for: every span is at most this long.
  let n = Math.max(0, Math.floor(gone / about));
  while (repeatDay(start, every, step, n) <= after) n++;
  return repeatDay(start, every, step, n);
}

/**
 * Moves dates as far as `to` is from `from`: by whole months and the days left on a monthly or
 * yearly rhythm (a period of a month stays one), else by days.
 */
export function alongWith(from: string, to: string, every: RepeatEvery): (date: string) => string {
  if (every === 'day' || every === 'week') {
    const days = (time(to) - time(from)) / DAY;
    return (d) => moveDate(d, 0, days);
  }
  const [a, b] = [new Date(time(from)), new Date(time(to))];
  let months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  if (moveDate(from, months) > to) months--;
  const days = (time(to) - time(moveDate(from, months))) / DAY;
  return (d) => moveDate(d, months, days);
}
