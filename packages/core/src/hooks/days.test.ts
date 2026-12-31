// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { dayTools as t } from './days.js';

it('goes over the ends of months, years and February', () => {
  expect(t.addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(t.addDays('2028-03-01', -1)).toBe('2028-02-29');
  expect(t.addMonths('2026-01-31', 1)).toBe('2026-02-28');
  expect(t.addMonths('2028-02-29', 12)).toBe('2029-02-28');
  expect(t.addMonths('2026-01-15', -13)).toBe('2024-12-15');
  expect(t.daysBetween('2026-02-26', '2026-03-05')).toBe(7);
  expect(t.daysBetween('2026-03-05', '2026-02-26')).toBe(-7);
});

it('says what is no day, in place of a wrong one', () => {
  expect(() => t.addDays('2026-01-01T22:30:00Z', 1)).toThrow(/not a day like/);
  expect(() => t.addDays(undefined as never, 1)).toThrow(/'undefined' is not a day/);
  expect(() => t.addDays('2026-02-30', 1)).toThrow(/not a day like/);
  expect(() => t.addDays('2026-01-01', null as never)).toThrow(/not a number of days/);
  for (const far of [() => t.addDays('9999-12-31', 1), () => t.addMonths('2026-01-31', 1e6)])
    expect(far).toThrow(/between the years 1 and 9999/);
  expect(() => t.addDays('2026-01-01', 1e15)).toThrow(/between the years/);
  expect(() => t.addDays('2026-01-01', NaN)).toThrow(/not a number of days/);
});
