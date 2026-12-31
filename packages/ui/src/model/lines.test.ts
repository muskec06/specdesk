// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import type { FormatOptions } from './format.js';
import { lineTexts } from './lines.js';

const { model } = loadSpec([
  { path: 'app.yaml', text: 'app: a\nroles: [x]\nlanguages: [en, tr]\n' },
  {
    path: 'objects/order.yaml',
    text: `object: order
fields:
  lines:
    type: table
    label: { en: Lines, tr: Satırlar }
    fields:
      item: { type: text, label: { en: Item, tr: Ürün } }
      qty: { type: int, label: { en: Quantity, tr: Miktar } }
      unit: { type: select, options: [pcs], label: { en: Unit, tr: Birim } }
      secret: { type: text, hidden: true }
permissions: { x: all }
`,
  },
]);
const table = model!.objects[0]!.fields[0]!;
const say = (lines: Parameters<typeof lineTexts>[1][2], lang: 'en' | 'tr' = 'en') =>
  lineTexts(table, lines ? [2, 2, lines] : [2, 2], { lang } as FormatOptions, [], {
    options: { 'lines.unit': { kg: { en: 'Kilo', tr: 'Kilo' } } },
  });

it('says each row that changed, in both languages', () => {
  const lines = [
    { n: 2, was: { qty: 1, unit: 'kg', secret: 'a' }, is: { qty: null, unit: 'pcs', secret: 'b' } },
    { n: 3, is: { item: 'Bolt', qty: 4 } },
    { n: 1, was: { item: 'Nut' } },
    { more: 1 },
  ];
  expect(say(lines)).toEqual([
    'Lines, row 2: Quantity 1 → —, Unit Kilo → Pcs',
    'Lines, row 3 added: Item Bolt, Quantity 4',
    'Lines, row 1 removed: Item Nut',
    'Lines: 1 more row',
  ]);
  expect(say(lines.slice(0, 1), 'tr')).toEqual([
    'Satırlar, 2. satır: Miktar 1 → —, Birim Kilo → Pcs',
  ]);
  // What did not change says which row it is.
  const named = { n: 2, was: { item: 'Bolt', qty: 1 }, is: { item: 'Bolt', qty: 2 } };
  expect(say([named])).toEqual(['Lines, row 2: Bolt · Quantity 1 → 2']);
  expect(say([])).toEqual(['Lines: rows in another order']);
  // One of before this was told: the numbers of rows are all there is.
  expect(say(undefined)).toBeUndefined();
  const many = Array.from({ length: 14 }, (_, i) => ({ n: i + 1, is: { item: `I${i}` } }));
  expect(say(many)).toHaveLength(11);
  expect(say(many)!.at(-1)).toBe('Lines: 4 more rows');
});
