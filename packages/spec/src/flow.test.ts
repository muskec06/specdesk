// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { parseFlow } from './flow.js';

it('reads a chain, branches and ways that meet again', () => {
  expect(parseFlow('open, done')).toEqual({
    states: ['open', 'done'],
    steps: [{ from: ['open'], to: 'done' }],
    final: ['done'],
    chain: true,
  });
  expect(
    parseFlow('draft > send:sent > accept:accepted | decline:declined, accepted > delivered'),
  ).toEqual({
    states: ['draft', 'sent', 'accepted', 'declined', 'delivered'],
    steps: [
      { name: 'send', from: ['draft'], to: 'sent' },
      { name: 'accept', from: ['sent'], to: 'accepted' },
      { name: 'decline', from: ['sent'], to: 'declined' },
      { from: ['accepted'], to: 'delivered' },
    ],
    final: ['declined', 'delivered'],
    chain: false,
  });
  // One step from two states, and a way back.
  expect(parseFlow('a > b | c > stop:d, b > back:a, a > stop:d')).toMatchObject({
    steps: [
      { from: ['a'], to: 'b' },
      { from: ['a'], to: 'c' },
      { name: 'stop', from: ['b', 'c', 'a'], to: 'd' },
      { name: 'back', from: ['b'], to: 'a' },
    ],
    final: ['d'],
  });
});

it('says what is wrong', () => {
  expect(parseFlow('a | b')).toBe("'|' needs a '>' before it: a > b | c");
  expect(parseFlow('a > , b')).toBe("'' in 'a >' is not a state or name:state");
  expect(parseFlow('a > x:y:b')).toMatch(/^'x:y:b' in/);
  expect(parseFlow('go:a > b')).toBe("'go:a': nothing leads to 'a'");
  expect(parseFlow('a > b | b')).toBe("'b' stands twice in 'b | b'");
  expect(parseFlow('a > a')).toBe("'a' leads to itself");
  expect(parseFlow('a > go:b, b > go:c')).toBe("the name 'go' leads to two states");
});
