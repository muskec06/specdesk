// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocLike } from '../model/source.js';
import { fakeSource, type FakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

beforeEach(() => {
  localStorage.clear();
  // jsdom has no media queries: answer as a 390 px screen would.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(width < 40rem)',
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => vi.unstubAllGlobals());

const orders = (): DocLike[] => [
  {
    id: 'p1',
    record_name: 'PO-1',
    version: 1,
    supplier: 's1',
    status: 'draft',
    order_date: '2027-01-14',
    lines: [
      { item: 'i1', quantity: 2, unit_price: '5.00' },
      { item: 'i1', quantity: 3, unit_price: '7.00' },
    ],
  },
  {
    id: 'p2',
    record_name: 'PO-2',
    version: 1,
    supplier: 's1',
    status: 'sent',
    order_date: '2027-01-08',
  },
];

function setup(path: string): FakeSource {
  const source = fakeSource({
    model,
    roles: ['buyer'],
    signedIn: true,
    records: {
      purchase_order: orders(),
      supplier: [{ id: 's1', record_name: 'SUP-1', version: 1, supplier_name: 'Acme Tools' }],
      item: [{ id: 'i1', record_name: 'ITM-1', version: 1, item_code: 'B-10', item_name: 'Bolt' }],
    },
  });
  render(<App source={source} initialPath={path} />);
  return source;
}

describe('phone layout', () => {
  it('shows a list as cards that can be sorted and selected', async () => {
    const source = setup('/purchase_order');
    const link = await screen.findByRole('link', { name: 'PO-1' });
    expect(screen.queryByRole('table')).toBeNull();
    const card = link.closest('li')!;
    expect(card.textContent).toContain('Acme Tools');
    expect(within(card).getByText('Order date').nextElementSibling?.textContent).toBe(
      'Jan 14, 2027',
    );
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), '-order_date');
    await waitFor(() =>
      expect(source.calls.some((c) => c.includes('sort=-order_date'))).toBe(true),
    );
    await userEvent.click(await screen.findByRole('checkbox', { name: /PO-1/ }));
    expect(screen.getByRole('checkbox', { name: 'Select all rows on this page' })).toBeTruthy();
  });

  it('keeps the lesser list tools behind one button', async () => {
    setup('/purchase_order');
    const more = await screen.findByRole('button', { name: 'More tools' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
  });

  it('edits child rows as cards with the same names as in the table', async () => {
    setup('/purchase_order/p1');
    const quantity = await screen.findByRole('textbox', { name: 'Quantity 1' });
    const list = quantity.closest('ol')!;
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Remove row 1' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Add row' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });

  it('lists the records of the picked day under the month', async () => {
    setup('/purchase_order/views/schedule?_at=2027-01-14');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Thursday, January 14, 2027, records: 1' }),
    );
    const day = screen.getByRole('region', { name: 'Thursday, January 14, 2027' });
    expect(within(day).getByRole('link', { name: /PO-1/ }).getAttribute('href')).toBe(
      '/purchase_order/p1',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Friday, January 15, 2027, records: 0' }),
    );
    expect(screen.getByText('Nothing on this day.')).toBeTruthy();
  });

  it('lists the records of a time line by their start', async () => {
    setup('/purchase_order/views/deliveries?_at=2027-01-14');
    const link = await screen.findByRole('link', { name: /PO-1/ });
    expect(link.textContent).toContain('Jan 14, 2027 – ');
    expect(link.textContent).toContain('Acme Tools');
  });

  it('moves a board card from its menu, only to columns that take it', async () => {
    const source = setup('/purchase_order/views/board');
    await userEvent.click(await screen.findByRole('button', { name: 'Move PO-1' }));
    const items = screen.getAllByRole('menuitem').map((i) => i.textContent);
    expect(items).toContain('Pending approval');
    expect(items).not.toContain('Received');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Pending approval' }));
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: /^Pending approval/ })).getByText('PO-1'),
      ).toBeTruthy(),
    );
    expect(source.calls.length).toBeGreaterThan(0);
  });

  it('opens the menu as a dialog with the account actions, closed by Escape', async () => {
    setup('/purchase_order');
    await userEvent.click(await screen.findByRole('button', { name: 'Menu' }));
    const menu = screen.getByRole('dialog', { name: 'Menu' });
    expect(within(menu).getByRole('button', { name: 'Sign out' })).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
