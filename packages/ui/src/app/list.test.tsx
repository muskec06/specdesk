// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SourceError, type DocLike, type ListPage } from '../model/source.js';
import { loadListView } from '../model/list-view.js';
import { fakeSource, type FakeSource } from '../testing/fake-source.js';
import { fakeUser } from '../testing/fake-parts.js';
import { withoutViews } from '../testing/fake-source.js';
import { renderList } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  model = withoutViews(
    (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing'))).model!,
  );
});

beforeEach(() => {
  localStorage.clear();
});

const suppliers: DocLike[] = [
  { id: 's1', record_name: 'SUP-00001', version: 1, supplier_name: 'Acme Tools' },
  { id: 's2', record_name: 'SUP-00002', version: 1, supplier_name: 'Bolt & Co' },
];
const orders: DocLike[] = Array.from({ length: 60 }, (_, k) => {
  const i = k + 1;
  return {
    id: `po${i}`,
    record_name: `PO-2027-${String(i).padStart(5, '0')}`,
    version: 1,
    supplier: i % 2 ? 's1' : 's2',
    order_date: `2027-01-${String((i % 28) + 1).padStart(2, '0')}`,
    status: i % 3 === 0 ? 'sent' : 'draft',
    subtotal: `${i}00.00`,
  };
});

function setup(
  path: string,
  roles = ['buyer'],
  extra: Partial<Parameters<typeof fakeSource>[0]> = {},
) {
  const source = fakeSource({
    model,
    roles,
    signedIn: true,
    records: { supplier: suppliers, purchase_order: orders },
    ...extra,
  });
  render(<App source={source} initialPath={path} />);
  return source;
}

const lastCall = (s: FakeSource) => s.calls[s.calls.length - 1];
const dataRows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
const cellTexts = (row: HTMLElement) =>
  [...row.querySelectorAll('td')].slice(1).map((td) => td.textContent ?? '');
const range = () => screen.getByText(/^\d+–\d+ of \d+$/).textContent;

