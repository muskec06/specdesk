// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { modelFor } from './field-access.js';
import { loadSpec } from './load.js';
import { limitClash, markOf, medianOf, unlikePeers, type Marks } from './marks.js';

describe('marks on a number (D-298)', () => {
  it('takes the worst limit that holds, the number itself only with =', () => {
    const m: Marks = { danger: '>100', warning: '>=50', success: '<-0.5' };
    expect([101, 100, 50, 49.99, -0.5, -0.51, null].map((x) => markOf(m, x))).toEqual([
      ...['danger', 'warning', 'warning', undefined, undefined, 'success', undefined],
    ]);
    expect(markOf({ bar: true }, 5)).toBeUndefined();
  });

  it('tells what stands out from the median (D-338)', () => {
    expect(medianOf([9, 1, 10])).toBe(9);
    expect(medianOf([4, 1, 3, 2])).toBe(2.5);
    const m: Marks = { below_peers: '20%', above_peers: '12.5%' };
    const off = (value: number, median: number) => unlikePeers(m, value, median)?.slice(0, 5);
    expect([80, 80.1, 100, 112.4, 112.5].map((x) => off(x, 100))).toEqual([
      ...['below', undefined, undefined, undefined, 'above'],
    ]);
    // Below zero less is still below, and nothing is a share of zero.
    expect([off(-130, -100), off(-80, -100), off(5, 0)]).toEqual(['below', 'above', undefined]);
    expect(unlikePeers({ below_peers: '0%' }, 100, 100)).toBeUndefined();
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
    expect(said('{ below_peers: 20%, above_peers: 50% }')).toEqual([]);
    expect(found('{ below_peers: 20 }')).toMatchObject([{ line: 8, code: 'SD012' }]);
    expect(found('{ below_peers: a fifth }')).toMatchObject([
      { line: 8, code: 'SD012', hint: 'how far from the median of the others, in percent: 20%' },
    ]);
    expect(found('{ below_peers: 20% }\n        running: true')).toContainEqual(
      expect.objectContaining({ line: 8, code: 'VW019' }),
    );
    expect(found("{ danger: 'about 5' }")).toMatchObject([
      { line: 8, code: 'SD012', hint: "a limit is >, >=, < or <= and a number: '>1000'" },
    ]);
  });

  const page = (chart: string) =>
    loadSpec([
      {
        path: 'app.yaml',
        text: 'app: shop\nroles: [office]\ncurrency: EUR\nsignals: { heat: { type: decimal, of: bill, write: [office] } }\n',
      },
      {
        path: 'objects/bill.yaml',
        text: 'object: bill\nfields: { shop: text, kind: text, paid: money }\npermissions: { office: all }\n',
      },
      {
        path: 'views/_app.yaml',
        text: `pages:\n  home:\n    type: dashboard\n    blocks:\n      - chart: { ${chart}, marks: { below_peers: 20%, danger: '<5' } }\n`,
      },
    ]).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);
  it('stand on the bars of a page (D-349)', () => {
    const bills = "object: bill, group: shop, measure: 'sum:paid'";
    expect(page(`${bills}, chart: hbar`)).toEqual([]);
    expect(page('signal: heat, chart: bar')).toEqual([]);
    expect(page(`${bills}, chart: donut`)).toEqual([
      '5 VW004 marks go with bars, not with chart: donut',
    ]);
    expect(page(`${bills}, chart: bar, beside: kind`)).toEqual([
      '5 VW004 marks color a whole bar, and beside colors its parts',
    ]);
    expect(page('signal: heat, chart: line, filter: shop=a')).toEqual([
      '5 VW019 a line has one key: there is nothing beside it',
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

  it('are not told of an object a role may not read (faz-30/07)', () => {
    const { model } = loadSpec([
      { path: 'app.yaml', text: 'app: shop\nroles: [office, guest]\n' },
      {
        path: 'objects/bill.yaml',
        text: 'object: bill\nfields: { due: date, payer: { type: link, to: payer }, paid: int }\npermissions: { office: all, guest: [read] }\n',
      },
      {
        path: 'objects/payer.yaml',
        text: 'object: payer\nfields: { credit: int }\npermissions: { office: all }\n',
      },
      {
        path: 'views/bill.yaml',
        text: "object: bill\nviews:\n  list:\n    type: list\n    columns: [due, paid, payer.credit]\n    marks: { payer.credit: { danger: '>8765' }, paid: { danger: '<1' } }\n",
      },
      {
        path: 'views/payer.yaml',
        text: "object: payer\nviews:\n  r:\n    type: report\n    group_by: [credit]\n    measures: [{ measure: count, marks: { danger: '>4321' } }]\n",
      },
    ]);
    const views = (role: string) => JSON.stringify(modelFor(model!, [role]).views);
    expect(views('office')).toMatch(/8765.*4321/);
    expect(views('guest')).toContain('"paid":{"danger":"<1"}');
    expect(views('guest')).not.toMatch(/8765|4321/);
  });

  it('may be called like something every object has', () => {
    const hint = list('item, left', 'constructor: 5')
      .diagnostics.map((d) => d.hint ?? '')
      .join();
    expect(hint).not.toContain('native code');
  });

  it('are found by the names people try first (faz-30/07)', () => {
    const hints = (line: string) =>
      loadSpec([
        { path: 'app.yaml', text: 'app: tr\nroles: [office, office]\n' },
        {
          path: 'objects/bill.yaml',
          text: 'object: bill\nfields:\n  due: date\n  kind: text\n  paid: int\npermissions: { office: all }\n',
        },
        {
          path: 'views/bill.yaml',
          text: `object: bill\nviews:\n  r:\n    type: report\n    group_by: [kind]\n    measures: ['sum:paid']\n    ${line}\n`,
        },
      ]).diagnostics.map((d) => d.hint);
    expect(hints('pivot: due')).toEqual([expect.stringContaining('columns: sold_on')]);
    expect(hints('thresholds: []')).toEqual([expect.stringContaining("danger: '<100'")]);
    expect(hints('columns: [due]')).toEqual([expect.stringContaining('columns: sold_on')]);
    expect(hints('columns: due:month')).toEqual(['add it: group_by: [kind, due:month]']);
  });
});
