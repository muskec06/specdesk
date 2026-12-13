// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addPeriods, loadDashboard, periodLabel, periodStart } from '../model/dashboard.js';
import type { DocLike } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderDashboard } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

beforeEach(() => {
  localStorage.clear();
});

// Dates around "now" so the KPI period comparison has data in both months.
const now = new Date();
const day = (monthsBack: number) =>
  addPeriods(periodStart(now, 'month'), 'month', -monthsBack).toISOString().slice(0, 10);
const orders: DocLike[] = [
  {
    id: 'p1',
    record_name: 'PO-1',
    version: 1,
    status: 'draft',
    order_date: day(0),
    grand_total: '100.00',
  },
  {
    id: 'p2',
    record_name: 'PO-2',
    version: 1,
    status: 'sent',
    order_date: day(0),
    grand_total: '50.00',
  },
  {
    id: 'p3',
    record_name: 'PO-3',
    version: 1,
    status: 'draft',
    order_date: day(0),
    grand_total: '25.00',
  },
  {
    id: 'p4',
    record_name: 'PO-4',
    version: 1,
    status: 'sent',
    order_date: day(1),
    grand_total: '10.00',
  },
  {
    id: 'p5',
    record_name: 'PO-5',
    version: 1,
    status: 'cancelled',
    order_date: day(1),
    grand_total: '999.00',
  },
];
const requests: DocLike[] = [
  { id: 'r1', record_name: 'PR-1', version: 1, subject: 'Gloves', status: 'submitted' },
  { id: 'r2', record_name: 'PR-2', version: 1, subject: 'Desk', status: 'draft' },
];

function source(roles: string[]) {
  return fakeSource({
    model,
    roles,
    signedIn: true,
    records: { purchase_order: orders, purchase_request: requests, supplier: [] },
  });
}

describe('dashboard', () => {
  it('shows KPIs with the previous period, charts and a mini list', async () => {
    render(<App source={source(['buyer'])} initialPath="/p/overview" />);
    await screen.findByRole('heading', { name: 'Overview', level: 1 });
    const kpi = await screen.findByRole('link', { name: /^Orders this month/ });
    expect(kpi.textContent).toBe('Orders this month3▲ +50% previous month: 2');
    expect(screen.getByRole('link', { name: /^Order value/ }).textContent).toBe(
      'Order value€185.00',
    );
    const status = screen.getByRole('region', { name: 'Orders by status' });
    expect(within(status).getByRole('img').getAttribute('aria-label')).toBe(
      'Orders by status: Draft 2, Sent to supplier 2, Cancelled 1',
    );
    const waiting = screen.getByRole('region', { name: 'Waiting for approval' });
    expect(within(waiting).getByRole('link', { name: 'PR-1' })).toBeTruthy();
    expect(within(waiting).queryByText('Desk')).toBeNull();
    expect(screen.getByRole('link', { name: 'New order' }).getAttribute('href')).toBe(
      '/purchase_order/new',
    );
  });

  it('leaves out blocks of objects the user may not read', async () => {
    const src = source(['buyer']);
    src.records['purchase_request'] = requests;
    const vm = await loadDashboard(
      src,
      {
        ...model,
        objects: model.objects.map((o) =>
          o.name === 'purchase_request' ? { ...o, permissions: {} } : o,
        ),
      },
      model.pages!.find((p) => p.name === 'overview')!,
      {
        lang: 'en',
        roles: ['buyer'],
      },
    );
    expect(vm.blocks.map((b) => ('label' in b ? b.label : b.kind))).toEqual([
      'Orders this month',
      'Order value',
      'Active suppliers',
      'Orders by status',
      'Orders per month',
      'links',
    ]);
    const text = renderDashboard(vm);
    expect(text.split('\n')[0]).toBe('[page overview] Overview');
    expect(text).toContain('# Active suppliers: 0');
  });

  it('labels date groups by unit', () => {
    expect(periodLabel('2027-03-01', 'month', 'en')).toBe('Mar 2027');
    expect(periodLabel('2027-04-01', 'quarter', 'tr')).toBe('Q2 2027');
    expect(periodLabel('2027-01-04', 'week', 'en')).toBe('Week of Jan 4, 2027');
    expect(periodStart(new Date('2027-01-07T10:00:00Z'), 'week').toISOString()).toBe(
      '2027-01-04T00:00:00.000Z',
    );
  });
});
