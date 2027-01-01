// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpec, loadSpecDir, type SpecModel } from '@specdesk/spec';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { groupFilter } from '../model/periods.js';
import { loadReportView, reportCsv } from '../model/report.js';
import type { DocLike, ReportMailItem } from '../model/source.js';
import { fakeSource, type FakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

beforeEach(() => {
  localStorage.clear();
});

const po = (n: number, supplier: string, date: string, total: string, status = 'draft') =>
  ({
    id: `p${n}`,
    record_name: `PO-${n}`,
    version: 1,
    supplier,
    order_date: date,
    grand_total: total,
    status,
  }) as DocLike;

const records = (): Record<string, DocLike[]> => ({
  supplier: [
    { id: 's1', record_name: 'SUP-1', version: 1, supplier_name: 'Acme' },
    { id: 's2', record_name: 'SUP-2', version: 1, supplier_name: 'Bolt Co' },
  ],
  purchase_order: [
    po(1, 's1', '2027-01-05', '100.00'),
    po(2, 's1', '2027-01-20', '50.50'),
    po(3, 's1', '2027-02-02', '10.00'),
    po(4, 's2', '2027-01-09', '200.00'),
    po(5, 's2', '2027-01-10', '999.00', 'cancelled'),
  ],
});

function setup(path = '/purchase_order/views/spend', roles = ['buyer']): FakeSource {
  const source = fakeSource({ model, roles, signedIn: true, records: records() });
  render(<App source={source} initialPath={path} />);
  return source;
}

const bodyRows = (table: HTMLElement) =>
  within(table)
    .getAllByRole('row')
    .slice(1)
    .map((r) => [...r.querySelectorAll('th,td')].map((c) => c.textContent).join('|'));

describe('reports by email (faz-21/03)', () => {
  const PATH = '/purchase_order/views/spend?supplier=s1';
  const open = async (reportMails?: ReportMailItem[]) => {
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      records: records(),
      ...(reportMails ? { reportMails } : {}),
    });
    render(<App source={source} initialPath={PATH} />);
    await screen.findByRole('table', { name: 'Spend by supplier' });
    return source;
  };

  it('asks for the report with its filter, changes and stops it', async () => {
    const source = await open([]);
    await userEvent.click(screen.getByRole('button', { name: 'Email me' }));
    const box = await screen.findByRole('dialog', { name: 'Get this report by email' });
    expect(box.textContent).toContain('With the filter as it is now');
    await userEvent.selectOptions(within(box).getByRole('combobox', { name: 'When' }), 'day');
    await userEvent.click(within(box).getByRole('button', { name: 'Email me' }));
    const mine = await within(box).findByRole('region', { name: 'My reports by email' });
    expect(mine.textContent).toContain('Every morning · filtered · next on Dec 28, 2026');
    // The same report again changes the one that is there.
    const save = within(box).getByRole('button', { name: 'Save' });
    expect(save).toHaveProperty('disabled', true);
    await userEvent.selectOptions(within(box).getByRole('combobox', { name: 'When' }), 'month');
    const file = within(box).getByRole('combobox', { name: 'Attached file' });
    expect(file).toHaveProperty('value', '');
    await userEvent.selectOptions(file, 'PDF');
    await userEvent.click(save);
    await within(mine).findByText(/On the first of every month/);
    expect((await source.reportMails!())[0]).toMatchObject({ attach: true, format: 'pdf' });
    expect(within(mine).getAllByRole('listitem')).toHaveLength(1);
    await userEvent.click(
      within(mine).getByRole('button', { name: 'Send now: Spend by supplier' }),
    );
    await within(box).findByText(/^On its way to you/);
    await userEvent.click(within(mine).getByRole('button', { name: 'Stop Spend by supplier' }));
    await waitFor(() => expect(within(box).queryByRole('region')).toBeNull());
    expect(source.writes).toEqual([
      'email purchase_order.spend?supplier=s1 day',
      'email purchase_order.spend?supplier=s1 month',
      'email now m1',
      'no email m1',
    ]);
  });

  it('says why one was not sent, and is not there without a mail server', async () => {
    await open([
      {
        id: 'm9',
        object: 'purchase_order',
        view: 'gone',
        query: '',
        every: 'week',
        skip_empty: false,
        next_run_at: '2026-12-28T05:00:00.000Z',
        last_sent_at: null,
        problem: "no report 'gone' on purchase_order",
      },
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Email me' }));
    expect(await screen.findByText(/The last one was not sent: no report 'gone'/)).toBeTruthy();
    cleanup();
    await open();
    expect(screen.queryByRole('button', { name: 'Email me' })).toBeNull();
  });
});

describe('shares (faz-18/01)', () => {
  // The rows and numbers of `open_share` in packages/core/src/data/report.test.ts.
  const sale = (n: number, region: string | null, amount: string, open: boolean) =>
    ({ id: `s${n}`, record_name: `S-${n}`, version: 1, region, amount, open }) as DocLike;
  const rows = [
    sale(1, 'north', '10.50', true),
    sale(2, 'north', '4.25', true),
    sale(3, 'south', '7.00', true),
    sale(4, 'south', '7', true),
    sale(5, null, '1', true),
    sale(6, 'north', '9.99', false),
  ];
  const spec = loadSpec([
    { path: 'app.yaml', text: 'app: rep\nroles: [boss]\n' },
    {
      path: 'objects/sale.yaml',
      text: 'object: sale\nfields: { region: { type: select, options: [north, south] }, amount: decimal, open: bool }\npermissions: { boss: all }\n',
    },
    {
      path: 'views/sale.yaml',
      text: 'object: sale\nviews:\n  s: { type: report, group_by: [region], totals: true, chart: bar, measures: ["share where open=true", "share where amount[gt]=5 of open=true"] }\n',
    },
  ]).model!;

  it('shows the numbers of the database as percent', async () => {
    const source = fakeSource({
      model: spec,
      roles: ['boss'],
      signedIn: true,
      records: { sale: rows },
    });
    const vm = await loadReportView(source, spec, 'sale', 's', '', { lang: 'en' });
    expect(vm.columns.map((c) => c.label)).toEqual([
      'Region',
      'Share (open=true)',
      'Share (amount[gt]=5 of open=true)',
    ]);
    expect(vm.rows.map((r) => r.cells)).toEqual([
      ['North', '66.7%', '50%'],
      ['South', '100%', '100%'],
      ['(none)', '100%', '0%'],
    ]);
    expect(vm.totals).toEqual(['83.3%', '60%']);
    expect(vm.chartModel?.points.map((p) => p.text)).toEqual(['66.7%', '100%', '100%']);
    const tr = await loadReportView(source, spec, 'sale', 's', '', { lang: 'tr' });
    expect(tr.totals).toEqual(['%83,3', '%60']);
    const none = await loadReportView(source, spec, 'sale', 's', 'open=false', { lang: 'en' });
    expect(none.rows[0]!.cells).toEqual(['North', '0%', '—']);
  });
});

describe('report model', () => {
  it('filters a group: value, date range, no value', () => {
    expect(groupFilter({ name: 'status', type: 'select' }, undefined, 'draft')).toBe(
      'status=draft',
    );
    expect(groupFilter({ name: 'order_date', type: 'date' }, 'month', '2027-01-01')).toBe(
      'order_date[gte]=2027-01-01&order_date[lt]=2027-02-01',
    );
    expect(groupFilter({ name: 'supplier', type: 'link' }, undefined, null)).toBe(
      'supplier[null]=true',
    );
  });

  it('builds subtotals, totals, the chart and the CSV', async () => {
    const source = fakeSource({ model, roles: ['buyer'], signedIn: true, records: records() });
    const vm = await loadReportView(source, model, 'purchase_order', 'spend', '', { lang: 'en' });
    expect(vm.sections?.map((s) => [s.label, ...s.subtotal])).toEqual([
      ['Bolt Co', '1', '€200.00'],
      ['Acme', '3', '€160.50'],
    ]);
    expect(vm.totals).toEqual(['4', '€360.50']);
    // The chart shows what the report is sorted by, in that order; without a sort the first measure.
    const points = (x: typeof vm) => x.chartModel?.points.map((p) => `${p.label} ${p.text}`);
    expect(points(vm)).toEqual(['Bolt Co €200.00', 'Acme €160.50']);
    const plain = structuredClone(model);
    const po = plain.views!.find((x) => x.object === 'purchase_order' && x.name === 'spend')!;
    delete (po as { sort?: string }).sort;
    const first = await loadReportView(source, plain, 'purchase_order', 'spend', '', {
      lang: 'en',
    });
    expect(points(first)).toEqual(['Acme 3', 'Bolt Co 1']);
    expect(vm.rows[0]!.href).toBe(
      '/purchase_order?status[ne]=cancelled&replaced_by[null]=true&supplier=s1&order_date[gte]=2027-01-01&order_date[lt]=2027-02-01',
    );
    expect(reportCsv(vm).split('\r\n')).toEqual([
      '﻿Supplier,Order date,Orders,Spend',
      'Acme,Jan 2027,2,€150.50',
      'Acme,Feb 2027,1,€10.00',
      'Bolt Co,Jan 2027,1,€200.00',
      'Total,,4,€360.50',
      '',
    ]);
    vm.rows[0]!.cells[0] = '=HYPERLINK("x")';
    expect(reportCsv(vm).split('\r\n')[1]).toBe(`"'=HYPERLINK(""x"")",Jan 2027,2,€150.50`);
  });
});

describe('report screen', () => {
  it('is a view tab and shows the grouped table with subtotals and a chart', async () => {
    setup('/purchase_order');
    await userEvent.click(await screen.findByRole('link', { name: 'Spend by supplier' }));
    const table = await screen.findByRole('table', { name: 'Spend by supplier' });
    expect(bodyRows(table)).toEqual([
      '▾Bolt Co||1|€200.00',
      '|Jan 2027|1|€200.00',
      '▾Acme||3|€160.50',
      '|Jan 2027|2|€150.50',
      '|Feb 2027|1|€10.00',
      'Total|4|€360.50',
    ]);
    expect(screen.getByRole('img', { name: /Bolt Co €200.00, Acme €160.50/ })).toBeTruthy();
  });

  it('collapses a group and links rows to their records', async () => {
    setup();
    const table = await screen.findByRole('table', { name: 'Spend by supplier' });
    await userEvent.click(within(table).getByRole('button', { name: 'Collapse Acme' }));
    expect(bodyRows(table)).toEqual([
      '▾Bolt Co||1|€200.00',
      '|Jan 2027|1|€200.00',
      '▸Acme||3|€160.50',
      'Total|4|€360.50',
    ]);
    const link = within(table).getByRole('link', { name: 'Records of Bolt Co · Jan 2027' });
    expect(link.getAttribute('href')).toBe(
      '/purchase_order?status[ne]=cancelled&replaced_by[null]=true&supplier=s2&order_date[gte]=2027-01-01&order_date[lt]=2027-02-01',
    );
  });

  it('applies runtime filters from the URL and exports the result', async () => {
    const source = setup('/purchase_order/views/spend?status=cancelled');
    const table = await screen.findByRole('table', { name: 'Spend by supplier' });
    await waitFor(() =>
      expect(bodyRows(table)).toEqual([
        '▾Bolt Co||1|€999.00',
        '|Jan 2027|1|€999.00',
        'Total|1|€999.00',
      ]),
    );
    expect(source.calls).toContain('_reports/purchase_order/spend?status=cancelled');
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(
      (await screen.findByRole('menuitem', { name: 'Excel (.xlsx)' })).getAttribute('href'),
    ).toBe('/report/purchase_order/spend?status=cancelled&format=xlsx&lang=en');
    expect(screen.getByRole('menuitem', { name: 'PDF' }).getAttribute('href')).toBe(
      '/report/purchase_order/spend?status=cancelled&format=pdf&lang=en',
    );
    const csv = screen.getByRole('menuitem', { name: 'CSV' });
    expect(csv.getAttribute('download')).toBe('purchase_order-spend.csv');
    expect(decodeURIComponent(csv.getAttribute('href')!)).toContain('Bolt Co,Jan 2027,1');
  });

  it('speaks Turkish', async () => {
    localStorage.setItem('specdesk.prefs', JSON.stringify({ lang: 'tr' }));
    setup();
    const table = await screen.findByRole('table', { name: 'Tedarikçiye göre harcama' });
    expect(within(table).getByRole('button', { name: 'Acme daralt' })).toBeTruthy();
    expect(bodyRows(table).at(-1)).toBe('Toplam|4|€360,50');
  });
});

describe('a cross table (faz-30/04)', () => {
  it('shows months across, its first column in view, and leads from a cell to its records', async () => {
    setup('/purchase_order/views/spend_by_month');
    const table = await screen.findByRole('table', { name: 'Spend by month' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((x) => x.textContent),
    ).toEqual(['Supplier', 'Jan 2027', 'Feb 2027', 'Total']);
    expect(bodyRows(table)).toEqual([
      'Acme|€150.50|€10.00|€160.50',
      'Bolt Co|€200.00||€200.00',
      'Total|€350.50|€10.00|€360.50',
    ]);
    const first = within(table).getByRole('rowheader', { name: /Acme/ }).className;
    expect(first).toContain('sticky');
    // A long name goes on in the next line; else it would run over the amounts.
    expect(first).not.toContain('whitespace-nowrap');
    expect(screen.getByText('In the cells: Spend')).toBeTruthy();
    await userEvent.click(
      within(table).getByRole('link', { name: 'Records of Acme · Feb 2027: €10.00' }),
    );
    expect(await screen.findByText('PO-3')).toBeTruthy();
    expect(screen.queryByText('PO-1')).toBeNull();
  });
});
