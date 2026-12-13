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
