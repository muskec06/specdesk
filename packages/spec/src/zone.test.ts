// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { defaultValue } from './defaults.js';
import { filterValue } from './filter.js';
import { loadSpec } from './load.js';
import type { Field } from './model.js';
import { dayStart, fromWallClock, localDate, zonedIso, zoneProblem } from './zone.js';

const NOW = new Date('2026-12-23T22:30:00Z');
const IST = 'Europe/Istanbul';

describe('time zone', () => {
  it('knows the day and its start', () => {
    expect([localDate(NOW), localDate(NOW, IST), localDate(NOW, 'America/New_York')]).toEqual([
      '2026-12-23',
      '2026-12-24',
      '2026-12-23',
    ]);
    expect(dayStart('2026-12-24', IST).toISOString()).toBe('2026-12-23T21:00:00.000Z');
    // Midnight is left out in Beirut on March 29: the day starts at 01:00.
    expect(dayStart('2026-03-29', 'Asia/Beirut').toISOString()).toBe('2026-03-28T22:00:00.000Z');
    // 02:30 comes twice in Berlin on October 25: the first one.
    expect(fromWallClock(new Date('2026-10-25T02:30:00Z'), 'Europe/Berlin').toISOString()).toBe(
      '2026-10-25T00:30:00.000Z',
    );
  });

  it('writes a time with its offset', () => {
    expect(zonedIso(NOW)).toBe('2026-12-23T22:30:00.000Z');
    expect(zonedIso(NOW, IST)).toBe('2026-12-24T01:30:00+03:00');
    expect(zonedIso(NOW, 'America/St_Johns')).toBe('2026-12-23T19:00:00-03:30');
    const ms = new Date('2026-12-23T22:30:00.120Z');
    expect(new Date(zonedIso(ms, IST)).getTime()).toBe(ms.getTime());
  });

  it('gives $today and the default today', () => {
    const at = { now: NOW, timezone: IST };
    expect(filterValue({ type: 'date' }, '$today', at)).toBe('2026-12-24');
    expect(filterValue({ type: 'date' }, '$today-1w', at)).toBe('2026-12-17');
    expect(filterValue({ type: 'datetime' }, '$today', at)).toBe('2026-12-23T21:00:00.000Z');
    expect(filterValue({ type: 'datetime' }, '$today+9h', at)).toBe('2026-12-24T06:00:00.000Z');
    expect(filterValue({ type: 'datetime' }, '$now-1d', at)).toBe('2026-12-22T22:30:00.000Z');
    // The day before the change is 24 hours long, the day of it 23.
    const spring = { now: new Date('2026-03-28T12:00:00Z'), timezone: 'Europe/Berlin' };
    expect(filterValue({ type: 'datetime' }, '$today+2d', spring)).toBe('2026-03-29T22:00:00.000Z');
    expect(defaultValue({ type: 'date', default: 'today' } as Field, NOW, IST)).toBe('2026-12-24');
  });

  it('takes names only', () => {
    expect([zoneProblem('UTC'), zoneProblem(IST), zoneProblem('America/Indiana/Knox')]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(zoneProblem('Istanbul')).toBe(
      "'Istanbul' is no time zone; did you mean Europe/Istanbul",
    );
    expect(zoneProblem('europe/istanbul')).toBe('write the time zone as Europe/Istanbul');
    for (const bad of ['+03:00', 'EST', 'Mars/Base', ''])
      expect(zoneProblem(bad)).toContain('use a name like');
  });

  it('is part of the model, for the app and its objects', () => {
    const load = (zone: string) =>
      loadSpec([
        { path: 'app.yaml', text: `app: x\ntimezone: ${zone}\n` },
        { path: 'objects/a.yaml', text: 'object: a\nfields: { d: date }\n' },
      ]);
    const m = load(IST).model!;
    expect([m.app.timezone, m.objects[0]!.timezone]).toEqual([IST, IST]);
    const utc = load('UTC').model!;
    expect('timezone' in utc.app || 'timezone' in utc.objects[0]!).toBe(false);
    expect(load('Paris').diagnostics[0]).toMatchObject({
      line: 2,
      hint: expect.stringContaining('did you mean Europe/Paris') as string,
    });
  });
});
