// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { CROSS_COLUMNS, crossColumns } from './cross.js';
import { addPeriods } from '@specdesk/spec/browser';

const o = { date: false, desc: false, text: (k: string) => k, lang: 'en' };
const of = (...keys: (string | null)[]) => keys.map((key, i) => ({ key, size: i }));

describe('the columns of a cross table', () => {
  it('fills the gaps of a calendar, newest first if asked', () => {
    const d = { ...o, date: true, by: 'quarter' as const };
    const all = of('2027-01-01', null, '2026-04-01');
    const quarters = ['2026-04-01', '2026-07-01', '2026-10-01', '2027-01-01'];
    expect(crossColumns(all, d)).toEqual({ keys: [...quarters, null], rest: [] });
    expect(crossColumns(all, { ...d, desc: true }).keys).toEqual(
      [...quarters].reverse().concat(null!),
    );
    // A date typed wrong does not stretch the table.
    expect(crossColumns(of('2026-01-01', '2126-01-01'), d).keys).toEqual([
      '2026-01-01',
      '2126-01-01',
    ]);
  });

  it('keeps the newest dates and the largest others, the rest in one column', () => {
    const start = new Date('2026-01-01T00:00:00Z');
    const days = Array.from({ length: 40 }, (_, i) =>
      addPeriods(start, 'day', i).toISOString().slice(0, 10),
    );
    const d = crossColumns(of(...days, null), { ...o, date: true, by: 'day' });
    expect(d.keys).toEqual([...days.slice(-CROSS_COLUMNS), null]);
    expect(d.rest).toEqual(days.slice(0, 40 - CROSS_COLUMNS));
    const names = Array.from({ length: 40 }, (_, i) => `n${i}`);
    const n = crossColumns(of(...names), o);
    expect(n.keys).toEqual(names.slice(-CROSS_COLUMNS));
    expect(n.rest).toHaveLength(40 - CROSS_COLUMNS);
  });

  it('puts options in their order, one that is gone last', () => {
    expect(crossColumns(of('b', 'old', 'a'), { ...o, options: ['b', 'a'] }).keys).toEqual([
      'b',
      'a',
      'old',
    ]);
  });
});
