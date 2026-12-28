// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { loadSpec } from './load.js';

const load = (object: string, view = '') =>
  loadSpec([
    { path: 'app.yaml', text: 'app: st\nroles: [buyer]\n' },
    { path: 'objects/item.yaml', text: `object: item\n${object}\npermissions: { buyer: all }\n` },
    ...(view ? [{ path: 'views/item.yaml', text: `object: item\nviews: { v: ${view} }\n` }] : []),
  ]);
const said = (object: string, view?: string) =>
  load(object, view).diagnostics.map((d) => `${d.file}:${d.line} ${d.code} ${d.message}`);

describe('codes on fields and records (D-312)', () => {
  it('reads them into the model', () => {
    const { model } = load(
      "naming: 'IT-{####}'\nfields: { sku: { type: text, code: qr } }",
      '{ type: print, code: code128 }',
    );
    expect(model!.objects[0]!.fields[0]!.code).toBe('qr');
    expect(model!.views![0]).toMatchObject({ type: 'print', code: 'code128' });
  });

  it('refuses what no scan would find', () => {
    expect(said('search: [name]\nfields: { name: text, sku: { type: text, code: qr } }')).toEqual([
      'objects/item.yaml:3 SD061 a scanned code finds nothing',
    ]);
    expect(
      said('fields: { rows: { type: table, fields: { sku: { type: text, code: qr } } } }'),
    ).toEqual(['objects/item.yaml:2 SD061 a row of a table has no code']);
    expect(said('fields: { name: text }', '{ type: print, code: code128 }')).toEqual([
      'views/item.yaml:2 VW021 item has no number to draw',
    ]);
    expect(
      said(
        "naming: 'IT-{####}'\nsearch: [name]\nfields: { name: text }",
        '{ type: form, code: code128 }',
      ),
    ).toEqual(['views/item.yaml:2 VW021 a scanned number finds nothing']);
    expect(said('fields: { name: text }', '{ type: form, code: qr }')).toEqual([]);
  });
});
