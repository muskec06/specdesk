// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DocLike } from '../model/source.js';
import { fakeSource, type FakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

// The purchasing example with its views: supplier `browse` (master-detail), related
// purchase orders on supplier and request forms, `filter: active=true` on order.supplier.
let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

beforeEach(() => {
  localStorage.clear();
});

const suppliers = (): DocLike[] => [
  { id: 's1', record_name: 'SUP-1', version: 1, supplier_name: 'Acme Tools', active: true },
  { id: 's2', record_name: 'SUP-2', version: 1, supplier_name: 'Bolt & Co', active: true },
  { id: 's3', record_name: 'SUP-3', version: 1, supplier_name: 'Closed Ltd', active: false },
];
const orders = (): DocLike[] => [
  {
    id: 'p1',
    record_name: 'PO-1',
    version: 1,
    supplier: 's1',
    order_date: '2027-01-02',
    status: 'draft',
  },
  {
    id: 'p2',
    record_name: 'PO-2',
    version: 1,
    supplier: 's1',
    order_date: '2027-01-05',
    status: 'sent',
  },
  {
    id: 'p3',
    record_name: 'PO-3',
    version: 1,
    supplier: 's2',
    order_date: '2027-01-03',
    status: 'draft',
  },
];

function setup(path: string, roles = ['buyer']): FakeSource {
  const source = fakeSource({
    model,
    roles,
    signedIn: true,
    records: { supplier: suppliers(), purchase_order: orders() },
  });
  render(<App source={source} initialPath={path} />);
  return source;
}

const selected = () =>
  within(screen.getByRole('listbox', { name: 'Supplier' }))
    .getAllByRole('option')
    .filter((o) => o.getAttribute('aria-selected') === 'true')
    .map((o) => o.querySelector('span')?.textContent);

describe('master-detail', () => {
  it('opens the picked record next to the list and follows the arrow keys', async () => {
    setup('/supplier/views/browse');
    const list = await screen.findByRole('listbox', { name: 'Supplier' });
    expect(
      within(list)
        .getAllByRole('option')
        .map((o) => o.querySelector('span')?.textContent),
    ).toEqual(['Acme Tools', 'Bolt & Co', 'Closed Ltd']);
    expect(screen.getByText('Pick a record on the left')).toBeTruthy();
    await userEvent.click(within(list).getByText('Bolt & Co'));
    expect(await screen.findByRole('heading', { name: 'Bolt & Co', level: 1 })).toBeTruthy();
    expect(selected()).toEqual(['Bolt & Co']);

    list.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(await screen.findByRole('heading', { name: 'Closed Ltd', level: 1 })).toBeTruthy();
    expect(selected()).toEqual(['Closed Ltd']);
    await userEvent.keyboard('{Home}');
    expect(await screen.findByRole('heading', { name: 'Acme Tools', level: 1 })).toBeTruthy();
    // The view tabs link back to the list.
    const tabs = screen.getByRole('navigation', { name: 'Views' });
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['All', 'Browse']);
  });

  it('asks before leaving unsaved edits', async () => {
    setup('/supplier/views/browse/s1');
    await screen.findByRole('heading', { name: 'Acme Tools', level: 1 });
    await userEvent.type(screen.getByLabelText('Phone'), '555');
    await userEvent.click(screen.getByText('Bolt & Co'));
    expect(await screen.findByRole('dialog', { name: /unsaved/i })).toBeTruthy();
  });
});

describe('related lists', () => {
  it('lists linking records on the form and creates one with the link pre-filled', async () => {
    const source = setup('/supplier/s1');
    const region = await screen.findByRole('region', { name: 'Purchase Order' });
    const table = within(region).getByRole('table', { name: 'Purchase Order' });
    expect(
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.textContent),
    ).toEqual([
      expect.stringMatching(/^PO-2Jan 5, 2027Sent to supplier/),
      expect.stringMatching(/^PO-1Jan 2, 2027Draft/),
    ]);
    expect(source.calls).toContain('purchase_order?supplier=s1&sort=-order_date&limit=5');
    expect(within(region).getByRole('link', { name: 'All (2)' }).getAttribute('href')).toBe(
      '/purchase_order?supplier=s1',
    );
    await userEvent.click(within(region).getByRole('link', { name: 'New Purchase Order' }));
    await screen.findByRole('heading', { name: 'New Purchase Order' });
    expect(screen.getByRole('combobox', { name: 'Supplier' })).toHaveProperty(
      'value',
      'Acme Tools',
    );
    // Pre-filled values are the starting point, not unsaved edits: leaving does not ask.
    const main = within(screen.getByRole('main'));
    await userEvent.click(main.getByRole('link', { name: 'Purchase Order' }));
    expect(await screen.findByRole('table', { name: 'Purchase Order' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('hides the create link without create permission', async () => {
    setup('/supplier/s1', ['approver']);
    const region = await screen.findByRole('region', { name: 'Purchase Order' });
    expect(within(region).queryByRole('link', { name: /^New/ })).toBeNull();
  });
});

describe('link filter', () => {
  it('offers only records that match the field filter', async () => {
    const source = setup('/purchase_order/new');
    await screen.findByRole('heading', { name: 'New Purchase Order' });
    await userEvent.click(screen.getByRole('combobox', { name: 'Supplier' }));
    await waitFor(() =>
      expect(
        within(screen.getByRole('listbox'))
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['Acme ToolsSUP-1', 'Bolt & CoSUP-2']),
    );
    expect(source.calls).toContain('supplier?active=true&limit=10');
  });
});
