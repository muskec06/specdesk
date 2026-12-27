// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type PageDef, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import { chooseFilter } from '../model/page-filters.js';
import { choosePick, pickOf, pickValue } from '../model/picks.js';
import type { DocLike } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderDashboard } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
  await import('./dashboard.js');
});
beforeEach(() => localStorage.clear());

const A = '0195b1d0-0000-7000-8000-00000000000a';
const now = new Date('2026-05-20T09:00:00Z');
const order = (n: number, order_date: string, status: string, total: number): DocLike => ({
  id: `0195b1d0-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`,
  record_name: `PO-${n}`,
  version: 1,
  status,
  order_date,
  supplier: A,
  grand_total: total.toFixed(2),
});
const records = {
  purchase_order: [
    order(1, '2026-05-04', 'sent', 100),
    order(2, '2026-05-06', 'draft', 20),
    order(3, '2026-04-10', 'sent', 7),
  ],
  purchase_request: [
    { id: 'r1', record_name: 'PR-1', version: 1, status: 'submitted', request_date: '2026-04-01' },
    { id: 'r2', record_name: 'PR-2', version: 1, status: 'submitted', request_date: '2026-05-01' },
  ],
  supplier: [{ id: A, record_name: 'S-1', version: 1, supplier_name: 'Acme', active: true }],
};
const source = () => fakeSource({ model, roles: ['buyer'], signedIn: true, records });
const page = () => model.pages!.find((p) => p.name === 'overview')!;
const o = { lang: 'en' as const, roles: ['buyer'], now };
const text = async (query: string, p: PageDef = page()) =>
  renderDashboard(await loadDashboard(source(), model, p, o, query));
const APRIL = '_pick=purchase_order.order_date@month:2026-04-01';

