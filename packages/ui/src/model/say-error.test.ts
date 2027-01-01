// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ObjectDef } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { sayError, sayErrorLine, sayNotice } from './say-error.js';

const l = (en: string, tr = en) => ({ en, tr });
const def = {
  name: 'order',
  fields: [
    { name: 'due', label: l('Due', 'Termin') },
    {
      name: 'lines',
      label: l('Items', 'Kalemler'),
      fields: [{ name: 'qty', label: l('Quantity', 'Miktar') }],
    },
  ],
} as unknown as ObjectDef;

it('says a problem in the words of the reader', () => {
  expect(sayError("DV001 'due' is required", 'en')).toBe('Please fill this in.');
  expect(sayError("DV001 'due' is required", 'tr')).toBe('Lütfen doldurun.');
  expect(sayError("DV003 'name' has 9 characters, max 5", 'en')).toBe(
    'Too long: at most 5 characters.',
  );
  expect(sayError("DV004 'qty' is 0, min 1", 'tr')).toBe('En az 1 olmalı.');
  expect(sayError("DV005 'qty' is too large", 'en')).toBe('This value is out of range.');
  // A hook speaks for itself, without its code.
  expect(sayError('TR004 No seat left', 'tr')).toBe('No seat left');
  expect(sayError('plain', 'en')).toBe('plain');
});

it('is not kept busy by a long text of somebody else', () => {
  const long = ' assigned x'.repeat(40_000);
  const from = performance.now();
  expect(sayNotice(long, 'en')).toBe(long);
  sayError(`DV004 ${'1.'.repeat(200_000)}x`, 'en');
  expect(performance.now() - from).toBeLessThan(200);
  expect(sayError('DV028 a linked record does not allow it', 'tr')).toBe(
    'Bağlı bir kayıt buna izin vermiyor.',
  );
});

it('says how much is left, and what nobody here can fill in', () => {
  expect(sayError("DV028 'left' must be at least 0, not -2 (now 7)", 'en')).toBe(
    'Left: At least 0. Now 7, it would be -2.',
  );
  const over = "DV028 R-1 does not allow it: 'open' must be at least 0, not -500.50 (now 12000.00)";
  expect(sayError(over, 'en')).toBe(
    'R-1 does not allow it. Open: At least 0. Now 12,000.00, it would be -500.50.',
  );
  expect(sayError(over, 'tr')).toContain('En az 0 olmalı. Şu an 12.000,00, -500,50 olurdu.');
  // An older server says less.
  expect(sayError("DV028 S does not allow it: 'left' must be at least 0", 'en')).toBe(
    'S does not allow it. Left: At least 0.',
  );
  expect(sayError("DA002 unknown field 'iban'", 'en')).toBe('You cannot fill this in.');
});

it('names the field and the row in the box above a form', () => {
  expect(sayErrorLine("order.lines[0].qty DV001 'qty' is required", [def], 'en')).toBe(
    'Items, row 1, Quantity: Please fill this in.',
  );
  expect(sayErrorLine("order.due DV001 'due' is required", [def], 'tr')).toBe(
    'Termin: Lütfen doldurun.',
  );
  expect(sayErrorLine('order PO001 closed', [def], 'en')).toBe('closed');
  expect(sayErrorLine('order DA016 no rate for USD', [def], 'en')).toBe(
    'order DA016 no rate for USD',
  );
});

it('names what a record belongs to and what needs it (faz-45/01a)', () => {
  const job = {
    name: 'job',
    label: l('Job', 'İş'),
    workflow: { field: 'state' },
    fields: [
      {
        name: 'state',
        label: l('State'),
        options: [{ value: 'paid', label: l('Paid', 'Ödendi') }],
      },
    ],
  } as unknown as ObjectDef;
  const line = { name: 'line', label: l('Line', 'Satır'), fields: [] } as unknown as ObjectDef;
  const as = (text: string, lang: 'en' | 'tr') => sayError(text, lang, [job, line], 'line');
  expect(as("DA019 locked with job J (1) in state 'paid'", 'en')).toBe(
    'This belongs to Job J (1) (Paid) and can no longer be changed.',
  );
  expect(as('DA019 locked with a job', 'en')).toBe(
    'This belongs to Job and can no longer be changed.',
  );
  expect(as('DA025 needed by 5 line: A, B, C, …', 'tr')).toBe(
    'Başka kayıtların buna ihtiyacı var. Satır (5): A, B, C, ….',
  );
  expect(as('DA025 needed by records you do not see', 'en')).toBe('Other records need this one.');
});
