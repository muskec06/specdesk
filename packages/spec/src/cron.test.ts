// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { nextRun, parseCron } from './cron.js';

const next = (cron: string, after: string) =>
  nextRun(parseCron(cron), new Date(after)).toISOString();

describe('cron', () => {
  it('finds the next matching minute in UTC', () => {
    expect(next('0 6 * * *', '2026-03-01T05:59:30Z')).toBe('2026-03-01T06:00:00.000Z');
    expect(next('0 6 * * *', '2026-03-01T06:00:00Z')).toBe('2026-03-02T06:00:00.000Z');
    expect(next('*/15 * * * *', '2026-03-01T10:07:00Z')).toBe('2026-03-01T10:15:00.000Z');
    expect(next('30 9 * * 1-5', '2026-03-06T10:00:00Z')).toBe('2026-03-09T09:30:00.000Z'); // Fri → Mon
    expect(next('0 0 1 */3 *', '2026-02-10T00:00:00Z')).toBe('2026-04-01T00:00:00.000Z');
    expect(next('0 12 29 2 *', '2026-01-01T00:00:00Z')).toBe('2028-02-29T12:00:00.000Z');
    expect(next('0 8 1 * 0', '2026-03-02T00:00:00Z')).toBe('2026-03-08T08:00:00.000Z'); // Sunday or 1st
    expect(next('5,35 7 * * 7', '2026-03-08T07:06:00Z')).toBe('2026-03-08T07:35:00.000Z');
  });

  describe('on the clock of a time zone', () => {
    const all = (cron: string, after: string, zone: string, n: number) => {
      const out: string[] = [];
      let t = new Date(after);
      for (let i = 0; i < n; i++) out.push((t = nextRun(parseCron(cron), t, zone)).toISOString());
      return out.map((x) => x.slice(5, 16));
    };

    it('runs at its hour there', () => {
      expect(all('0 5 * * 1', '2026-12-20T12:00:00Z', 'Europe/Istanbul', 2)).toEqual([
        '12-21T02:00',
        '12-28T02:00',
      ]);
      // The first of the month there is still the last day before in UTC.
      expect(all('0 1 1 * *', '2026-12-05T00:00:00Z', 'Europe/Istanbul', 1)).toEqual([
        '12-31T22:00',
      ]);
    });

    it('runs once on days when the clock changes', () => {
      // Berlin: 02:00 → 03:00 on March 29, 03:00 → 02:00 on October 25.
      expect(all('30 2 * * *', '2026-03-27T12:00:00Z', 'Europe/Berlin', 3)).toEqual([
        '03-28T01:30',
        '03-29T01:30', // 03:30 there: 02:30 does not exist
        '03-30T00:30',
      ]);
      expect(all('30 2 * * *', '2026-10-24T12:00:00Z', 'Europe/Berlin', 2)).toEqual([
        '10-25T00:30',
        '10-26T01:30',
      ]);
      // Asked between the two 02:30 of that night: the run of the night was the first one.
      expect(all('30 2 * * *', '2026-10-25T00:45:00Z', 'Europe/Berlin', 1)).toEqual([
        '10-26T01:30',
      ]);
    });

    it('goes on every hour through a change', () => {
      expect(all('0 * * * *', '2026-10-24T23:30:00Z', 'Europe/Berlin', 4)).toEqual([
        '10-25T00:00',
        '10-25T01:00',
        '10-25T02:00',
        '10-25T03:00',
      ]);
      expect(all('0 * * * *', '2026-03-28T23:30:00Z', 'Europe/Berlin', 3)).toEqual([
        '03-29T00:00',
        '03-29T01:00',
        '03-29T02:00',
      ]);
      // A change of half an hour.
      expect(all('0 * * * *', '2026-04-04T13:30:00Z', 'Australia/Lord_Howe', 3)).toEqual([
        '04-04T14:00',
        '04-04T15:30',
        '04-04T16:30',
      ]);
    });
  });

  it('explains bad fields', () => {
    expect(() => parseCron('0 6 * *')).toThrow(
      'cron needs 5 fields (minute hour day month weekday), got 4',
    );
    expect(() => parseCron('60 * * * *')).toThrow("minute '60' is outside 0-59");
    expect(() => parseCron('* * * * mon')).toThrow("'mon' is not a valid day of week");
    expect(() => parseCron('0 0 31 2 *')).not.toThrow();
    expect(() => nextRun(parseCron('0 0 31 2 *'), new Date())).toThrow('never matches');
  });
});
