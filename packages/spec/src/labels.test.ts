// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { sheetPlaces } from './labels.js';
import { loadSpec } from './load.js';

const load = (view: string) =>
  loadSpec([
    { path: 'app.yaml', text: 'app: shop\n' },
    {
      path: 'objects/part.yaml',
      text: 'object: part\nfields:\n  sku: text\n  rows: { type: table, fields: { qty: int } }\npermissions:\n  admin: all\n',
    },
    { path: 'views/part.yaml', text: `object: part\nviews:\n  label:\n    type: print\n${view}` },
  ]);
const said = (view: string) =>
  load(view).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);

describe('labels on paper (D-319)', () => {
  it('knows one label and a sheet of them', () => {
    const one = load('    paper: { width: 62, height: 29 }\n');
    expect(one.diagnostics).toEqual([]);
    expect(one.model!.views![0]).toMatchObject({ paper: { width: 62, height: 29 } });
    const sheet = load('    sheet: { columns: 3, rows: 8, margin: [13, 7], gap: 2 }\n');
    expect(sheet.model!.views![0]).toMatchObject({
      sheet: { columns: 3, rows: 8, margin: [13, 7], gap: [2, 2] },
    });
  });

  it('places them row by row and to the edge of the margins', () => {
    const s = { columns: 3, rows: 8, margin: [12.9, 7.2], gap: [0, 2.5] } as const;
    const p = sheetPlaces({ ...s, margin: [...s.margin], gap: [...s.gap] }, 'A4');
    expect(p).toHaveLength(24);
    expect(p[0]).toMatchObject({ x: 7.2, y: 12.9 });
    expect(p[0]!.width).toBeCloseTo(63.53, 1);
    expect(p[3]!.x).toBe(7.2);
    expect(p[23]!.x + p[23]!.width).toBeCloseTo(210 - 7.2);
    expect(p[23]!.y + p[23]!.height).toBeCloseTo(297 - 12.9);
  });

  it('refuses what no label can be', () => {
    expect(
      said('    paper: { width: 62, height: 29 }\n    sheet: { columns: 3, rows: 8 }\n'),
    ).toEqual(['6 VW023 paper is one label, sheet is many: keep one']);
    expect(said('    paper: { width: 62, height: 29 }\n    tables: { rows: [qty] }\n')).toEqual([
      '6 VW023 a label has no room for tables',
    ]);
    expect(said('    sheet: { columns: 10, rows: 40, margin: 20 }\n')).toEqual([
      '5 VW023 labels of 17 x 6 mm on A4; at least 10 x 10',
    ]);
    expect(said('    paper: { width: 5, height: 29 }\n')[0]).toMatch(/^5 /);
  });
});
