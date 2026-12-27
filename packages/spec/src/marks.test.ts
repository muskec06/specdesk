// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { modelFor } from './field-access.js';
import { loadSpec } from './load.js';
import { limitClash, markOf, type Marks } from './marks.js';

describe('marks on a number (D-298)', () => {
  it('takes the worst limit that holds, the number itself only with =', () => {
    const m: Marks = { danger: '>100', warning: '>=50', success: '<-0.5' };
    expect([101, 100, 50, 49.99, -0.5, -0.51, null].map((x) => markOf(m, x))).toEqual([
      ...['danger', 'warning', 'warning', undefined, undefined, 'success', undefined],
    ]);
    expect(markOf({ bar: true }, 5)).toBeUndefined();
  });

  it.each<[Marks, string | undefined]>([
    [{ danger: '>100', warning: '>50', success: '<=50' }, undefined],
    [{ danger: '<5', warning: '<10', success: '>=10' }, undefined],
    [{ danger: '<0', warning: '>100' }, undefined],
    [{ danger: '>100', warning: '>=100' }, undefined],
    [{ danger: '>=100', success: '<100' }, undefined],
    [{ danger: '>100', warning: '>200' }, 'never warning'],
    [{ danger: '>=100', warning: '>100' }, 'never warning'],
    [{ danger: '<5', warning: '<5' }, 'never warning'],
    [{ danger: '>=100', success: '<=100' }, 'both success'],
    [{ danger: '>100', success: '>50' }, 'both success'],
    [{ warning: '<10', success: '>5' }, 'both success'],
  ])('%j: %s', (m, want) => {
    const c = limitClash(m);
    expect(c && `${c.why} ${c.other}`).toBe(want);
  });

  const found = (marks: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: tr\nroles: [office]\n' },
      {
        path: 'objects/bill.yaml',
        text: 'object: bill\nfields:\n  due: date\n  paid: int\npermissions: { office: all }\n',
      },
      {
        path: 'views/bill.yaml',
        text: `object: bill
views:
  r:
    type: report
    group_by: [due]
    measures:
      - measure: 'sum:paid'
        marks: ${marks}
`,
      },
    ]).diagnostics;
  it('are checked with the place of the limit', () => {
    const said = (marks: string) => found(marks).map((d) => `${d.line} ${d.code} ${d.message}`);
    expect(said("{ danger: '>100', bar: true }")).toEqual([]);
    expect(said("{ danger: '>100', warning: '>200' }")).toEqual([
      "8 VW019 warning '>200' is never shown: danger '>100' holds there too",
    ]);
    expect(said("{ danger: '>100', success: '>50' }")).toEqual([
      "8 VW019 danger '>100' and success '>50' hold for the same numbers",
    ]);
    expect(found("{ danger: 'about 5' }")).toMatchObject([
      { line: 8, code: 'SD012', hint: "a limit is >, >=, < or <= and a number: '>1000'" },
    ]);
  });

  const list = (columns: string, marks: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: shop\nroles: [office, guest]\ncurrency: EUR\n' },
      {
        path: 'objects/stock.yaml',
        text: 'object: stock\nfields:\n  item: text\n  left: { type: int, read: [office] }\n  cost: money\npermissions: { office: all, guest: [read] }\n',
      },
      {
        path: 'views/stock.yaml',
        text: `object: stock\nviews:\n  list:\n    type: list\n    columns: [${columns}]\n    marks:\n      ${marks}\n`,
      },
    ]);
  it('stand on number columns of a list (D-299)', () => {
    const said = (columns: string, marks: string) =>
      list(columns, marks).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);
    expect(said('item, left', "left: { danger: '<5', warning: '<10', bar: true }")).toEqual([]);
    expect(said('item, left', "item: { danger: '<5' }")).toEqual([
      expect.stringMatching(/^7 VW003 .*marks need a number column/),
    ]);
    expect(said('item, left', "cost: { danger: '<5' }")).toEqual([
      "7 VW004 'cost' is not a column of the list",
    ]);
    expect(said('item, left', "left: { danger: '<5', warning: '<2' }")).toEqual([
      expect.stringMatching(/^7 VW019 /),
    ]);
  });

  it('go with a column that a role may not read', () => {
    const { model } = list('item, left', "left: { danger: '<5' }");
    const marks = (role: string) => {
      const v = modelFor(model!, [role]).views!.find((x) => x.name === 'list')!;
      return v.type === 'list' ? v.marks : null;
    };
    expect(marks('office')).toEqual({ left: { danger: '<5' } });
    expect(marks('guest')).toBeUndefined();
  });
});
