// SPDX-License-Identifier: AGPL-3.0-or-later
import { fromWallClock, wallClock, zoneOffset } from './zone.js';

/**
 * Five-field cron (minute hour day-of-month month day-of-week), on the clock of the
 * app's time zone, else UTC (D-078, D-240):
 * `*`, numbers, ranges `a-b`, lists `a,b` and steps `*\/n` or `a-b/n`; day-of-week 0-6
 * (0 = Sunday, 7 also Sunday). When both day fields are restricted, either may match.
 */
export interface Cron {
  minute: Set<number>;
  hour: Set<number>;
  dom: Set<number>;
  month: Set<number>;
  dow: Set<number>;
  domAny: boolean;
  dowAny: boolean;
}

const FIELDS = [
  ['minute', 0, 59],
  ['hour', 0, 23],
  ['day of month', 1, 31],
  ['month', 1, 12],
  ['day of week', 0, 7],
] as const;

export class CronError extends Error {}

function field(text: string, [name, lo, hi]: (typeof FIELDS)[number]): Set<number> {
  const out = new Set<number>();
  for (const part of text.split(',')) {
    const m = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part);
    if (!m) throw new CronError(`'${part}' is not a valid ${name}`);
    const step = m[4] === undefined ? 1 : Number(m[4]);
    let a = m[1] === '*' ? lo : Number(m[2]);
    const b = m[1] === '*' ? hi : m[3] === undefined ? (m[4] === undefined ? a : hi) : Number(m[3]);
    if (a < lo || b > hi || a > b || step < 1)
      throw new CronError(`${name} '${part}' is outside ${lo}-${hi}`);
    for (; a <= b; a += step) out.add(name === 'day of week' && a === 7 ? 0 : a);
  }
  return out;
}

export function parseCron(text: string): Cron {
  const parts = text.trim().split(/\s+/);
  if (parts.length !== 5)
    throw new CronError(`cron needs 5 fields (minute hour day month weekday), got ${parts.length}`);
  const [mi, h, dom, mo, dow] = parts.map((p, i) => field(p, FIELDS[i]!));
  return {
    minute: mi!,
    hour: h!,
    dom: dom!,
    month: mo!,
    dow: dow!,
    domAny: parts[2] === '*',
    dowAny: parts[4] === '*',
  };
}

function dayMatches(c: Cron, d: Date): boolean {
  const dom = c.dom.has(d.getUTCDate());
  const dow = c.dow.has(d.getUTCDay());
  if (c.domAny && c.dowAny) return true;
  if (c.domAny) return dow;
  if (c.dowAny) return dom;
  return dom || dow;
}

/**
 * The first matching minute strictly after `after` on the clock of `zone`; throws when none in
 * 5 years. When that clock changes, a schedule with set hours still runs once: at the first of
 * two equal times, and after the jump when its time is left out. A schedule for every hour goes
 * on with real time.
 */
export function nextRun(c: Cron, after: Date, zone?: string): Date {
  if (!zone) return nextMatch(c, after);
  if (c.hour.size === 24) return nextOfEveryHour(c, after, zone);
  let wall = wallClock(after, zone);
  for (;;) {
    wall = nextMatch(c, wall);
    const at = fromWallClock(wall, zone);
    // Not after: the first of two equal times has passed.
    if (at.getTime() > after.getTime()) return at;
  }
}

function nextOfEveryHour(c: Cron, after: Date, zone: string): Date {
  let from = after.getTime();
  let off = zoneOffset(after, zone);
  for (;;) {
    const at = nextMatch(c, new Date(from + off)).getTime() - off;
    if (zoneOffset(new Date(at), zone) === off) return new Date(at);
    // The clock changes before that: go on from the change, a minute before to count it too.
    let [same, other] = [from, at];
    while (other - same > 1000) {
      const mid = Math.floor((same + other) / 2);
      if (zoneOffset(new Date(mid), zone) === off) same = mid;
      else other = mid;
    }
    from = Math.floor(other / 60_000) * 60_000 - 60_000;
    off = zoneOffset(new Date(other), zone);
  }
}

/** The first matching minute strictly after `after`, both read by their UTC parts. */
function nextMatch(c: Cron, after: Date): Date {
  const d = new Date(after.getTime());
  d.setUTCSeconds(0, 0);
  d.setUTCMinutes(d.getUTCMinutes() + 1);
  const limit = after.getTime() + 5 * 366 * 24 * 3600 * 1000;
  while (d.getTime() <= limit) {
    if (!c.month.has(d.getUTCMonth() + 1)) {
      d.setUTCMonth(d.getUTCMonth() + 1, 1);
      d.setUTCHours(0, 0);
      continue;
    }
    if (!dayMatches(c, d)) {
      d.setUTCDate(d.getUTCDate() + 1);
      d.setUTCHours(0, 0);
      continue;
    }
    if (!c.hour.has(d.getUTCHours())) {
      d.setUTCHours(d.getUTCHours() + 1, 0);
      continue;
    }
    if (!c.minute.has(d.getUTCMinutes())) {
      d.setUTCMinutes(d.getUTCMinutes() + 1);
      continue;
    }
    return d;
  }
  throw new CronError('the schedule never matches');
}