describe('a part of a chart (faz-30/03)', () => {
  it('narrows the blocks of its object and leaves its own chart whole', async () => {
    const all = await text('');
    expect(all).toContain('# Order value: €127.00');
    expect(all).toMatch(/narrows the page: \?_pick=purchase_order\.status:(draft\|sent)/);
    const some = await text('?_pick=purchase_order.status:sent');
    expect(some).toContain('# Order value: €107.00');
    expect(some).toMatch(/narrowed to Status: .+ \(\/purchase_order\?.*status=sent/);
    expect(some).toMatch(/\| \* \S.*\|\s+2 \|/);
    expect(some).toMatch(/\| Draft\s+\|\s+1 \|/);
    // Requests have a status too, but it is another one: they say that they do not follow.
    expect(some).toMatch(/# Requests to approve: 2\n\(not filtered by Status: /);
  });

  it('narrows other objects where a filter of the page ties the fields', async () => {
    const april = await text(`?${APRIL}`);
    expect(april).toContain('# Requests to approve: 1');
    // A number that counts by the same date shows the month and the one before.
    expect(april).toMatch(/# Orders in the period: 1 \(Order date: Apr 2026; previous 0/);
    const free = { ...page(), filters: [] };
    expect(await text(`?${APRIL}`, free)).toMatch(
      /# Requests to approve: 2\n\(not filtered by Order date: Apr 2026\)/,
    );
    // Together with a filter.
    expect(await text(`?supplier=${A}&_pick=purchase_order.status:draft`)).toContain(
      '# Order value: €20.00',
    );
  });

  it('stands in the address, and only parts that are there do', () => {
    const at = (q: string) => pickOf(model, page(), q, o);
    expect(at('_pick=purchase_order.status:draft')).toMatchObject({ key: 'draft' });
    expect(at('_pick=purchase_order.status')).toMatchObject({ key: null });
    for (const bad of [
      'purchase_order.status:nope',
      'purchase_order.order_date@month:x',
      'purchase_order.order_date@week:2026-04-01',
      'supplier.active:true',
    ])
      expect(at(`_pick=${bad}`)).toBeUndefined();
    expect(at('')).toBeUndefined();
    expect(pickValue('a.b', null)).toBe('a.b');
    expect(choosePick('period=this_year&_pick=a.b:c', '')).toBe('period=this_year');
    // Another period: a month picked before it says nothing any more, a status does.
    expect(chooseFilter(page(), APRIL, 'period', 'last_year')).toBe('period=last_year');
    expect(chooseFilter(page(), '_pick=a.b:c', 'period', 'last_year')).toContain('_pick');
  });

  it('is chosen by click and by keys, and taken back', async () => {
    const user = userEvent.setup();
    render(<App source={source()} initialPath="/p/overview" />);
    const chart = await screen.findByRole('region', { name: 'Orders by status' });
    expect(screen.getByText(/Choose a part of a chart/)).toBeTruthy();
    const all = () => within(chart).getAllByRole('button');
    const buttons = () => all().filter((x) => x.dataset['part']);
    const parts = buttons();
    expect(parts.map((p) => p.getAttribute('tabindex'))).toEqual(['0', '-1']);
    await user.click(parts[0]!);
    const said = screen.getByRole('status');
    await waitFor(() => expect(said.textContent).toBe('Narrowed to Status: Draft'));
    await screen.findByText('€20.00');
    const now0 = buttons();
    expect(now0.map((p) => p.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    // Arrows go to the next part, Enter chooses it, once more takes it back.
    now0[0]!.focus();
    await user.keyboard('{ArrowRight}{Enter}');
    await waitFor(() => expect(said.textContent).not.toMatch(/Draft/));
    expect(document.activeElement).toBe(buttons()[1]);
    await user.keyboard(' ');
    await screen.findByText(/Choose a part of a chart/);
    // The table under the chart offers the same, for a thumb.
    const row = all().find((x) => x.textContent === 'Draft')!;
    await user.click(row);
    await waitFor(() => expect(said.textContent).toBe('Narrowed to Status: Draft'));
    expect(row.getAttribute('aria-pressed')).toBe('true');
    await user.click(row);
    await screen.findByText(/Choose a part of a chart/);
    // A month in the other chart, taken back from the line above.
    const line = screen.getByRole('region', { name: 'Orders per month' });
    await user.click(await within(line).findByRole('button', { name: /^Apr 2026: 1 · \S/ }));
    await waitFor(() => expect(said.textContent).toBe('Narrowed to Order date: Apr 2026'));
    await user.click(screen.getByRole('button', { name: 'Show all' }));
    await screen.findByText(/Choose a part of a chart/);
  });

  it('opens a month to its weeks and comes back, by keys', async () => {
    const user = userEvent.setup();
    render(<App source={source()} initialPath="/p/overview" />);
    const chart = await screen.findByRole('region', { name: 'Orders per month' });
    const may = await within(chart).findByRole('button', { name: /^May 2026: 2/ });
    may.focus();
    await user.keyboard('{Enter}');
    const down = await within(chart).findByRole('button', { name: 'Weeks of May 2026' });
    down.focus();
    await user.keyboard('{Enter}');
    await within(chart).findByRole('button', { name: /^Week of May 4, 2026: 2/ });
    expect(chart.textContent).toContain('Orders per month · May 2026');
    expect(screen.getByRole('status').textContent).toBe('Narrowed to Order date: May 2026');
    // The keys are where the way back is.
    const back = within(chart).getByRole('button', { name: /Back to the months/ });
    await waitFor(() => expect(document.activeElement).toBe(back));
    await user.keyboard('{Enter}');
    const again = await within(chart).findByRole('button', { name: /^May 2026: 2/ });
    expect(again.getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(document.activeElement!.textContent).toBe('Weeks of May 2026'));
    await user.keyboard('{Enter}');
    await within(chart).findByRole('button', { name: /^Week of May 4, 2026: 2/ });
    await user.click(screen.getByRole('button', { name: 'Show all' }));
    await within(chart).findByRole('button', { name: /^Apr 2026: 1/ });
    await screen.findByText(/Choose a part of a chart/);
  });
});
