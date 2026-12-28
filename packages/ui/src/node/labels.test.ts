// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** Labels in a PDF (D-319): where they lie, and that a reader reads each code from the file. */
import { inflateSync } from 'node:zlib';
import {
  BarcodeFormat,
  BinaryBitmap,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';
import { sheetPlaces, type SheetDef } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { labelLayout } from '../model/label.js';
import type { PrintViewModel } from '../model/print.js';
import { renderPrint } from '../text/render.js';
import { pdfPageCount, printPdf } from './pdf.js';

const MM = 72 / 25.4;
const SHEET: SheetDef = { columns: 3, rows: 8, margin: [12.9, 7.2], gap: [0, 2.5] };
const ORIGIN = 'https://erp.example.com';
const idOf = (i: number) => `01890000-0000-7000-8000-${String(i).padStart(12, '0')}`;
const vm = (i: number, more: Partial<PrintViewModel> = {}): PrintViewModel => ({
  kind: 'print',
  object: 'item',
  view: 'label',
  lang: 'tr',
  title: 'Kalem',
  recordName: `KLM-${1000 + i}`,
  subtitle: 'Çok uzun adı olan paslanmaz çelik bağlantı parçası, galvanizli, 40 mm',
  header: [{ field: 'sku', label: 'Stok kodu', text: `SKU-${i}` }],
  sections: [{ items: [{ field: 'unit', label: 'Birim', text: '' }] }],
  tables: [],
  totals: [],
  drawn: { kind: 'qr', text: `/item/${idOf(i)}`, path: true },
  label: { sheet: SHEET },
  ...more,
});

interface Found {
  /** In millimetres from the top left of the page: x, y, width, height. */
  clip: number[];
  text: number[][];
  dark: number[][];
}
type M = [number, number, number, number, number, number];
const times = (a: M, b: M): M => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];
/** The labels of each page, by the few drawing commands a label uses. */
function pages(pdf: Buffer): Found[][] {
  const out: Found[][] = [];
  const height = Number(/MediaBox \[0 0 [\d.]+ ([\d.]+)\]/.exec(pdf.toString('latin1'))![1]);
  for (let at = 0; (at = pdf.indexOf('stream\n', at)) >= 0; at += 7) {
    if (pdf.subarray(at - 3, at).toString() === 'end') continue;
    let body = '';
    try {
      body = inflateSync(pdf.subarray(at + 7)).toString('latin1');
    } catch {
      continue;
    }
    if (!/ cm\n/.test(body)) continue;
    let ctm: M = [1, 0, 0, 1, 0, 0];
    const stack: M[] = [];
    const labels: Found[] = [];
    let rect: number[] = [];
    let path: number[][] = [];
    const place = (x: number, y: number, m = ctm) => [
      (x * m[0] + y * m[2] + m[4]) / MM,
      (height - (x * m[1] + y * m[3] + m[5])) / MM,
    ];
    for (const line of body.split('\n')) {
      const op = line.split(' ').at(-1)!;
      const n = line.split(' ').slice(0, -1).map(Number);
      if (op === 'q') stack.push(ctm);
      else if (op === 'Q') ctm = stack.pop()!;
      else if (op === 'cm') ctm = times(n as M, ctm);
      else if (op === 're') rect = [...place(n[0]!, n[1]!), ...place(n[0]! + n[2]!, n[1]! + n[3]!)];
      else if (op === 'n' || op === 'W')
        labels.push({
          clip: [rect[0]!, rect[1]!, rect[2]! - rect[0]!, rect[3]! - rect[1]!],
          text: [],
          dark: [],
        });
      else if (op === 'm') path.push(place(n[0]!, n[1]!));
      else if (op === 'l') path.push(place(n[0]!, n[1]!));
      else if (op === 'h') {
        const xs = path.map((p) => p[0]!);
        const ys = path.map((p) => p[1]!);
        labels
          .at(-1)!
          .dark.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
        path = [];
      } else if (op === 'Tm') labels.at(-1)!.text.push(place(n[4]!, n[5]!));
    }
    if (labels.length) out.push(labels);
  }
  return out;
}

