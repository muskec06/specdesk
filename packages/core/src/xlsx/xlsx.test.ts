// SPDX-License-Identifier: AGPL-3.0-or-later
import { read, utils, write, type WorkBook } from '@e965/xlsx';
import { describe, expect, it } from 'vitest';
import { readXlsx } from './read.js';
import { SHEET_TEXT_MAX, xlsxBuffer, type Sheet } from './write.js';
import { zipFile, type ZipPart } from './zip.js';

const sheet: Sheet = {
  name: 'Orders: [2026]/all of them that there ever were',
  columns: [
    { label: 'No', type: 'text' },
    { label: 'Amount', type: 'number', scale: 2 },
    { label: 'Day', type: 'date' },
    { label: 'At', type: 'datetime' },
    { label: 'Open', type: 'bool' },
    { label: 'Share', type: 'percent', scale: 1 },
  ],
  rows: [
    ['=1+1', '1234.50', '2026-12-24', '2026-12-24T01:30:00', true, 12.5],
    ['Ağ <b>& "x"\n_x0041_', '12345678901234567.89', '1850-01-01', null, false, null],
  ],
  total: [null, '1234.50', null, null, null, null],
};
const zip = async (parts: ZipPart[]) => {
  const out: Buffer[] = [];
  for await (const c of zipFile(parts)) out.push(c);
  return Buffer.concat(out);
};
const book = (rows: unknown[][]): WorkBook => {
  const b = utils.book_new();
  utils.book_append_sheet(b, utils.aoa_to_sheet(rows), 'One');
  return b;
};
const bytes = (b: WorkBook, type: 'xlsx' | 'xlsm' = 'xlsx'): Buffer =>
  write(b, { type: 'buffer', bookType: type, compression: true }) as Buffer;
const refused = (f: Buffer, opts = {}) => readXlsx(f, opts).problems[0]?.message;

