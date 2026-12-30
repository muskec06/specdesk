// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { loadSpec, modelFor } from './index.js';
import { parsePagePeriod } from './page-filter.js';

const load = (filters: string, blocks = '[{ kpi: { object: order, measure: count } }]') =>
  loadSpec([
    { path: 'app.yaml', text: 'app: x\nroles: [boss, clerk]\n' },
    {
      path: 'objects/customer.yaml',
      text: 'object: customer\nfields:\n  name: text\npermissions: { boss: all, clerk: [read] }\n',
    },
    {
      path: 'objects/order.yaml',
      text: `object: order
fields:
  day: date
  customer: { type: link, to: customer, read: [boss] }
  status: { type: select, options: [open, done] }
  lines: { type: int }
permissions: { boss: all, clerk: [read] }
`,
    },
    {
      path: 'objects/bill.yaml',
      text: `object: bill
fields:
  sent_at: datetime
  customer: { type: link, to: customer }
  payer: { type: link, to: order }
  status: { type: select, options: [open, paid] }
permissions: { boss: all, clerk: [read] }
`,
    },
    {
      path: 'views/_app.yaml',
      text: `pages:\n  home:\n    type: dashboard\n    filters:\n${filters}    blocks: ${blocks}\n`,
    },
  ]);
const errors = (filters: string, blocks?: string) =>
  load(filters, blocks).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);

describe('filters of a page (faz-30/02a)', () => {
  it('takes the kind of a filter from its fields', () => {
    const r = load(`      period: { on: { order: day, bill: sent_at }, default: this_quarter }
      who: { label: Customer, on: { order: customer, customer: id } }
      state: { on: { order: status }, default: open }
`);
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.pages![0]!.filters).toEqual([
      {
        name: 'period',
        kind: 'period',
        on: { order: 'day', bill: 'sent_at' },
        default: 'this_quarter',
      },
      {
        name: 'who',
        kind: 'link',
        label: { en: 'Customer' },
        on: { order: 'customer', customer: 'id' },
        to: 'customer',
      },
      { name: 'state', kind: 'choice', on: { order: 'status' }, default: 'open' },
    ]);
  });

  it('refuses unknown names and fields that are no choice', () => {
    expect(
      errors(`      a: { on: { ordr: day } }
      b: { on: { order: dya } }
      c: { on: { order: lines } }
`),
    ).toEqual([
      "5 VW001 unknown object 'ordr'",
      "6 VW002 unknown field 'dya'",
      "7 VW003 'lines' is int; a page filter reads a date, select, bool, link or text field, or id",
    ]);
  });

  it('goes over links and by a text (faz-37/04)', () => {
    const r = load(
      `      name: { on: { order: customer.name, customer: name, bill: payer.customer.name }, default: Acme }
      state: { on: { bill: payer.status } }
`,
      '[{ list: { object: order } }, { list: { object: bill } }]',
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.pages![0]!.filters).toEqual([
      {
        name: 'name',
        kind: 'value',
        on: { order: 'customer.name', customer: 'name', bill: 'payer.customer.name' },
        default: 'Acme',
      },
      { name: 'state', kind: 'choice', on: { bill: 'payer.status' } },
    ]);
    expect(
      errors(`      a: { on: { order: customer.nam } }
      b: { on: { order: lines.x } }
      c: { on: { order: customer.name, bill: sent_at } }
`),
    ).toEqual([
      "5 VW002 unknown field 'nam'",
      "6 VW003 'lines' is int; a dot leads through a link",
      "7 VW018 'bill.sent_at' is datetime, not text like 'order.customer.name'",
    ]);
    // The link itself is for the boss alone: so is what lies behind it.
    expect(modelFor(r.model!, ['clerk']).pages![0]!.filters!.map((f) => f.on)).toEqual([
      { customer: 'name' },
      { bill: 'payer.status' },
    ]);
  });

  it('refuses fields that do not mean the same', () => {
    expect(
      errors(`      a: { on: { order: day, bill: customer } }
      b: { on: { order: status, bill: status } }
      c: { on: { order: customer, bill: payer } }
      d: { on: {} }
`),
    ).toEqual([
      "5 VW018 'bill.customer' is link, not date like 'order.day'",
      "6 VW018 'bill.status' has other options than 'order.status'",
      "7 VW018 'bill.payer' links to order, not customer like 'order.customer'",
      "8 VW018 filter 'd' names no object",
    ]);
  });

  it('refuses a filter nothing follows, and finds followers in tabs', () => {
    const bills = '      a: { on: { bill: sent_at } }\n';
    expect(errors(bills)).toEqual(["5 VW018 no block follows filter 'a'"]);
    expect(errors(bills, '[{ activity: { object: bill } }]')).toHaveLength(1);
    expect(
      errors(bills, '[{ tabs: [{ label: B, blocks: [{ list: { object: bill } }] }] }]'),
    ).toEqual([]);
  });

  it('checks the default', () => {
    expect(
      errors(`      a: { on: { order: day }, default: this_decade }
      b: { on: { order: status }, default: paid }
`),
    ).toEqual(["5 VW004 'this_decade' is not a period", "6 VW004 'paid' is not valid for status"]);
  });

  it('leaves out what a role may not read', () => {
    const m = load(`      who: { on: { order: customer, customer: id } }
      only: { on: { order: customer } }
`).model!;
    expect(modelFor(m, ['clerk']).pages![0]!.filters!.map((f) => [f.name, f.on])).toEqual([
      ['who', { customer: 'id' }],
    ]);
    expect(modelFor(m, ['boss']).pages![0]!.filters).toHaveLength(2);
  });

  it('reads periods', () => {
    expect(parsePagePeriod('yesterday')).toEqual({ unit: 'day', back: 1 });
    // An address asks for no hundred thousand months.
    expect(parsePagePeriod('1980-01-01..2030-12-31')).toBeDefined();
    for (const far of [
      '0101-01-01..2026-12-31',
      '1970-01-01..2030-12-31',
      '9999-12-31..9999-12-31',
    ])
      expect(parsePagePeriod(far), far).toBeUndefined();
    expect(parsePagePeriod('last_quarter')).toEqual({ unit: 'quarter', back: 1 });
    expect(parsePagePeriod('2026-02-28..2026-03-01')).toEqual({
      from: '2026-02-28',
      to: '2026-03-01',
    });
    for (const bad of ['', 'month', '2026-02-30..2026-03-01', '2026-03-02..2026-03-01'])
      expect(parsePagePeriod(bad)).toBeUndefined();
  });
});
