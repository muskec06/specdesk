// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import { chooseFilter, pageFilters, periodDays } from '../model/page-filters.js';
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
const B = '0195b1d0-0000-7000-8000-00000000000b';
const now = new Date('2026-05-20T09:00:00Z');
const order = (n: number, order_date: string, supplier: string, total: number): DocLike => ({
  id: `0195b1d0-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`,
  record_name: `PO-${n}`,
  version: 1,
  status: 'sent',
  order_date,
  supplier,
  grand_total: total.toFixed(2),
});
const records = {
  purchase_order: [
    order(1, '2026-05-04', A, 100),
    order(2, '2026-05-06', B, 20),
    order(3, '2026-04-10', A, 7),
    order(4, '2026-02-10', A, 3),
  ],
  purchase_request: [
    { id: 'r1', record_name: 'PR-1', version: 1, status: 'submitted', request_date: '2026-05-01' },
  ],
  supplier: [
    { id: A, record_name: 'S-1', version: 1, supplier_name: 'Acme', active: true },
    { id: B, record_name: 'S-2', version: 1, supplier_name: 'Bolt', active: true },
  ],
};
const source = (roles = ['buyer']) => fakeSource({ model, roles, signedIn: true, records });
const page = () => model.pages!.find((p) => p.name === 'overview')!;
const o = { lang: 'en' as const, roles: ['buyer'], now };
const text = async (query: string, m = model, p = page()) =>
  renderDashboard(await loadDashboard(source(), m, p, o, query));

