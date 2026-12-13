// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Field } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { alignOf, formatValue, recordTitle } from './format.js';

const f = (type: Field['type'], extra: Partial<Field> = {}): Field => ({
  name: 'x',
  type,
  label: { en: 'X' },
  required: false,
  readonly: false,
  hidden: false,
  unique: false,
  index: false,
  ...extra,
});

describe('formatValue', () => {
  const titles = new Map([['supplier:0190a5d6-4e3f-7c2b-9a1d-1234567890ab', 'Bolt & Co']]);
  it.each<[Field, unknown, string, string]>([
    [f('text'), 'Bolts', 'Bolts', 'Bolts'],
    [f('int'), 12345, '12,345', '12.345'],
    [f('decimal', { scale: 3 }), '1234.5', '1,234.5', '1.234,5'],
    [
      f('decimal'),
      '12345678901234567.125',
      '12,345,678,901,234,567.125',
      '12.345.678.901.234.567,125',
    ],
    [f('money'), '1234.5', '€1,234.50', '€1.234,50'],
    [f('bool'), true, 'Yes', 'Evet'],
    [f('bool'), false, 'No', 'Hayır'],
    [f('date'), '2027-01-15', 'Jan 15, 2027', '15 Oca 2027'],
    [f('datetime'), '2026-12-12T09:05:00.000Z', 'Dec 12, 2026, 9:05 AM', '12 Ara 2026 09:05'],
    [
      f('select', { options: [{ value: 'draft', label: { en: 'Draft', tr: 'Taslak' } }] }),
      'draft',
      'Draft',
      'Taslak',
    ],
    [
      f('link', { to: 'supplier' }),
      '0190a5d6-4e3f-7c2b-9a1d-1234567890ab',
      'Bolt & Co',
      'Bolt & Co',
    ],
    [f('link', { to: 'supplier' }), '0190a5d6-0000-7c2b-9a1d-1234567890ab', '0190a5d6', '0190a5d6'],
    [f('attachment'), [{}, {}], '2 file(s)', '2 dosya'],
    [
      f('attachment'),
      { id: 'f1', name: 'quote.pdf', size: 2048, type: 'application/pdf' },
      'quote.pdf (2 KB)',
      'quote.pdf (2 KB)',
    ],
    [f('table'), [{}], '1 row(s)', '1 satır'],
    [f('text'), null, '', ''],
  ])('%#: %s', (field, value, en, tr) => {
    expect(formatValue(field, value, { lang: 'en', currency: 'EUR', titles })).toBe(en);
    expect(formatValue(field, value, { lang: 'tr', currency: 'EUR', titles })).toBe(tr);
  });

  it('formats datetimes in the given time zone', () => {
    expect(
      formatValue(f('datetime'), '2026-12-12T22:30:00Z', {
        lang: 'tr',
        timeZone: 'Europe/Istanbul',
      }),
    ).toBe('13 Ara 2026 01:30');
  });

  it('aligns numbers right and titles records by title field', () => {
    expect(alignOf(f('money'))).toBe('right');
    expect(alignOf(f('text'))).toBe('left');
    const doc = { id: 'a', record_name: 'PR-1', version: 1, subject: 'Bolts' };
    expect(recordTitle(undefined, doc)).toBe('PR-1');
    expect(
      recordTitle(
        { name: 'pr', label: {}, fields: [], permissions: {}, title_field: 'subject' },
        doc,
      ),
    ).toBe('Bolts');
  });
});