describe('list view', () => {
  it('shows formatted rows that match the text render of the same list', async () => {
    const source = setup('/purchase_order?limit=5');
    await waitFor(() => expect(dataRows()).toHaveLength(5));
    const vm = await loadListView(source, model, 'purchase_order', 'limit=5', {
      lang: 'en',
      roles: ['buyer'],
      userId: fakeUser.id,
    });
    const text = renderList(vm)
      .split('\n')
      .slice(2, 7)
      .map((l) =>
        l
          .split('|')
          .slice(1, -1)
          .map((c) => c.trim()),
      );
    expect(dataRows().map(cellTexts)).toEqual(text);
    expect(text[0]).toEqual([
      'PO-2027-00001',
      'Acme Tools',
      '',
      'Jan 2, 2027',
      '',
      'Draft',
      '€100.00',
    ]);
    expect(within(dataRows()[2]!).getByText('Sent to supplier')).toBeTruthy();
    expect(
      within(dataRows()[1]!).getByRole('link', { name: 'Bolt & Co' }).getAttribute('href'),
    ).toBe('/supplier/s2');
    expect(range()).toBe('1–5 of 60');
  });

  it('sorts by header: ascending, descending, none', async () => {
    const source = setup('/purchase_order');
    await waitFor(() => expect(dataRows()).toHaveLength(50));
    const header = () => screen.getByRole('columnheader', { name: /Order date/ });
    await userEvent.click(within(header()).getByRole('button'));
    await waitFor(() => expect(lastCall(source)).toBe('purchase_order?sort=order_date'));
    expect(header().getAttribute('aria-sort')).toBe('ascending');
    await userEvent.click(within(header()).getByRole('button'));
    await waitFor(() => expect(lastCall(source)).toBe('purchase_order?sort=-order_date'));
    expect(header().getAttribute('aria-sort')).toBe('descending');
    await waitFor(() => expect(cellTexts(dataRows()[0]!)[3]).toBe('Jan 28, 2027'));
    await userEvent.click(within(header()).getByRole('button'));
    await waitFor(() => expect(lastCall(source)).toBe('purchase_order?'));
    expect(header().getAttribute('aria-sort')).toBeNull();
  });

  it('exports the filtered list with its visible columns', async () => {
    setup('/supplier?active=true&sort=supplier_name&offset=50');
    await userEvent.click(await screen.findByRole('button', { name: 'Export' }));
    const excel = await screen.findByRole('menuitem', { name: 'Excel (.xlsx)' });
    expect(excel.getAttribute('href')).toMatch(/^\/export\/supplier\?.*format=xlsx&/);
    const link = screen.getByRole('menuitem', { name: 'CSV' });
    const href = link.getAttribute('href')!;
    expect(href).toMatch(/^\/export\/supplier\?/);
    expect(href).toContain('active=true');
    expect(href).toContain('sort=supplier_name');
    expect(href).toMatch(/format=csv&columns=supplier_name,[a-z_,]+&lang=en$/);
    expect(link.hasAttribute('download')).toBe(true);
  });

  it('filters with the filter bar and removes the filter', async () => {
    const source = setup('/purchase_order');
    await waitFor(() => expect(dataRows()).toHaveLength(50));
    await userEvent.click(screen.getByRole('button', { name: 'Add filter' }));
    const form = await screen.findByRole('form', { name: 'Add filter' });
    await userEvent.selectOptions(within(form).getByLabelText('Field'), 'status');
    expect(
      [...within(form).getByLabelText<HTMLSelectElement>('Operator').options].map((o) => o.value),
    ).toEqual(['eq', 'ne', 'in', 'null']);
    await userEvent.selectOptions(within(form).getByLabelText('Value'), 'sent');
    await userEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(lastCall(source)).toBe('purchase_order?status=sent'));
    await waitFor(() => expect(range()).toBe('1–20 of 20'));
    const remove = screen.getByRole('button', { name: 'Remove filter Status is Sent to supplier' });
    await userEvent.click(remove);
    await waitFor(() => expect(lastCall(source)).toBe('purchase_order?'));
    await waitFor(() => expect(range()).toBe('1–50 of 60'));
  });

  it('searches from the box: / focuses, typing waits, Esc clears (faz-16/01b)', async () => {
    const source = setup('/supplier');
    await waitFor(() => expect(dataRows()).toHaveLength(2));
    await userEvent.keyboard('/');
    const box = screen.getByRole('searchbox', { name: 'Search (/)' });
    expect(document.activeElement).toBe(box);
    await userEvent.type(box, 'BOLT');
    await waitFor(() => expect(lastCall(source)).toBe('supplier?q=BOLT'));
    await waitFor(() => expect(dataRows()).toHaveLength(1));
    expect(cellTexts(dataRows()[0]!).join(' ')).toContain('Bolt & Co');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(lastCall(source)).toBe('supplier?'));
    await waitFor(() => expect(dataRows()).toHaveLength(2));
  });

  it('renders the search as text', async () => {
    const source = fakeSource({ model, roles: ['buyer'], records: { supplier: suppliers } });
    const vm = await loadListView(source, model, 'supplier', 'q=acme&status=x', {
      lang: 'en',
      roles: ['buyer'],
      userId: fakeUser.id,
    });
    expect(renderList(vm).split('\n')[0]).toBe(
      '[list supplier] 0 of 0 · search "acme" · filter status=x',
    );
  });

  it('applies a default view: its query, columns, widths and density (faz-16/03a)', async () => {
    const source = fakeSource({ model, roles: ['buyer'], records: { purchase_order: orders } });
    source.saved.push({
      id: 'v1',
      object: 'purchase_order',
      name: 'Sent',
      query: 'status=sent&sort=record_name',
      shared: true,
      mine: false,
      default: true,
      columns: [{ field: 'record_name' }, { field: 'subtotal', width: 120 }],
      density: 'compact',
      dropped: ['colour'],
    });
    const opts = { lang: 'en' as const, roles: ['buyer'], userId: fakeUser.id };
    const vm = await loadListView(source, model, 'purchase_order', 'limit=2', opts);
    expect(vm.columns.map((c) => [c.field, c.width])).toEqual([
      ['record_name', undefined],
      ['subtotal', 120],
    ]);
    expect(vm.total).toBe(20);
    expect(source.calls).toContain('purchase_order?status=sent&sort=record_name&limit=2');
    expect(renderList(vm).split('\n').slice(0, 2)).toEqual([
      '[list purchase_order] 2 of 20 · sort record_name · filter status=sent · saved Sent (active, default) · density compact',
      "notice: view 'Sent' lost columns colour",
    ]);
    // Another query: the view is not in use, the spec columns come back.
    const other = await loadListView(source, model, 'purchase_order', 'status=draft', opts);
    expect(other.applied).toBeUndefined();
    expect(other.columns.length).toBeGreaterThan(2);
  });

  it('keeps the search in the URL, clears it with the filters when nothing matches', async () => {
    const source = setup('/supplier?q=sup-00001');
    await waitFor(() => expect(dataRows()).toHaveLength(1));
    expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('sup-00001');
    await userEvent.clear(screen.getByRole('searchbox'));
    await userEvent.type(screen.getByRole('searchbox'), 'nothing{Enter}');
    await userEvent.click((await screen.findAllByRole('button', { name: 'Clear filters' }))[0]!);
    await waitFor(() => expect(lastCall(source)).toBe('supplier?'));
    expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('');
  });

  it('offers typed value editors per field type', async () => {
    setup('/purchase_order');
    await waitFor(() => expect(dataRows()).toHaveLength(50));
    await userEvent.click(screen.getByRole('button', { name: 'Add filter' }));
    const form = await screen.findByRole('form', { name: 'Add filter' });
    await userEvent.selectOptions(within(form).getByLabelText('Field'), 'order_date');
    expect(within(form).getByLabelText('Value').getAttribute('type')).toBe('date');
    await userEvent.selectOptions(within(form).getByLabelText('Operator'), 'null');
    expect(within(form).getByLabelText('Value').tagName).toBe('SELECT');
    await userEvent.selectOptions(within(form).getByLabelText('Field'), 'notes');
    expect(within(form).getByLabelText<HTMLSelectElement>('Operator').value).toBe('like');
    // Links get the link picker in faz-3/07.
    expect(
      [...within(form).getByLabelText<HTMLSelectElement>('Field').options].map((o) => o.value),
    ).not.toContain('supplier');
  });

  it('asks for a day on a time, and shows it as one', async () => {
    const source = setup('/purchase_order');
    await waitFor(() => expect(dataRows()).toHaveLength(50));
    await userEvent.click(screen.getByRole('button', { name: 'Add filter' }));
    const form = await screen.findByRole('form', { name: 'Add filter' });
    await userEvent.selectOptions(within(form).getByLabelText('Field'), 'approved_at');
    await userEvent.selectOptions(within(form).getByLabelText('Operator'), 'eq');
    const value = within(form).getByLabelText('Value');
    expect(value.getAttribute('type')).toBe('date');
    await userEvent.type(value, '2026-12-24');
    await userEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(lastCall(source)).toBe('purchase_order?approved_at=2026-12-24'));
    expect(screen.getByText(/Dec 24, 2026$/)).toBeTruthy();
  });

  it('pages with the total, keeping the state in the URL', async () => {
    const source = setup('/purchase_order?sort=-order_date');
    await waitFor(() => expect(range()).toBe('1–50 of 60'));
    expect(screen.getByRole('button', { name: 'Previous page' })).toHaveProperty('disabled', true);
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(range()).toBe('51–60 of 60'));
    expect(lastCall(source)).toBe('purchase_order?sort=-order_date&offset=50');
    expect(screen.getByRole('button', { name: 'Next page' })).toHaveProperty('disabled', true);
    await userEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    await waitFor(() => expect(range()).toBe('1–50 of 60'));
  });
});

