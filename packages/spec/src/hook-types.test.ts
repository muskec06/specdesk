// SPDX-License-Identifier: AGPL-3.0-or-later
/** hooks/_types.d.ts from the spec (faz-38/03). */
import { describe, expect, it } from 'vitest';
import { hookTypes, sameTypes } from './hook-types.js';
import { loadSpec } from './load.js';

const APP = { path: 'app.yaml', text: 'app: t\nroles: [boss]\ncurrency: EUR\n' };
const OBJECT = {
  path: 'objects/line_item.yaml',
  text: `object: line_item
fields:
  name: { type: text, required: true }
  qty: int
  price: money
  twice: { type: int, computed: 'qty * 2' }
  kind: { type: select, options: [a, "it's"], required: true }
  tags: { type: multiselect, options: [x, y] }
  file: attachment
  files: { type: attachment, multiple: true }
  parts: { type: table, fields: { at: { type: date, required: true }, ok: bool } }
permissions: { boss: all }
`,
};
/** Its name is that of the rows of the one above. */
const OTHER = {
  path: 'objects/line_item_parts.yaml',
  text: 'object: line_item_parts\nfields: { of: { type: link, to: line_item } }\npermissions: { boss: all }\n',
};
const types = () => hookTypes(loadSpec([APP, OBJECT, OTHER]).model!);

describe('hookTypes', () => {
  it('writes each field as a hook gets it', () => {
    const text = types();
    expect(text).toContain(`export interface LineItem extends HookRecord {
  name: string;
  qty: number | null;
  price: string | null;
  readonly twice: number | null;
  kind: "a" | "it's";
  tags: ("x" | "y")[] | null;
  file: FileRef | null;
  files: FileRef[] | null;
  parts: LineItemParts_[];
}`);
    expect(text).toContain('export interface LineItemParts_ extends HookRow {\n  at: string;');
    expect(text).toContain('  line_item: LineItem;\n  line_item_parts: LineItemParts;\n');
    expect(text.split('interface LineItemParts ').length).toBe(2);
  });

  it('is read the same however it is laid out, but not when a field differs', () => {
    const text = types();
    const other = `// a license\n${text}`
      .replaceAll('"a"', "'a'")
      .replace(/;$/gm, '')
      .replace('kind: ', 'kind:\n    | ');
    expect(sameTypes(other, text)).toBe(true);
    expect(sameTypes(text.replace('qty: number', 'qty: string'), text)).toBe(false);
    expect(sameTypes(text.replace('  qty: number | null;\n', ''), text)).toBe(false);
  });
});

describe('HK004', () => {
  const load = (text: string, path = 'hooks/_types.d.ts') =>
    loadSpec([APP, OBJECT, OTHER, { path, text }], { root: 'my/app' });

  it('warns when the types are behind the spec', () => {
    const r = load(types().replace('  qty: number | null;\n', ''));
    expect(r.model).toBeDefined();
    expect(r.warnings).toMatchObject([
      {
        file: 'hooks/_types.d.ts',
        line: 1,
        code: 'HK004',
        hint: expect.stringMatching(/specdesk types my\/app$/),
      },
    ]);
  });

  it('is silent when they are not, and about declarations the app wrote itself', () => {
    expect(load(types()).warnings).toBeUndefined();
    const own = load('export type Mine = 1;', 'hooks/mine.d.ts');
    expect([own.diagnostics, own.warnings]).toEqual([[], undefined]);
  });
});
