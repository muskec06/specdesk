// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Field } from '@specdesk/spec/browser';
import { expect, it } from 'vitest';
import type { Lang } from '../i18n.js';
import { pastedCells, readCell } from './paste.js';

it('takes a copied range apart, with breaks and quotes in a cell', () => {
  expect(pastedCells('one')).toBeUndefined();
  expect(pastedCells('one\n')).toBeUndefined();
  expect(pastedCells('a\tb\r\nc\t\r\n')).toEqual([
    ['a', 'b'],
    ['c', ''],
  ]);
  expect(pastedCells('"a\nb"\t"say ""x"""\n1\t2')).toEqual([
    ['a\nb', 'say "x"'],
    ['1', '2'],
  ]);
  expect(pastedCells('12" pipe\t3')).toEqual([['12" pipe', '3']]);
  expect(pastedCells('a\n\nb')).toEqual([['a'], [''], ['b']]);
});

const field = (type: Field['type'], rest: object = {}) =>
  ({ name: 'f', type, label: {}, ...rest }) as unknown as Field;

it('reads numbers as the sheet and the language write them', () => {
  const n = (v: string, lang: Lang = 'en') => readCell(field('decimal'), v, lang);
  for (const lang of ['en', 'tr'] as const) {
    expect(n('1,234.5', lang)).toBe('1234.5');
    expect(n('1.234,5', lang)).toBe('1234.5');
    expect(n('1.234.567', lang)).toBe('1234567');
    expect(n('0.125', lang)).toBe('0.125');
    expect(n('12,5', lang)).toBe('12.5');
    expect(n('-7', lang)).toBe('-7');
    expect(n('₺ 1 250,00', lang)).toBe('1250.00');
  }
  expect(n('1,234')).toBe('1234');
  expect(n('1.234')).toBe('1.234');
  expect(n('1,234', 'tr')).toBe('1.234');
  expect(n('1.234', 'tr')).toBe('1234');
  expect(n('about 5 or 6')).toBe('about 5 or 6');
  expect(n(' ')).toBeNull();
});

it('reads days, options and yes or no; what it cannot read stays', () => {
  const day = (v: string, lang: Lang) => readCell(field('date'), v, lang);
  expect(day('2026-01-31', 'en')).toBe('2026-01-31');
  expect(day('5.1.2026', 'en')).toBe('2026-01-05');
  expect(day('05/01/2026', 'tr')).toBe('2026-01-05');
  expect(day('01/31/2026', 'en')).toBe('2026-01-31');
  expect(day('31/01/2026', 'en')).toBe('2026-01-31');
  expect(day('05/01/2026', 'en')).toBe('05/01/2026');
  const unit = { options: [{ value: 'kg', label: { en: 'Kilo', tr: 'Kilogram' } }] };
  expect(readCell(field('select', unit), 'KİLOGRAM', 'tr')).toBe('kg');
  expect(readCell(field('select', unit), 'ton', 'en')).toBe('ton');
  expect(readCell(field('multiselect', unit), 'kilo; kg', 'en')).toEqual(['kg', 'kg']);
  expect(readCell(field('bool'), 'Evet', 'tr')).toBe(true);
  expect(readCell(field('bool'), '', 'tr')).toBe(false);
});
