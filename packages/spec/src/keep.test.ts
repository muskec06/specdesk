// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { keepCutoff } from './keep.js';

describe('keepCutoff', () => {
  it.each([
    ['30 days', '2026-03-01', '2026-01-30'],
    ['1 month', '2026-03-31', '2026-02-28'],
    ['1 month', '2024-03-31', '2024-02-29'],
    ['18 months', '2026-01-15', '2024-07-15'],
    ['1 year', '2024-02-29', '2023-02-28'],
    ['10 years', '2026-12-25', '2016-12-25'],
    ['99999 years', '2026-12-25', '0001-01-01'],
  ])('%s before %s is %s', (time, today, day) => {
    expect(keepCutoff({ for: time }, today)).toBe(day);
  });

  it('never keeps shorter than asked: a day earlier the record still stays', () => {
    // 29 February + 1 year is 1 March: on 28 February the cutoff is the 28th.
    expect(keepCutoff({ for: '1 year' }, '2025-02-28')).toBe('2024-02-28');
    expect(keepCutoff({ for: '1 year' }, '2025-03-01')).toBe('2024-03-01');
  });
});
