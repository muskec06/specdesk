// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SourceError, type DocLike } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { withoutViews } from '../testing/fake-source.js';
import { App } from './app.js';
import { pickQuery } from './link-picker.js';

let model: SpecModel;

beforeAll(async () => {
  model = withoutViews(
    (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing'))).model!,
  );
});

beforeEach(() => {
  localStorage.clear();
});

const records = (): Record<string, DocLike[]> => ({
  supplier: [
    { id: 's1', record_name: 'SUP-00001', version: 1, supplier_name: 'Acme Tools' },
    { id: 's2', record_name: 'SUP-00002', version: 1, supplier_name: 'Bolt & Co' },
  ],
  item: [
    {
      id: 'i1',
      record_name: 'i1',
      version: 1,
      item_code: 'B-10',
      item_name: 'Bolt M10',
      unit: 'pcs',
    },
    { id: 'i2', record_name: 'i2', version: 1, item_code: 'N-8', item_name: 'Nut M8', unit: 'pcs' },
  ],
  purchase_order: [
    {
      id: 'po1',
      record_name: 'PO-2027-00001',
      version: 1,
      supplier: 's1',
      order_date: '2027-01-10',
      status: 'draft',
      lines: [
        { id: 'l1', item: 'i1', qty: '1.000', price: '2.50', tax_rate: '20.00', amount: '2.50' },
      ],
      subtotal: '2.50',
    },
  ],
});

function setup(path: string, m = model) {
  const source = fakeSource({ model: m, roles: ['buyer'], signedIn: true, records: records() });
  render(<App source={source} initialPath={path} />);
  return source;
}

const options = () =>
  within(screen.getByRole('listbox'))
    .getAllByRole('option')
    .map((o) => o.textContent);

describe('link picker', () => {
  it('searches the search fields and picks with the keyboard', async () => {
    const source = setup('/item/i1');
    await screen.findByRole('heading', { name: 'Bolt M10' });
    const box = screen.getByRole('combobox', { name: 'Default supplier' });
    await userEvent.click(box);
    await waitFor(() => expect(options()).toEqual(['Acme ToolsSUP-00001', 'Bolt & CoSUP-00002']));
    await userEvent.type(box, 'bolt');
    await waitFor(() => expect(options()).toEqual(['Bolt & CoSUP-00002']));
    expect(source.calls).toContain('supplier?q=bolt&limit=10');
    await userEvent.keyboard('{Enter}');
    expect(box).toHaveProperty('value', 'Bolt & Co');
    expect(box.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(source.writes).toEqual(['update item i1 {"version":1,"default_supplier":"s2"}']),
    );
    expect(screen.getByRole('link', { name: 'Open Bolt & Co' }).getAttribute('href')).toBe(
      '/supplier/s2',
    );
  });

  it('clears the value, and Escape keeps the old one', async () => {
    const source = setup('/purchase_order/po1');
    await screen.findByRole('heading', { name: 'PO-2027-00001' });
    const box = screen.getByRole('combobox', { name: 'Supplier' });
    await waitFor(() => expect(box).toHaveProperty('value', 'Acme Tools'));
    await userEvent.click(box);
    await userEvent.type(box, 'zzz');
    expect(await screen.findByText('No matches')).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(box).toHaveProperty('value', 'Acme Tools');
    await userEvent.click(screen.getByRole('button', { name: 'Clear Acme Tools' }));
    expect(box).toHaveProperty('value', '');
    await userEvent.keyboard('{Control>}s{/Control}');
    await waitFor(() =>
      expect(source.writes).toEqual(['update purchase_order po1 {"version":1,"supplier":null}']),
    );
  });

  it('picks tenant members for user links', async () => {
    const m = structuredClone(model);
    const po = m.objects.find((o) => o.name === 'purchase_order')!;
    po.fields.find((f) => f.name === 'approved_by')!.readonly = false;
    const source = setup('/purchase_order/po1', m);
    await screen.findByRole('heading', { name: 'PO-2027-00001' });
    await userEvent.click(screen.getByRole('combobox', { name: 'Approved by' }));
    await userEvent.type(screen.getByRole('combobox', { name: 'Approved by' }), 'rita');
    await waitFor(() => expect(options()).toEqual(['Rita Requesterrita@acme.test']));
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{Control>}s{/Control}');
    await waitFor(() =>
      expect(source.writes).toEqual(['update purchase_order po1 {"version":1,"approved_by":"u1"}']),
    );
  });

  it('builds search queries', () => {
    const supplier = model.objects.find((o) => o.name === 'supplier')!;
    expect(pickQuery(supplier, ' a&b ')).toBe('q=a%26b&limit=10');
    const bare = { ...supplier, fields: [], title_field: 'code' };
    Reflect.deleteProperty(bare, 'naming');
    expect(pickQuery(bare, 'x', 'active=true')).toBe('active=true&code[like]=x&limit=10');
    expect(pickQuery(undefined, '')).toBe('limit=10');
  });
});

describe('child table editor', () => {
  it('adds, edits, reorders and removes rows; computed cells stay read-only', async () => {
    const source = setup('/purchase_order/po1');
    await screen.findByRole('heading', { name: 'PO-2027-00001' });
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Item 1' })).toHaveProperty('value', 'Bolt M10'),
    );
    expect(screen.getByLabelText('Amount 1').textContent).toBe('€2.50');
    expect(screen.getByRole('textbox', { name: 'Quantity 1' })).toHaveProperty('value', '1.000');

    await userEvent.click(screen.getByRole('button', { name: '+ Add row' }));
    expect(screen.getByRole('textbox', { name: 'Tax rate (%) 2' })).toHaveProperty('value', '20');
    const item2 = screen.getByRole('combobox', { name: 'Item 2' });
    await userEvent.click(item2);
    await userEvent.type(item2, 'nut');
    await waitFor(() => expect(options()).toEqual(['Nut M8i2']));
    await userEvent.keyboard('{Enter}');
    await userEvent.type(screen.getByRole('textbox', { name: 'Quantity 2' }), '4');
    await userEvent.type(screen.getByRole('textbox', { name: 'Unit price 2' }), '0.10');
    await userEvent.click(screen.getByRole('button', { name: 'Move row 2 up' }));
    expect(screen.getByRole('combobox', { name: 'Item 1' })).toHaveProperty('value', 'Nut M8');

    await userEvent.click(screen.getByRole('button', { name: '+ Add row' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove row 3' }));
    expect(screen.queryByRole('combobox', { name: 'Item 3' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(source.writes).toHaveLength(1));
    expect(JSON.parse(source.writes[0]!.replace('update purchase_order po1 ', ''))).toEqual({
      version: 1,
      lines: [
        { tax_rate: 20, item: 'i2', qty: '4', price: '0.10' },
        { id: 'l1', item: 'i1', qty: '1.000', price: '2.50', tax_rate: '20.00' },
      ],
    });
  });

  it('fetches prices on pick and shows live computed totals', async () => {
    const source = setup('/purchase_order/po1');
    source.records['item']![1]!['last_price'] = '0.4000';
    await screen.findByRole('heading', { name: 'PO-2027-00001' });
    await waitFor(() => expect(screen.getByLabelText('Subtotal').textContent).toBe('€2.50'));
    await userEvent.click(screen.getByRole('button', { name: '+ Add row' }));
    const item2 = screen.getByRole('combobox', { name: 'Item 2' });
    await userEvent.click(item2);
    await userEvent.type(item2, 'nut');
    await waitFor(() => expect(options()).toEqual(['Nut M8i2']));
    await userEvent.keyboard('{Enter}');
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Unit price 2' })).toHaveProperty(
        'value',
        '0.4000',
      ),
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'Quantity 2' }), '3');
    expect(screen.getByLabelText('Amount 2').textContent).toBe('€1.20');
    expect(screen.getByLabelText('Subtotal').textContent).toBe('€3.70');
    expect(screen.getByLabelText('Total').textContent).toBe('€4.44');
    // An explicit price wins and the computed values are never sent.
    await userEvent.clear(screen.getByRole('textbox', { name: 'Unit price 2' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Unit price 2' }), '1');
    expect(screen.getByLabelText('Subtotal').textContent).toBe('€5.50');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(source.writes).toHaveLength(1));
    expect(JSON.parse(source.writes[0]!.replace('update purchase_order po1 ', ''))).toEqual({
      version: 1,
      lines: [
        { id: 'l1', item: 'i1', qty: '1.000', price: '2.50', tax_rate: '20.00' },
        { tax_rate: 20, item: 'i2', qty: '3', price: '1' },
      ],
    });
  });

  it('shows row errors at their cells', async () => {
    const source = setup('/purchase_order/po1');
    await screen.findByRole('heading', { name: 'PO-2027-00001' });
    source.update = () =>
      Promise.reject(
        new SourceError(422, [
          { target: 'purchase_order.lines[0].qty', code: 'DV006', message: 'below the minimum 0' },
          { target: 'purchase_order.lines[0].item', code: 'DA007', message: 'item not found' },
        ]),
      );
    await userEvent.clear(screen.getByRole('textbox', { name: 'Quantity 1' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Quantity 1' }), '-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const qty = screen.getByRole('textbox', { name: 'Quantity 1' });
    await waitFor(() => expect(qty.getAttribute('aria-invalid')).toBe('true'));
    const errorId = qty.getAttribute('aria-describedby')!;
    expect(document.getElementById(errorId)?.textContent).toBe('DV006 below the minimum 0');
    expect(screen.getByText('DA007 item not found')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
