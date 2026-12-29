// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DocLike } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { loadPrintView } from '../model/print.js';
import { renderPrint } from '../text/render.js';
import { App } from './app.js';
import { printCss } from './print.js';

let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

beforeEach(() => {
  localStorage.clear();
});

const records = (): Record<string, DocLike[]> => ({
  supplier: [{ id: 's1', record_name: 'SUP-1', version: 1, supplier_name: 'Acme' }],
  purchase_order: [
    {
      id: 'p1',
      record_name: 'PO-1',
      version: 1,
      supplier: 's1',
      order_date: '2027-01-05',
      status: 'draft',
      lines: [
        { item: 'Bolts', qty: '2', price: '10.00', tax_rate: '20', amount: '20.00' },
        { item: 'Nuts', qty: '1', price: '5.00', tax_rate: '20', amount: '5.00' },
      ],
      subtotal: '25.00',
      tax_total: '5.00',
      grand_total: '30.00',
    },
  ],
});

function setup(path: string, m: SpecModel = model) {
  const source = fakeSource({ model: m, roles: ['buyer'], signedIn: true, records: records() });
  render(<App source={source} initialPath={path} />);
  return source;
}

/** The example plus a second print view of purchase orders. */
function twoFormats(): SpecModel {
  return {
    ...model,
    views: [
      ...(model.views ?? []),
      {
        object: 'purchase_order',
        name: 'delivery_note',
        label: { en: 'Delivery note', tr: 'İrsaliye' },
        type: 'print',
        header: ['delivery_date'],
        sections: [],
        tables: [{ field: 'lines', columns: ['item', 'qty'] }],
        totals: [],
      },
    ],
  } as SpecModel;
}