function read(l: Found): string {
  for (const px of [10, 14, 8, 12, 17, 20]) {
    const [w, h] = [Math.ceil(l.clip[2]! * px), Math.ceil(l.clip[3]! * px)];
    const grey = new Uint8ClampedArray(w * h).fill(255);
    const dot = (v: number, from: number) => Math.round((v - from) * px);
    for (const [x1, y1, x2, y2] of l.dark)
      for (let y = dot(y1!, l.clip[1]!); y < dot(y2!, l.clip[1]!); y++)
        grey.fill(0, y * w + dot(x1!, l.clip[0]!), y * w + dot(x2!, l.clip[0]!));
    try {
      const got = new MultiFormatReader().decode(
        new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(grey, w, h))),
      );
      return `${BarcodeFormat[got.getBarcodeFormat()]} ${got.getText()}`;
    } catch {
      // Another size, as a camera that moves.
    }
  }
  return 'unread';
}

describe('labels as PDF (D-319)', () => {
  it('30 labels on a sheet of 24 are two pages, and each code is read', async () => {
    const pdf = await printPdf(
      Array.from({ length: 30 }, (_, i) => vm(i)),
      { origin: ORIGIN },
    );
    expect(pdfPageCount(pdf)).toBe(2);
    const found = pages(pdf);
    expect(found.map((p) => p.length)).toEqual([24, 6]);
    const places = sheetPlaces(SHEET, 'A4');
    found.flat().forEach((l, i) => {
      const p = places[i % 24]!;
      [p.x, p.y, p.width, p.height].forEach((n, k) => expect(l.clip[k]).toBeCloseTo(n, 1));
      const [x, y, w, h] = l.clip as [number, number, number, number];
      const inside = (a: number[]) => a[0]! >= x && a[1]! >= y && a[0]! <= x + w && a[1]! <= y + h;
      // The title, a long name on several lines, one field; the empty one is left out.
      expect(l.text.length).toBeGreaterThan(4);
      expect(l.text.every(inside)).toBe(true);
      expect(l.dark.every((d) => inside(d) && inside(d.slice(2)))).toBe(true);
      expect(read(l)).toBe(`QR_CODE ${ORIGIN}/item/${idOf(i)}`);
    });
  });

  it('cuts a text of any length without holding up the server', async () => {
    const long = { recordName: 'W'.repeat(50_000), subtitle: 'iş '.repeat(20_000) };
    const start = performance.now();
    const pdf = await printPdf(Array.from({ length: 20 }, (_, i) => vm(i, long)));
    expect(pdfPageCount(pdf)).toBe(1);
    // One such label took minutes when its letters went one by one.
    expect(performance.now() - start).toBeLessThan(5000);
  });

  it('lets others work between two records', async () => {
    let turns = 0;
    const tick = setInterval(() => turns++, 1);
    await printPdf(Array.from({ length: 1200 }, (_, i) => vm(i)));
    clearInterval(tick);
    expect(turns).toBeGreaterThan(3);
  });

  it('begins at the first free place', async () => {
    const pdf = await printPdf([vm(1), vm(2), vm(3)], { origin: ORIGIN, first: 23 });
    const found = pages(pdf);
    expect(found.map((p) => p.length)).toEqual([2, 1]);
    const places = sheetPlaces(SHEET, 'A4');
    expect(found[0]![0]!.clip[1]).toBeCloseTo(places[22]!.y, 1);
    expect(found[1]![0]!.clip[1]).toBeCloseTo(places[0]!.y, 1);
  });

  it('a label printer gets a page of the size of the label', async () => {
    const one = vm(7, {
      label: { paper: { width: 62, height: 29 } },
      drawn: { kind: 'code128', text: 'KLM-1007' },
    });
    const pdf = await printPdf([one, one], {});
    expect(pdfPageCount(pdf)).toBe(2);
    expect(pdf.toString('latin1')).toMatch(/MediaBox \[0 0 175\.74\d* 82\.20\d*\]/);
    expect(read(pages(pdf)[0]![0]!)).toBe('CODE_128 KLM-1007');
  });

  it('says what has no room, and draws no code that nobody can read', () => {
    const small = vm(1, { label: { paper: { width: 14, height: 12 } } });
    const l = labelLayout(small, { width: 14, height: 12 }, ORIGIN);
    expect(l.codeCut).toBe(true);
    expect(l.code).toBeUndefined();
    const text = renderPrint(vm(1, { label: { paper: { width: 30, height: 10 } } }));
    expect(text).toContain('label 30 x 10 mm');
    expect(text).toMatch(/no room for: |no code: /);
    expect(renderPrint(vm(1))).toContain('label 63.5 x 33.9 mm, 24 on a sheet of A4');
  });

  it('other prints of several records count their pages one by one', async () => {
    const plain = (i: number) => {
      const page = vm(i);
      delete page.label;
      return page;
    };
    const pdf = await printPdf([plain(1), plain(2)], { origin: ORIGIN });
    expect(pdfPageCount(pdf)).toBe(2);
  });
});
