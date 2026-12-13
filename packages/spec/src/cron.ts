// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Five-field cron (minute hour day-of-month month day-of-week), always UTC (D-078):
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

/** The first matching minute strictly after `after` (UTC); throws when none in 5 years. */
export function nextRun(c: Cron, after: Date): Date {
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
