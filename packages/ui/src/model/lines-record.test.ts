// SPDX-License-Identifier: AGPL-3.0-or-later
/** A form shows the lines that read their record as the server will store them (faz-41/03). */
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { renderForm } from '../text/render.js';
import { formView } from './form-view.js';
import type { ViewOptions } from './views.js';

const { model } = loadSpec([
  { path: 'app.yaml', text: 'app: feast\nlanguages: [en, tr]\nroles: [cook]\n' },
  {
    path: 'objects/order.yaml',
    text: `object: order
fields:
  guests: { type: int, label: { en: Guests, tr: Davetli } }
  code: { type: text, readonly: true, label: { en: Code, tr: Kod } }
  lines:
    type: table
    label: { en: Lines, tr: Satırlar }
    fields:
      portions: { type: int, default: "= order.guests", label: { en: Portions, tr: Porsiyon } }
permissions: { cook: all }
`,
  },
]);
const o = (lang: 'en' | 'tr'): ViewOptions => ({ lang, roles: ['cook'] }) as ViewOptions;

it('follows the record while it is typed, and says so in the language of the reader', () => {
  const doc = {
    id: '1',
    record_name: '1',
    version: 1,
    guests: 10,
    lines: [
      { id: 'a', portions: 10 },
      { id: 'b', portions: 4 },
    ],
  };
  const portions = (values?: Record<string, unknown>) =>
    formView(model!, 'order', doc, o('en'), values ? { values } : {})
      .fields.find((f) => f.name === 'lines')!
      .table!.rows.map((r) => [r.cells[0]!.text, r.worked?.['portions']?.typed]);
  expect(portions()).toEqual([
    ['10', false],
    ['4', true],
  ]);
  expect(portions({ guests: 12 })).toEqual([
    ['12', false],
    ['4', true],
  ]);
  const text = (lang: 'en' | 'tr') =>
    renderForm(formView(model!, 'order', doc, o(lang), { values: { guests: 12 } }), lang);
  expect(text('en')).toContain('Code: — (read-only)');
  expect(text('en')).toContain('row 2 Portions: typed; worked out: 12');
  expect(text('tr')).toContain('Kod: — (salt okunur)');
  expect(text('tr')).toContain('Porsiyon: elle yazıldı; hesaplanan: 12');
});