describe('filters of a page (faz-30/02a)', () => {
  it('narrow every block, inside sections and tabs too', async () => {
    const all = await text('');
    expect(all).toContain('filters: Period: All (?period=) · Supplier: All (?supplier=)');
    expect(all).toContain('# Order value: €130.00');
    const some = await text(`?period=this_quarter&supplier=${A}`);
    expect(some).toContain(
      `filters: Period: This quarter (?period=this_quarter) · Supplier: Acme (?supplier=${A})`,
    );
    expect(some).toContain('# Order value: €107.00');
    expect(some).toMatch(/\| Sent to supplier \| +2 \|/);
    expect(some).toContain('[list purchase_order] 2 of 2');
    expect(some).toContain('# Active suppliers: 1\n(not filtered by Period)');
    expect(some).toContain('(not filtered by Supplier)');
    expect(all).not.toContain('not filtered');
  });

  it('gives a tile with a period the chosen one, compared with the one before', async () => {
    expect(await text('')).toContain('# Orders in the period: 2 (this month; previous 1, +100%)');
    expect(await text('?period=this_quarter')).toContain(
      '# Orders in the period: 3 (This quarter; previous 1, +200%)\ntrend: 0 0 0 0 0 0 1 3',
    );
    // As many days before them; no trend of such stretches.
    expect(await text('?period=2026-05-01..2026-05-31')).toContain(
      '# Orders in the period: 2 (May 1, 2026 – May 31, 2026; previous 1, +100%)\n# Order value',
    );
  });

  it('leads to lists with the choice', async () => {
    const vm = await loadDashboard(source(), model, page(), o, `period=last_month&supplier=${A}`);
    const href = (i: number) => (vm.blocks[i] as { href: string }).href;
    expect(href(0)).toBe(
      `/purchase_order?supplier=${A}&replaced_by[null]=true&order_date[gte]=2026-04-01&order_date[lt]=2026-05-01`,
    );
    expect(href(1)).toContain(`order_date[gte]=2026-04-01&order_date[lt]=2026-05-01&supplier=${A}`);
  });

  it('takes a default until the address says otherwise, and drops what cannot be', () => {
    const p = { ...page(), filters: page().filters!.map((f) => ({ ...f })) };
    p.filters[0]!.default = 'this_month';
    const value = (q: string) => pageFilters(model, p, q, o).map((f) => f.value);
    expect(value('')).toEqual(['this_month', '']);
    expect(value('period=')).toEqual(['', '']);
    expect(value('period=soon&supplier=acme')).toEqual(['', '']);
    expect(chooseFilter(p, 'supplier=x', 'period', '')).toBe('supplier=x&period=');
    expect(chooseFilter(p, 'period=', 'period', 'this_month')).toBe('');
    expect(periodDays('last_quarter', model, o)).toEqual({ from: '2026-01-01', to: '2026-03-31' });
  });

  it('offers nothing a role may not read', () => {
    const closed: SpecModel = {
      ...model,
      objects: model.objects.map((d) =>
        d.name === 'supplier' ? { ...d, permissions: { admin: { ops: ['read'] } } } : d,
      ) as SpecModel['objects'],
    };
    expect(pageFilters(closed, page(), '', o).map((f) => f.name)).toEqual(['period']);
  });

  it('is chosen on the page and stands in its address', async () => {
    render(<App source={source()} initialPath={`/p/overview?supplier=${A}`} />);
    const bar = await screen.findByRole('group', { name: 'Filters' });
    const supplier = within(bar).getByRole('combobox', { name: 'Supplier' });
    await waitFor(() => expect((supplier as HTMLInputElement).value).toBe('Acme'));
    expect(screen.getByRole('link', { name: /^Order value/ }).textContent).toContain('110.00');

    await userEvent.click(supplier);
    await userEvent.click(await screen.findByRole('option', { name: /Bolt/ }));
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /^Order value/ }).textContent).toContain('20.00'),
    );
    expect(screen.getByRole('link', { name: /^Order value/ }).getAttribute('href')).toContain(B);

    const period = within(bar).getByRole('combobox', { name: 'Period' });
    await userEvent.selectOptions(period, 'Between two days …');
    fireEvent.change(await within(bar).findByLabelText('Period, from'), {
      target: { value: '2026-05-01' },
    });
    fireEvent.change(within(bar).getByLabelText('Period, to'), { target: { value: '2026-05-05' } });
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /^Order value/ }).getAttribute('href')).toContain(
        'order_date[lt]=2026-05-06',
      ),
    );
    await userEvent.click(within(bar).getByRole('button', { name: 'Reset' }));
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /^Order value/ }).textContent).toContain('130.00'),
    );
  });

  it('chooses a text from the values there are (faz-37/04)', async () => {
    const firm = { name: 'firm', kind: 'value' as const, on: { supplier: 'supplier_name' } };
    const suppliers = {
      kind: 'kpi' as const,
      object: 'supplier',
      measure: 'count',
      span: 1,
      spanMd: 1,
      label: { en: 'Firms' },
    };
    const more: SpecModel = {
      ...model,
      pages: model.pages!.map((p) =>
        p.name === 'overview' ? { ...p, filters: [firm], blocks: [suppliers] } : p,
      ),
    };
    const app = (path: string) =>
      render(
        <App
          source={fakeSource({ model: more, roles: ['buyer'], signedIn: true, records })}
          initialPath={path}
        />,
      );
    app('/p/overview?firm=Zed');
    const bar = await screen.findByRole('group', { name: 'Filters' });
    const choice = within(bar).getByRole('combobox', { name: 'Name' });
    // What the address asks for is there before its values are, and with them.
    expect(choice).toHaveProperty('value', 'Zed');
    const offered = () => [...choice.querySelectorAll('option')].map((x) => x.textContent);
    await waitFor(() => expect(offered()).toEqual(['All', 'Acme', 'Bolt', 'Zed']));
    const tile = () => screen.getByRole('link', { name: /^Firms/ });
    expect(tile().textContent).toContain('0');
    await userEvent.selectOptions(choice, 'Acme');
    await waitFor(() => expect(tile().getAttribute('href')).toContain('supplier_name=Acme'));
    await waitFor(() => expect(tile().textContent).toContain('1'));
    await waitFor(() => expect(offered()).toEqual(['All', 'Acme', 'Bolt']));
  });

  it('names the record a list was opened with', async () => {
    render(<App source={source()} initialPath={`/purchase_order?supplier=${A}`} />);
    expect(await screen.findByText('Supplier is Acme')).toBeTruthy();
  });
});
