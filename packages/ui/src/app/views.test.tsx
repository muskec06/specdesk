// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DocLike } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

// The purchasing example with its views (views/purchase_order.yaml, views/_app.yaml),
// plus a second list view to show view tabs.
let model: SpecModel;

beforeAll(async () => {
  const m = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
  model = {
    ...m,
    views: [
      ...(m.views ?? []),
      {
        object: 'purchase_order',
        name: 'drafts',
        type: 'list',
        label: { en: 'Drafts', tr: 'Taslaklar' },
        filter: 'status=draft',
        columns: ['record_name', 'status'],
      },
    ],
  };
});

beforeEach(() => {
  localStorage.clear();
});

const orders: DocLike[] = Array.from({ length: 6 }, (_, k) => ({
  id: `po${k + 1}`,
  record_name: `PO-2027-0000${k + 1}`,
  version: 1,
  supplier: 's1',
  order_date: `2027-01-0${k + 1}`,
  status: k % 2 ? 'sent' : 'draft',
  approved_at: k % 2 ? '2027-01-10T08:00:00Z' : null,
}));

function setup(path: string) {
  const source = fakeSource({
    model,
    roles: ['buyer'],
    signedIn: true,
    records: {
      supplier: [{ id: 's1', record_name: 'SUP-00001', version: 1, supplier_name: 'Acme Tools' }],
      purchase_order: orders,
    },
  });
  render(<App source={source} initialPath={path} />);
  return source;
}

const headers = () =>
  within(screen.getByRole('table'))
    .getAllByRole('columnheader')
    .slice(1)
    .map((h) => h.textContent);

describe('configured views', () => {
  it('groups the navigation by the app menu', async () => {
    setup('/');
    const nav = await screen.findByRole('navigation', { name: /main/i });
    const groups = within(nav).getAllByRole('group');
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual([
      null,
      'Buying',
      'Master data',
    ]);
    expect(
      within(groups[0]!)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual(['/p/overview']);
    groups.shift();
    expect(
      within(groups[0]!)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Purchase Request', 'Purchase Order']);
    expect(
      within(groups[1]!)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Supplier', 'Contact', 'Item']);
  });

  it('lists the view columns with its default sort', async () => {
    const source = setup('/purchase_order');
    await screen.findByRole('table', { name: 'Purchase Order' });
    expect(headers()).toEqual([
      expect.stringMatching(/^Number/),
      'Supplier',
      expect.stringMatching(/^Order date/),
      'Delivery date',
      'Status',
      'Total',
    ]);
    // The counts above the list are asked for beside it.
    expect(source.calls.filter((c) => !c.includes('_aggregate')).at(-1)).toContain(
      'sort=-order_date,record_name',
    );
    expect(screen.getByRole('columnheader', { name: /Order date/ }).getAttribute('aria-sort')).toBe(
      'descending',
    );
    await userEvent.click(screen.getByRole('button', { name: /Order date/ }));
    await waitFor(() =>
      expect(source.calls.filter((c) => !c.includes('_aggregate')).at(-1)).toContain(
        'sort=order_date',
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: /Order date/ }));
    await waitFor(() => expect(source.calls.at(-1)).toContain('sort=-order_date'));
  });

  it('switches between list views with tabs; the view filter is not a chip', async () => {
    const source = setup('/purchase_order');
    await screen.findByRole('table');
    const tabs = screen.getByRole('navigation', { name: 'Views' });
    await userEvent.click(within(tabs).getByRole('link', { name: 'Drafts' }));
    await waitFor(() => expect(headers()).toEqual([expect.stringMatching(/^Number/), 'Status']));
    expect(source.calls.at(-1)).toContain('status=draft');
    await waitFor(() =>
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(4),
    );
    expect(screen.queryByRole('button', { name: /Remove filter/ })).toBeNull();
    const now = screen.getByRole('navigation', { name: 'Views' });
    expect(within(now).getByRole('link', { name: 'Drafts' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('lays the form out in sections and tabs', async () => {
    setup('/purchase_order/po2');
    await screen.findByRole('heading', { name: 'PO-2027-00002' });
    const regions = screen
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-labelledby'))
      .filter((id) => id?.startsWith('sec-')); // the comments panel is a region too
    expect(regions).toHaveLength(3);
    for (const name of ['Order', 'Items', 'Totals'])
      expect(screen.getByRole('heading', { name, level: 2 })).toBeTruthy();
    const tab = screen.getByRole('tab', { name: 'Approval and notes' });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel').textContent).toContain('Approved at');
  });

  it('shows a field only while its show_if rule matches', async () => {
    setup('/purchase_order/po1');
    await screen.findByRole('heading', { name: 'PO-2027-00001' });
    expect(screen.queryByText('Approved at')).toBeNull();
    expect(screen.getByText('Approved by')).toBeTruthy();
  });
});
