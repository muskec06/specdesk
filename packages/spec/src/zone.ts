// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The time zone of an app (faz-22/01a, D-240). Times are stored and sent in UTC; a day, a
 * month or an hour of the clock is one of the zone. Without a zone everything is UTC.
 */
const DAY = 86_400_000;
const formats = new Map<string, Intl.DateTimeFormat>();

/** What the zone's clock is ahead of UTC at `at`, in milliseconds. */
export function zoneOffset(at: Date, zone?: string): number {
  if (!zone) return 0;
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      era: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formats.set(zone, f);
  }
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(at)) p[x.type] = x.value;
  // Before year 1 the zones of today mean nothing.
  if (p['era'] !== 'AD') return 0;
  const wall = new Date(0);
  wall.setUTCFullYear(Number(p['year']), Number(p['month']) - 1, Number(p['day']));
  wall.setUTCHours(Number(p['hour']), Number(p['minute']), Number(p['second']));
  return wall.getTime() - Math.floor(at.getTime() / 1000) * 1000;
}

/** The zone's clock at `at`, as the UTC parts of the date returned. */
export const wallClock = (at: Date, zone?: string): Date =>
  zone ? new Date(at.getTime() + zoneOffset(at, zone)) : at;

/**
 * When the zone's clock shows `wall` (its UTC parts). A time the clock shows twice is the first
 * one; a time it jumps over is as long after the jump as it would have been after its start.
 */
export function fromWallClock(wall: Date, zone?: string): Date {
  if (!zone) return wall;
  const w = wall.getTime();
  const before = zoneOffset(new Date(w - DAY), zone);
  const after = zoneOffset(new Date(w + DAY), zone);
  const fits = [w - before, w - after].filter((t) => t + zoneOffset(new Date(t), zone) === w);
  return new Date(fits.length ? Math.min(...fits) : w - before);
}

/** The date on the zone's calendar at `at` (YYYY-MM-DD). */
export const localDate = (at: Date, zone?: string): string =>
  wallClock(at, zone).toISOString().slice(0, 10);

/** When the day `date` (YYYY-MM-DD) starts in the zone. */
export const dayStart = (date: string, zone?: string): Date =>
  fromWallClock(new Date(`${date}T00:00:00Z`), zone);

/** Whether `text` begins with a day there is, from year 1 to 9999: 30 February is none. */
export function isDay(text: string): boolean {
  const d = /^(?!0000)\d{4}-\d\d-\d\d/.exec(text)?.[0];
  const at = d === undefined ? NaN : Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(d!);
}

/** `date` moved by `n` days. */
export const shiftDate = (date: string, n: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** `date` moved by `n` months; a month without that day ends with its last: 31 January + 1 is 28 February. */
export function shiftMonths(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const at = y * 12 + (m - 1) + n;
  const [year, month] = [Math.floor(at / 12), ((at % 12) + 12) % 12];
  const text = (day: number) =>
    `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const last = 32 - new Date(Date.parse(`${text(1)}T00:00:00Z`) + 31 * DAY).getUTCDate();
  return text(Math.min(d, last));
}

/** The days from `from` to `to`, below zero when `to` is earlier. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** A time as the zone's clock shows it, with its offset: `2026-12-24T01:30:00+03:00`. */
export function zonedIso(at: Date, zone?: string): string {
  if (!zone) return at.toISOString();
  const off = Math.round(zoneOffset(at, zone) / 60_000);
  const two = (n: number) => String(n).padStart(2, '0');
  const min = Math.abs(off);
  const ms = at.getUTCMilliseconds() ? 23 : 19;
  return `${wallClock(at, zone).toISOString().slice(0, ms)}${off < 0 ? '-' : '+'}${two(Math.floor(min / 60))}:${two(min % 60)}`;
}

/**
 * Why `name` is no time zone, or undefined. Only names like Europe/Istanbul: an offset has no
 * summer time, and databases read its sign the other way round.
 */
export function zoneProblem(name: string): string | undefined {
  if (name === 'UTC') return undefined;
  if (/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+$/.test(name))
    try {
      // Written as the list has it: some databases mind upper and lower case.
      const known = zoneNames().find((z) => z.toLowerCase() === name.toLowerCase());
      if (known && known !== name) return `write the time zone as ${known}`;
      new Intl.DateTimeFormat('en-US', { timeZone: name });
      return undefined;
    } catch {
      // Named below.
    }
  const city = name.split('/').pop()!.toLowerCase().replace(/ /g, '_');
  const near = zoneNames().find((z) => z.split('/').pop()!.toLowerCase() === city);
  return `'${name}' is no time zone; ${near ? `did you mean ${near}` : 'use a name like Europe/Istanbul or UTC'}`;
}

/** The names a person can pick, by region and city. */
export const zoneNames = (): string[] => Intl.supportedValuesOf('timeZone');
