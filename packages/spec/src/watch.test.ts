// SPDX-License-Identifier: AGPL-3.0-or-later
/** Notices at a limit (D-310): what one look changes, and what `check` says. */
import { describe, expect, it } from 'vitest';
import { loadSpec } from './load.js';
import type { Marks } from './marks.js';
import { watchMinutes, watchStep, type WatchState } from './watch.js';

const START = Date.parse('2027-05-20T09:00:00Z');
/** What is told, one letter a look, ten minutes apart; `-` nothing, `.` nothing and nothing open. */
function looks(marks: Marks, watch: { for?: number; back?: number }, values: (number | null)[]) {
  let state: WatchState | undefined;
  return values
    .map((v, i) => {
      const step = watchStep(marks, watch, state, v, new Date(START + i * 600_000));
      state = step.state;
      return step.tell ? step.tell[0]!.toUpperCase() : state?.open ? '-' : '.';
    })
    .join('');
}

describe('a watched number', () => {
  const low = { danger: '<10' };
  it('is told once, and again only after it was well', () => {
    expect(looks(low, {}, [12, 9, 8, 2, 11, 9, null, 9])).toBe('.D--.D.D');
  });
  it('is over only when it is clearly well', () => {
    expect(looks(low, { back: 5 }, [9, 11, 9, 14.99, 15, 12, 9])).toBe('D---..D');
    expect(looks({ warning: '>=100' }, { back: 10 }, [100, 95, 90, 89.9, 99])).toBe('W--..');
  });
  it('has to last', () => {
    expect(looks(low, { for: 20 }, [9, 9, 12, 9, 9, 9, 9])).toBe('.....D-');
  });
  it('is told again when it gets worse, not when it gets better', () => {
    const both = { warning: '<20', danger: '<10', success: '>50' };
    expect(looks(both, {}, [15, 9, 15, 9, 60])).toBe('WD-D.');
    expect(looks(both, {}, [9, 15, 18, 25])).toBe('D--.');
    // A short peak at the end of a long warning is a warning.
    expect(looks(both, { for: 20 }, [15, 15, 9, 9, 9])).toBe('..W-D');
  });
  it('goes by the median of the others, on both sides', () => {
    const marks: Marks = { below_peers: '20%', above_peers: '50%', danger: '>200' };
    const step = (value: number, open?: 'warning', median: number | undefined = 100) =>
      watchStep(
        marks,
        { back: 5 },
        open && { since: { warning: new Date(START) }, open },
        value,
        new Date(START),
        median,
      );
    expect(step(80).tell).toBe('warning');
    expect(step(81).tell).toBeUndefined();
    expect(step(150).tell).toBe('warning');
    expect(step(201).tell).toBe('danger');
    // `back` counts here too, and only for what is open.
    expect(step(84, 'warning').state?.open).toBe('warning');
    expect(step(86, 'warning').state).toBeUndefined();
    expect(step(146, 'warning').state?.open).toBe('warning');
    expect(step(80, 'warning', NaN).state).toBeUndefined();
  });
  it('reads a time', () => {
    expect(['30m', '2h', '3d', '0m', '2w', ''].map(watchMinutes)).toEqual([
      30,
      120,
      4320,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

const check = (measure: string, group = 'item') =>
  loadSpec([
    { path: 'app.yaml', text: 'app: w\nroles: [boss, clerk, guest]\n' },
    {
      path: 'objects/item.yaml',
      text: 'object: item\nfields: { name: text }\npermissions: { boss: all, clerk: { ops: [read], only: own }, guest: [read] }\n',
    },
    {
      path: 'objects/move.yaml',
      text: 'object: move\nfields:\n  item: { type: link, to: item }\n  day: date\n  qty: { type: decimal, scale: 1, read: [boss, clerk] }\npermissions: { boss: all, clerk: [read], guest: [read] }\n',
    },
    {
      path: 'views/move.yaml',
      text: `object: move\nviews:\n  stock:\n    type: report\n    group_by: [${group}]\n    measures:\n      - ${measure}\n`,
    },
  ]);

describe('the check of a watch', () => {
  const at = (watch: string, marks = "{ danger: '<10' }") =>
    `{ measure: 'sum:qty', marks: ${marks}, watch: ${watch} }`;
  it('takes one role or more', () => {
    const { model, diagnostics } = check(at('{ to: boss, for: 2h, back: 5 }'));
    expect(diagnostics).toEqual([]);
    expect(model!.views![0]).toMatchObject({
      measures: [{ watch: { to: ['boss'], for: 120, back: 5 } }],
    });
  });
  it.each([
    [
      at('{ to: boss }', "{ success: '>10' }"),
      'item',
      'watch needs a limit that means warning or danger',
    ],
    [at('{ to: bos }'), 'item', "role 'bos' is not declared in app.yaml"],
    [
      at('{ to: [boss, clerk] }'),
      'item',
      "'clerk' does not read every item, and would be told of others' records",
    ],
    [at('{ to: guest }'), 'day', "'guest' may not read a field of this report"],
  ])('says why %s cannot work', (measure, group, message) => {
    expect(check(measure, group).diagnostics.map((d) => [d.code, d.line, d.message])).toEqual([
      ['VW020', 7, message],
    ]);
  });
  it('takes what stands out from the others (D-349)', () => {
    expect(check(at('{ to: boss }', '{ above_peers: 20% }')).diagnostics).toEqual([]);
  });
  it('lets a role that reads only some items be told by day', () => {
    expect(check(at('{ to: clerk }'), 'day').diagnostics).toEqual([]);
    expect(check(at('{ to: boss, for: 2w }')).diagnostics).toHaveLength(1);
  });
});
