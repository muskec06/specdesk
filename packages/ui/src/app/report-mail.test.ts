// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { passedToday } from './report-mail.js';

it('says when the hour of today has passed before the report was set up (faz-45/05)', () => {
  const m = (every: 'day' | 'week' | 'month', next: string, sent: string | null = null) => ({
    every,
    next_run_at: `${next}T05:00:00.000Z`,
    last_sent_at: sent,
  });
  // 1 February 2027 is a Monday.
  expect(passedToday(m('month', '2027-03-01'), '2027-02-01')).toBe(true);
  expect(passedToday(m('week', '2027-02-08'), '2027-02-01')).toBe(true);
  expect(passedToday(m('day', '2027-02-02'), '2027-02-01')).toBe(true);
  // Before its hour, on another day, or sent already.
  expect(passedToday(m('month', '2027-02-01'), '2027-02-01')).toBe(false);
  expect(passedToday(m('month', '2027-03-01'), '2027-02-02')).toBe(false);
  expect(passedToday(m('week', '2027-02-08'), '2027-02-02')).toBe(false);
  expect(passedToday(m('month', '2027-03-01', '2027-02-01T05:00:00Z'), '2027-02-01')).toBe(false);
});
