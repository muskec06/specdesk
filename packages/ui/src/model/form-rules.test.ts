// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rules between fields while somebody types (faz-29/01). */
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { loadPatterns } from './patterns.js';
import { sayError } from './say-error.js';
import type { ApiIssue } from './source.js';
import { formView } from './form-view.js';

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

const shaped = loadSpec([
  { path: 'app.yaml', text: 'app: x\nroles: [r]\nlanguages: [en, tr]\n' },
  {
    path: 'objects/car.yaml',
    text: `object: car
fields:
  plate: { type: text, pattern: '\\d{2} [A-Z]{1,3} \\d{2,4}', pattern_message: { en: Like 34 ABC 123, tr: 34 ABC 123 gibi } }
  day: { type: date, label: { en: Day, tr: Gün } }
  parts: { type: table, fields: { no: { type: text, pattern: 'P\\d', pattern_message: Like P1 } } }
permissions: { r: all }
unique: [[plate, day]]
`,
  },
]).model!;

it('says a text cannot fit its pattern any more, not that it is half typed', async () => {
  await loadPatterns();
  const said = (values: Record<string, unknown>, issues: ApiIssue[] = []) => {
    const vm = formView(shaped, 'car', undefined, { lang: 'en', roles: ['r'] }, { values, issues });
    return [vm.fields[0]!.error, ...(vm.fields[2]!.table?.rows ?? []).map((r) => r.issues['no'])];
  };
  const no = 'DV030 Like 34 ABC 123';
  expect(['', '3', '34 AB', '34 AB 1', '34 AB 12'].map((plate) => said({ plate })[0])).toEqual(
    Array(5).fill(undefined),
  );
  expect(said({ plate: '34 ab' })).toEqual([no]);
  expect(said({ parts: [{ no: 'P' }, { no: 'x' }] })).toEqual([
    undefined,
    undefined,
    'DV030 Like P1',
  ]);
  // The server's word about half a text stays until it fits.
  const issues = [{ target: 'car.plate', code: 'DV030', message: 'Like 34 ABC 123' }];
  expect(said({ plate: '34 AB 1' }, issues)[0]).toBe(no);
  expect(said({ plate: '34 AB 12' }, issues)[0]).toBeUndefined();
  expect(sayError(no, 'tr', shaped.objects, 'car.plate')).toBe('34 ABC 123 gibi');
  const taken = "DA014 values of 'plate, day' are already used together";
  expect(sayError(taken, 'tr', shaped.objects, 'car.plate')).toBe(
    'Başka bir kayıtta bu değerler birlikte var: Plate, Gün.',
  );
  expect(sayError(taken, 'en', shaped.objects, 'car.plate')).toBe(
    'Another record already has the same Plate, Day.',
  );
});