describe('writing an Excel file (faz-25/01a)', () => {
  it('is read by a spreadsheet library with typed cells', async () => {
    const b = read(await xlsxBuffer(sheet), { cellNF: true, cellStyles: true });
    expect(b.SheetNames).toEqual(['Orders   2026  all of them that']);
    const s = b.Sheets[b.SheetNames[0]!]!;
    expect(s['A2']).toMatchObject({ t: 's', v: '=1+1' });
    expect(s['A2']).not.toHaveProperty('f');
    expect(s['B2']).toMatchObject({ t: 'n', v: 1234.5, z: '#,##0.00' });
    expect(s['C2']).toMatchObject({ t: 'n', v: 46380 });
    expect(s['D2'].v).toBeCloseTo(46380.0625);
    expect(s['E2']).toMatchObject({ t: 'b', v: true });
    expect(s['F2']).toMatchObject({ t: 'n', v: 0.125, z: '0.0%' });
    expect(s['A3'].v).toBe('Ağ <b>& "x"\n_x0041_');
    // What a cell cannot hold exactly stays text.
    expect(s['B3']).toMatchObject({ t: 's', v: '12345678901234567.89' });
    expect(s['C3']).toMatchObject({ t: 's', v: '1850-01-01' });
    expect(s['B4']).toMatchObject({ t: 'n', v: 1234.5 });
  });

  it('puts the sign of a mark in the format of its cell, and bars over columns (D-298)', async () => {
    const file = await xlsxBuffer({
      name: 'Marks',
      columns: [
        { label: 'Who', type: 'text' },
        { label: 'Sum', type: 'number', scale: 2, marks: true, bar: 1 },
        { label: 'Share', type: 'percent', scale: 1, marks: true },
        { label: 'Next', type: 'number', scale: 2, bar: 1 },
      ],
      rows: [
        ['Ada', { value: 2000, tone: 'danger' }, { value: 12.5, tone: 'success' }, 1],
        ['Bo', 10, null, 2],
      ],
      total: [null, 2010, null, 3],
    });
    const s = read(file, { cellNF: true, cellStyles: true }).Sheets['Marks']!;
    expect(s['B2']).toMatchObject({ t: 'n', v: 2000, z: '"!! "#,##0.00' });
    expect(s['B2'].s.fgColor).toMatchObject({ rgb: 'FBE4E4' });
    expect(s['C2']).toMatchObject({ t: 'n', v: 0.125, z: '"✓ "0.0%' });
    expect(s['B3']).toMatchObject({ t: 'n', v: 10, z: '#,##0.00' });
    const parts = read(file, { bookFiles: true }) as unknown as {
      files: Record<string, { content: Buffer }>;
    };
    const xml = String(parts.files['xl/worksheets/sheet1.xml']!.content);
    // The total is no part of the bars.
    expect(xml).toMatch(
      /<\/sheetData><autoFilter[^>]*\/><conditionalFormatting sqref="B2:B3 D2:D3">/,
    );
    expect(xml.match(/dataBar"/g)).toHaveLength(1);
  });

  it('is read back by our reader', async () => {
    const { rows, problems } = readXlsx(await xlsxBuffer(sheet));
    expect(problems).toEqual([]);
    expect(rows.map((r) => r.cells)).toEqual([
      ['No', 'Amount', 'Day', 'At', 'Open', 'Share'],
      ['=1+1', '1234.5', '2026-12-24', '2026-12-24T01:30:00', 'true', '0.125'],
      ['Ağ <b>& "x"\n_x0041_', '12345678901234567.89', '1850-01-01', '', 'false', ''],
      ['', '1234.5', '', '', '', ''],
    ]);
    expect([...rows[1]!.numbers]).toEqual([1, 5]);
  });

  it('cuts a text longer than a cell, and drops what XML cannot hold', async () => {
    const f = await xlsxBuffer({
      name: '',
      columns: [{ label: 'T', type: 'text' }],
      rows: [['x'.repeat(SHEET_TEXT_MAX + 5)], ['a\u0000\ud800b\rc']],
    });
    const { rows } = readXlsx(f);
    expect(rows[1]!.cells[0]).toHaveLength(SHEET_TEXT_MAX);
    expect(rows[2]!.cells[0]).toBe('a\ufffdb\rc');
  });
});

describe('reading an Excel file', () => {
  it('takes shared texts, dates, gaps and a sheet that starts late', () => {
    const b = utils.book_new();
    const s = utils.aoa_to_sheet([]);
    const cells = [
      ['A', 'B', 'C'],
      ['x', null, 1e21],
      [new Date(2026, 11, 24), 0.1, 'x'],
    ];
    utils.sheet_add_aoa(s, cells, { origin: 'A3', cellDates: false });
    utils.book_append_sheet(b, s, 'One');
    const f = write(b, { type: 'buffer', bookType: 'xlsx', bookSST: true }) as Buffer;
    expect(readXlsx(f).rows.map((r) => [r.line, r.cells])).toEqual([
      [3, ['A', 'B', 'C']],
      [4, ['x', '', '1000000000000000000000']],
      [5, ['2026-12-24', '0.1', 'x']],
    ]);
  });

  it('reads the sheet asked for and names them all', () => {
    const b = book([['A']]);
    utils.book_append_sheet(b, utils.aoa_to_sheet([['B & C']]), 'Two & more');
    const two = readXlsx(bytes(b), { sheet: 'Two & more' });
    expect(two.rows[0]!.cells).toEqual(['B & C']);
    expect(two.sheets).toEqual(['One', 'Two & more']);
    expect(refused(bytes(b), { sheet: 'x' })).toBe("no sheet 'x' (One, Two & more)");
  });

  it('refuses formulas and error cells by their place', () => {
    const b = book([
      ['A', 'B'],
      [1, 2],
    ]);
    b.Sheets['One']!['B2'] = { t: 'n', v: 2, f: 'A2*2' };
    expect(readXlsx(bytes(b)).problems).toEqual([
      { line: 2, at: 'B2', message: 'holds a formula: paste its values instead' },
    ]);
  });

  it('refuses what is no plain file', async () => {
    expect(refused(Buffer.from('PK nothing'))).toBe('this is not an Excel file (.xlsx)');
    expect(refused(Buffer.alloc(0))).toBe('this is not an Excel file (.xlsx)');
    expect(refused(await zip([{ name: 'a.txt', data: 'x' }]))).toBe(
      'this is not an Excel file (.xlsx)',
    );
    const part = (name: string) =>
      zip([
        { name: 'xl/workbook.xml', data: '<workbook/>' },
        { name, data: 'x' },
      ]);
    expect(refused(await part('xl/vbaProject.bin'))).toContain('macros');
    expect(refused(await part('xl/externalLinks/externalLink1.xml'))).toContain('linked');
    expect(
      refused(
        await zip([{ name: 'xl/workbook.xml', data: '<!DOCTYPE x [<!ENTITY a "b">]><workbook/>' }]),
      ),
    ).toContain('entities');
    const good = await xlsxBuffer(sheet);
    // Cut or changed anywhere: refused or read, never a fault.
    for (let i = 0; i < good.length; i += 37) {
      expect(() => readXlsx(good.subarray(0, i))).not.toThrow();
      const other = Buffer.from(good);
      other[i] = other[i]! ^ 0xff;
      expect(() => readXlsx(other)).not.toThrow();
    }
  });

  it('stops a small file that unpacks to a large one, and too many rows', async () => {
    const bomb = await zip([{ name: 'xl/workbook.xml', data: ' '.repeat(20 * 1024 * 1024) }]);
    expect(bomb.length).toBeLessThan(50_000);
    expect(refused(bomb, { budget: 5 * 1024 * 1024 })).toBe('the file unpacks to more than 5 MB');
    expect(refused(bytes(book([['A'], [1], [2]])), { rows: 2 })).toBe('more than 2 rows');
    expect(refused(bytes(book([['A', 'B', 'C']])), { columns: 2 })).toBe('more than 2 columns');
  });
});
