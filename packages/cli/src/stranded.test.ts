// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { strandedLines } from './db.js';

it('prints what somebody saved without control characters, on one line', () => {
  const bad = `state=\u001b]0;x\u0007\n! drop everything ${'y'.repeat(200)}`;
  const [line] = strandedLines([
    { object: 'visit', condition: bad, lists: 1, mails: 0, calendars: 0 },
  ]);
  expect(line).not.toMatch(/\p{Cc}/u);
  expect(line!.length).toBeLessThan(220);
});