describe('list states', () => {
  it('shows a skeleton while loading', async () => {
    let done: (p: ListPage) => void = () => undefined;
    const source = setup('/supplier');
    source.list = () => new Promise<ListPage>((r) => (done = r));
    await screen.findByRole('heading', { name: 'Supplier' });
    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true');
    done({ rows: suppliers, total: 2, limit: 50, offset: 0 });
    await waitFor(() => expect(dataRows()).toHaveLength(2));
  });

  it('offers create on an empty list', async () => {
    setup('/item');
    await userEvent.click(await screen.findByRole('button', { name: 'New Item' }));
    expect(await screen.findByRole('heading', { name: 'New Item' })).toBeTruthy();
  });

  it('offers to clear filters when nothing matches', async () => {
    setup('/purchase_order?status=received');
    expect(await screen.findByText('No rows match these filters')).toBeTruthy();
    await userEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]!);
    await waitFor(() => expect(dataRows()).toHaveLength(50));
  });

  it('shows API error lines with retry', async () => {
    const listError = new SourceError(400, [
      { target: 'status', code: 'QL004', message: "'x' is not valid for status" },
    ]);
    const source = setup('/purchase_order?status=x', ['buyer'], { listError });
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/^The filter does not work here/)).toBeTruthy();
    source.listError = undefined;
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No rows match these filters')).toBeTruthy();
  });
});

