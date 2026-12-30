// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { inflateSync } from 'node:zlib';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PrintViewModel } from '../model/print.js';
import { pdfPageCount, printPdf, readLogo } from './pdf.js';

const EXAMPLE = resolve(import.meta.dirname, '../../../../examples/purchasing');

function vm(rows: number, lang: 'en' | 'tr' = 'en'): PrintViewModel {
  return {
    kind: 'print',
    object: 'purchase_order',
    view: 'order_print',
    lang,
    company: { name: 'Acme Trading Ltd', address: '1 Harbour Road', logo: 'assets/logo.svg' },
    title: lang === 'tr' ? 'Satınalma Siparişi' : 'Purchase Order',
    recordName: 'PO-1',
    header: [{ field: 'order_date', label: 'Order date', text: 'Jan 5, 2027' }],
    sections: [
      {
        label: 'Supplier',
        items: [{ field: 'supplier', label: 'Supplier', text: 'Şahin Ğıda İç' }],
      },
    ],
    tables: [
      {
        field: 'lines',
        label: 'Items',
        columns: [
          { field: 'item', label: 'Item', type: 'link', align: 'left' },
          { field: 'amount', label: 'Amount', type: 'money', align: 'right' },
        ],
        rows: Array.from({ length: rows }, (_, i) => [`Item ${i + 1}`, `€${i + 1}.00`]),
      },
    ],
    totals: [{ field: 'grand_total', label: 'Total', text: '€99.00' }],
    footer: 'Thank you.',
  };
}

const NOW = new Date('2027-01-05T10:00:00Z');

describe('printPdf', () => {
  it('writes a one-page PDF with the embedded Unicode font and the logo', async () => {
    const logo = await readLogo(EXAMPLE, 'assets/logo.svg');
    expect(logo?.type).toBe('svg');
    const pdf = await printPdf(vm(3, 'tr'), { logo: logo!, now: NOW });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdfPageCount(pdf)).toBe(1);
    expect(pdf.toString('latin1')).toMatch(/\/BaseFont \/[A-Z]{6}\+DejaVuSans/);
  });

  it('breaks a long child table over several pages', async () => {
    const pdf = await printPdf(vm(150), { now: NOW });
    expect(pdfPageCount(pdf)).toBeGreaterThanOrEqual(3);
    const letter = await printPdf(vm(150), { paper: 'Letter', now: NOW });
    expect(letter.toString('latin1')).toContain('/MediaBox [0 0 612 792]');
  });

  it('says DRAFT on every page, in its language (D-318)', async () => {
    /** Pages that turn the paper and write a word over them. */
    const marked = (pdf: Buffer) => {
      const found: string[] = [];
      for (let at = 0; (at = pdf.indexOf('stream\n', at)) >= 0; at += 7) {
        if (pdf.subarray(at - 3, at).toString() === 'end') continue;
        try {
          const text = inflateSync(pdf.subarray(at + 7)).toString('latin1');
          // Turned by the angle of the page's diagonal, at the same place on each.
          const place =
            /\n0\.57\d+ -0\.81\d+ 0\.81\d+ 0\.57\d+ \S+ \S+ cm[^]*?\nBT\n(1 0 0 1 \S+ \S+) Tm/.exec(
              text,
            );
          if (place) found.push(place[1]!);
        } catch {
          // Not compressed: no page.
        }
      }
      return found;
    };
    for (const lang of ['en', 'tr'] as const) {
      const pdf = await printPdf({ ...vm(150, lang), draft: true }, { now: NOW });
      expect(pdfPageCount(pdf)).toBeGreaterThanOrEqual(3);
      const places = marked(pdf);
      expect(places).toHaveLength(pdfPageCount(pdf));
      expect(new Set(places).size).toBe(1);
    }
    expect(marked(await printPdf(vm(150), { now: NOW }))).toEqual([]);
  });

  it('draws the codes of the record and its fields (D-312)', async () => {
    const plain = { ...vm(1), sections: [{ items: [{ field: 'a', label: 'A', text: 'x' }] }] };
    const coded: PrintViewModel = {
      ...plain,
      drawn: { kind: 'qr', text: '/purchase_order/1', path: true },
      header: [{ ...plain.header[0]!, drawn: { kind: 'code128', text: 'PO-1' } }],
      sections: [
        { items: [{ field: 'a', label: 'A', text: 'x', drawn: { kind: 'code128', text: 'x' } }] },
      ],
    };
    const size = async (m: PrintViewModel, origin?: string) =>
      (await printPdf(m, { now: NOW, ...(origin ? { origin } : {}) })).length;
    const [without, noAddress, all] = await Promise.all([
      size(plain),
      size(coded),
      size(coded, 'https://erp.example.com'),
    ]);
    expect(noAddress).toBeGreaterThan(without);
    // Without an address the code of the record is left out.
    expect(all).toBeGreaterThan(noAddress + 500);
    // As many as pages need: each goes with its text to the next page.
    const many = Array.from({ length: 40 }, () => coded.sections[0]!.items[0]!);
    const pdf = await printPdf({ ...coded, sections: [{ items: many }] }, { now: NOW });
    expect(pdfPageCount(pdf)).toBeGreaterThan(2);
  });

  it('stays quick with a word that has no end', async () => {
    const long = 'x'.repeat(40_000);
    const item = { field: 'a', label: 'A', text: long };
    const at = performance.now();
    const pdf = await printPdf({
      kind: 'print',
      object: 'o',
      lang: 'en',
      title: 'T',
      recordName: 'R',
      header: [item],
      sections: [{ items: [item] }],
      tables: [
        {
          field: 't',
          label: 'T',
          columns: [{ field: 'b', label: 'B', type: 'text', align: 'left' }],
          rows: [[long]],
        },
      ],
      totals: [],
    });
    expect(pdfPageCount(pdf)).toBeGreaterThan(10);
    // It took minutes and gigabytes.
    expect(performance.now() - at).toBeLessThan(10_000);
  });

  it('reads logos only from the assets folder and of image types', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sd-pdf-'));
    await writeFile(join(dir, 'secret.png'), 'x');
    expect(await readLogo(dir, 'assets/../secret.png')).toBeUndefined();
    expect(await readLogo(dir, 'assets/missing.png')).toBeUndefined();
    expect(await readLogo(dir, 'assets/notes.txt')).toBeUndefined();
    expect(await readLogo(dir, undefined)).toBeUndefined();
  });
});
