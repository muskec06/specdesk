// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rules between fields while somebody types (faz-29/01). */
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { sayError } from './say-error.js';
import type { ApiIssue } from './source.js';
import { formView } from './views.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: x\nroles: [r]\nlanguages: [en, tr]\n' },
  {
    path: 'objects/trip.yaml',
    text: `object: trip
fields:
  from_day: date
  to_day: date
  price: { type: int, default: 0 }
  days: { type: int, default: 2 }
  total: { type: int, computed: price * days }
permissions: { r: all }
checks:
  order: { must: to_day >= from_day, message: { en: It ends first, tr: Önce bitiyor } }
  some: { must: price > 0, message: Give a price }
  cheap: { must: total < 100, message: Too dear, field: price }
`,
  },
]).model!;
const errors = (
  values: Record<string, unknown>,
  doc?: Record<string, unknown>,
  issues?: ApiIssue[],
) => {
  const vm = formView(
    model,
    'trip',
    doc &&
      ({ id: 'x', record_name: 'T', version: 1, ...doc } as unknown as Parameters<
        typeof formView
      >[2]),
    { lang: 'en', roles: ['r'] },
    { values, ...(issues ? { issues } : {}) },
  );
  return Object.fromEntries(vm.fields.filter((f) => f.error).map((f) => [f.name, f.error]));
};

it('says it at the field once a value of the rule is typed, not before', () => {
  expect(errors({})).toEqual({});
  expect(errors({ from_day: '2027-01-05' })).toEqual({});
  const no = 'DV029 It ends first';
  expect(errors({ from_day: '2027-01-05', to_day: '2027-01-04' })).toEqual({ to_day: no });
  expect(sayError(no, 'tr', model.objects, 'trip.to_day')).toBe('Önce bitiyor');
  expect(errors({ price: 0 })).toEqual({ price: 'DV029 Give a price' });
});

it('works out computed values first, and leaves an old record alone', () => {
  const old = { from_day: '2027-01-05', to_day: '2027-01-01', price: 10, days: 2, total: 20 };
  expect(errors({ days: 3 }, old)).toEqual({});
  expect(errors({ days: 30 }, old)).toEqual({ price: 'DV029 Too dear' });
  expect(errors({ to_day: '2027-01-02' }, old)).toEqual({ to_day: 'DV029 It ends first' });
});

it('takes back what the server said once the rule holds', () => {
  const said = [{ target: 'trip.to_day', code: 'DV029', message: 'It ends first' }];
  const from_day = '2027-01-05';
  expect(errors({ from_day, to_day: '2027-01-04' }, undefined, said)).toHaveProperty('to_day');
  expect(errors({ from_day, to_day: '2027-01-06' }, undefined, said)).toEqual({});
});