describe('list keyboard', () => {
  it('takes the first arrow anywhere on the page (faz-27/05)', async () => {
    setup('/purchase_order?limit=5');
    await waitFor(() => expect(dataRows()).toHaveLength(5));
    expect(document.activeElement).toBe(document.body);
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(dataRows()[0]);
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(dataRows()[1]);
  });

  it('moves with arrows, opens with Enter, selects with Space', async () => {
    setup('/purchase_order?limit=5');
    await waitFor(() => expect(dataRows()).toHaveLength(5));
    dataRows()[0]!.focus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}');
    expect(document.activeElement).toBe(dataRows()[1]);
    await userEvent.keyboard(' ');
    expect(screen.getByText('1 selected')).toBeTruthy();
    await userEvent.keyboard('{End}');
    expect(document.activeElement).toBe(dataRows()[4]);
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'PO-2027-00005' })).toBeTruthy();
  });

  it('selects the whole page from the header checkbox', async () => {
    setup('/purchase_order');
    await waitFor(() => expect(dataRows()).toHaveLength(50));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all rows on this page' }));
    expect(screen.getByText('50 selected')).toBeTruthy();
  });

  it('creates with n, unless typing or not allowed', async () => {
    setup('/purchase_order');
    await waitFor(() => expect(dataRows()).toHaveLength(50));
    await userEvent.click(screen.getByRole('button', { name: 'Add filter' }));
    await userEvent.type(await screen.findByLabelText('Value'), 'n');
    expect(screen.queryByRole('heading', { name: 'New Purchase Order' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.keyboard('n');
    expect(await screen.findByRole('heading', { name: 'New Purchase Order' })).toBeTruthy();
  });

  it('copies the focused row with c, or the one selected row (faz-21/01)', async () => {
    setup('/purchase_order');
    await waitFor(() => expect(dataRows()).toHaveLength(50));
    dataRows()[0]!.focus();
    await userEvent.keyboard(' ');
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    await userEvent.keyboard('{ArrowDown} ');
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
    await userEvent.keyboard('c');
    expect(await screen.findByRole('heading', { name: 'New Purchase Order' })).toBeTruthy();
    expect(await screen.findByText(/^Copy of/)).toBeTruthy();
  });

  it('hides create from roles without it', async () => {
    setup('/purchase_order', ['requester']);
    await waitFor(() => expect(dataRows()).toHaveLength(50));
    expect(screen.queryByRole('button', { name: 'New' })).toBeNull();
    await userEvent.keyboard('n');
    expect(screen.queryByRole('heading', { name: 'New Purchase Order' })).toBeNull();
  });
});