describe('print page', () => {
  it('opens from the form and prints the record without the app shell', async () => {
    setup('/purchase_order/p1');
    const link = await screen.findByRole('link', { name: 'Print' });
    await userEvent.click(link);
    const sheet = await screen.findByRole('heading', { level: 1, name: 'Purchase Order PO-1' });
    expect(screen.queryByRole('navigation', { name: /main/i })).toBeNull();
    const doc = sheet.closest('article')!;
    expect(within(doc).getByText('Acme Trading Ltd')).toBeTruthy();
    expect(within(doc).getByRole('img', { name: 'Acme Trading Ltd' }).getAttribute('src')).toBe(
      '/_app-assets/logo.svg',
    );
    const table = within(doc).getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByRole('columnheader', { name: 'Amount' })).toBeTruthy();
    expect(within(doc).getByText('Please quote the order number on your invoice.')).toBeTruthy();
    expect(document.querySelector('style:not(#sd-app-theme)')!.textContent).toContain(
      '@page { size: A4;',
    );
    expect(document.documentElement.dataset['theme']).toBe('light');
    expect(screen.getByRole('link', { name: 'Download PDF' }).getAttribute('href')).toBe(
      '/pdf/purchase_order/p1/order_print?lang=en&paper=A4',
    );
  });

  it('switches paper and language, and links back to the record', async () => {
    setup('/purchase_order/p1/print');
    await screen.findByRole('heading', { level: 1, name: 'Purchase Order PO-1' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Paper' }), 'Letter');
    expect(document.querySelector('style:not(#sd-app-theme)')!.textContent).toContain(
      '@page { size: Letter;',
    );
    expect(screen.getByRole('link', { name: 'Download PDF' }).getAttribute('href')).toContain(
      'paper=Letter',
    );
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'tr');
    await screen.findByText('Lütfen faturanızda sipariş numarasını belirtin.');
    await userEvent.click(screen.getByRole('link', { name: /Kayda dön/ }));
    await screen.findByRole('navigation', { name: /.+/ });
  });

  it('prints the default format for an object without print views', async () => {
    setup('/supplier/s1/print');
    const h = await screen.findByRole('heading', { level: 1 });
    expect(h.textContent).toContain('SUP-1');
    expect(screen.getByText('Acme', { selector: 'dd' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Format' })).toBeNull();
  });

  it('says so when the record is not there', async () => {
    setup('/purchase_order/nope/print');
    await screen.findByText(/Record not found/);
    expect((screen.getByRole('button', { name: 'Print' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('says DRAFT across the page in the states the view names, in its language (D-318)', async () => {
    setup('/purchase_order/p1/print/order_print');
    const mark = await screen.findByRole('img', { name: 'DRAFT' });
    expect(mark.getAttribute('class')).toMatch(/no-print pointer-events-none/);
    // On paper another one, drawn again on each sheet (scripts/ui-amend.mjs prints it).
    expect(document.querySelector('.print-draft')!.getAttribute('alt')).toBe('DRAFT');
    expect(printCss('A4')).toContain('@media print { .print-draft { display: block; } }');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'tr');
    expect(await screen.findByRole('img', { name: 'TASLAK' })).toBeTruthy();
    const source = fakeSource({ model, roles: ['buyer'], records: records() });
    const o = { lang: 'en' as const, roles: ['buyer'] };
    const draft = await loadPrintView(source, model, 'purchase_order', 'p1', undefined, o);
    expect(renderPrint(draft!)).toContain('across every page: DRAFT');
    const sent = records();
    sent['purchase_order']![0]!['status'] = 'sent';
    const later = fakeSource({ model, roles: ['buyer'], records: sent });
    expect(
      (await loadPrintView(later, model, 'purchase_order', 'p1', undefined, o))!.draft,
    ).toBeUndefined();
  });

  it('says it by a condition on the record too, over the values as they are stored (D-336)', async () => {
    const o = { lang: 'en' as const, roles: ['buyer'] };
    const drawn = async (where: string, more: object = {}, draft?: string[]) => {
      const own = {
        ...model,
        views: model.views!.map((v) =>
          v.type === 'print' && v.object === 'purchase_order'
            ? { ...v, draft: draft ?? [], draft_where: where }
            : v,
        ),
      };
      const kept = records();
      Object.assign(kept['purchase_order']![0]!, { status: 'sent', grand_total: '300.0000' }, more);
      const source = fakeSource({ model: own, roles: ['buyer'], records: kept });
      return (await loadPrintView(source, own, 'purchase_order', 'p1', undefined, o))!.draft;
    };
    expect(await drawn('status=sent&grand_total[gt]=299')).toBe(true);
    expect(await drawn('grand_total=300')).toBe(true);
    expect(await drawn('grand_total[in]=1,300')).toBe(true);
    expect(await drawn('grand_total[ne]=300')).toBeUndefined();
    expect(await drawn('status=sent&grand_total[gt]=300')).toBeUndefined();
    // Of the states and the condition one is enough.
    expect(await drawn('grand_total[gt]=900', {}, ['sent'])).toBe(true);
    // Nothing is no number.
    expect(await drawn('grand_total=0', { grand_total: null })).toBeUndefined();
  });

  it('offers a menu and a format switch when several print views exist', async () => {
    setup('/purchase_order/p1', twoFormats());
    await userEvent.click(await screen.findByRole('button', { name: /Print/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delivery note' }));
    await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
      'Item',
      'Quantity',
    ]);
    const format = screen.getByRole('combobox', { name: 'Format' });
    await userEvent.selectOptions(format, 'order_print');
    await screen.findByRole('columnheader', { name: 'Amount' });
  });

  it('a label is its own small page, a sheet has a first free place (D-319)', async () => {
    const of = { object: 'purchase_order', type: 'print' };
    const base = { ...of, header: ['order_date'], sections: [], totals: [], tables: [] };
    const sheet = { columns: 2, rows: 4, margin: [0, 0], gap: [0, 0] };
    const small = {
      ...model,
      views: [
        { ...base, name: 'roll', label: { en: 'Roll' }, paper: { width: 62, height: 29 } },
        { ...base, name: 'shelf', label: { en: 'Shelf' }, sheet },
      ],
    } as unknown as SpecModel;
    setup('/purchase_order/p1/print/roll', small);
    const label = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-label]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(label.style.width).toBe('62mm');
    expect(document.querySelector('main style')!.textContent).toContain('size: 62mm 29mm');
    expect(screen.queryByRole('combobox', { name: 'Paper' })).toBeNull();
    // For a label printer as ZPL (D-341), kept in this browser; a sheet stays a PDF.
    const file = () => screen.getByRole('link', { name: /^Download/ });
    expect(file().textContent).toBe('Download PDF');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'File' }), '300');
    expect(file().textContent).toBe('Download ZPL');
    expect(file().getAttribute('href')).toContain('&zpl=300');
    expect(file().getAttribute('download')).toBe('PO-1.zpl');
    expect(localStorage.getItem('specdesk.label-output')).toBe('300');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Format' }), 'shelf');
    await userEvent.selectOptions(
      await screen.findByRole('combobox', { name: 'First free place' }),
      '4',
    );
    const moved = document.querySelector<HTMLElement>('[data-label]')!;
    expect([moved.style.left, moved.style.top]).toEqual(['105mm', '74.25mm']);
    expect(screen.queryByRole('combobox', { name: 'File' })).toBeNull();
    expect(file().getAttribute('href')).not.toContain('zpl');
  });

  it('has no print action while creating', async () => {
    setup('/purchase_order/new');
    await screen.findByRole('button', { name: 'Save' });
    expect(screen.queryByRole('link', { name: 'Print' })).toBeNull();
  });

  it('repeats table headers and keeps rows whole on paper', () => {
    const css = printCss('A4');
    expect(css).toContain('thead { display: table-header-group; }');
    expect(css).toContain('break-inside: avoid');
    expect(css).toContain('.no-print { display: none !important; }');
  });
});
