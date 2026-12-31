// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { alongWith, amendValues, copyValues, moveDate, nextRepeat, repeatDay } from './copy.js';
import { loadSpec } from './load.js';

it('keeps the day of the month where the month has it', () => {
  const days = (every: 'month' | 'year', step: number, start: string) =>
    [0, 1, 2, 3].map((n) => repeatDay(start, every, step, n));
  expect(days('month', 1, '2027-01-31')).toEqual([
    '2027-01-31',
    '2027-02-28',
    '2027-03-31',
    '2027-04-30',
  ]);
  expect(days('month', 3, '2026-11-30')[1]).toBe('2027-02-28');
  expect(days('year', 1, '2028-02-29')).toEqual([
    '2028-02-29',
    '2029-02-28',
    '2030-02-28',
    '2031-02-28',
  ]);
  expect(repeatDay('2026-12-28', 'week', 2, 1)).toBe('2027-01-11');
});

it('finds the next day of a rhythm by its first day, however long ago', () => {
  for (const every of ['day', 'week', 'month', 'year'] as const)
    for (const step of [1, 2, 5]) {
      const start = '2024-01-31';
      let seen = start;
      for (let n = 1; n < 30; n++) {
        const next = repeatDay(start, every, step, n);
        expect(nextRepeat(start, every, step, seen)).toBe(next);
        expect(nextRepeat(start, every, step, moveDate(next, 0, -1))).toBe(next);
        seen = next;
      }
    }
  expect(nextRepeat('2027-01-10', 'month', 1, '2026-12-24')).toBe('2027-01-10');
});

it('moves the other dates along with the rhythm', () => {
  const month = alongWith('2026-12-01', '2027-02-01', 'month');
  expect([month('2026-12-01'), month('2026-12-31')]).toEqual(['2027-02-01', '2027-02-28']);
  // Made on the 24th, first copy on the 1st: a week and a day later.
  expect(alongWith('2026-12-24', '2027-01-01', 'month')('2027-01-10')).toBe('2027-01-18');
  expect(alongWith('2026-12-24', '2026-12-31', 'week')('2026-12-30')).toBe('2027-01-06');
});

it('dates a copy of a rhythm by its day and leaves out what the person said', () => {
  const { model, diagnostics } = loadSpec([
    { path: 'app.yaml', text: 'app: a\nlabel: A\nroles: [r]\ntimezone: Europe/Berlin\n' },
    {
      path: 'objects/bill.yaml',
      text: `object: bill
label: Bill
repeat: true
fields:
  day: { type: date, default: today }
  due: date
  at: datetime
  note: text
  code: { type: text, unique: true }
  rows: { type: table, fields: { on: date, what: text } }
permissions: { r: all }
`,
    },
  ]);
  expect(diagnostics).toEqual([]);
  const def = model!.objects[0]!;
  expect(def.repeat).toBe(true);
  const doc = {
    day: '2026-09-15',
    due: '2026-09-30',
    // 08:00 in Berlin, in summer time and then in winter time.
    at: '2026-09-15T06:00:00.000Z',
    note: 'n',
    code: 'X1',
    rows: [{ id: '1', on: '2026-09-20', what: 'w' }],
  };
  const { values, left } = copyValues(def, doc, {
    day: '2026-11-15',
    date: alongWith('2026-09-15', '2026-11-15', 'month'),
    skip: ['note'],
  });
  expect(values).toEqual({
    day: '2026-11-15',
    due: '2026-11-30',
    at: '2026-11-15T07:00:00.000Z',
    rows: [{ on: '2026-11-20', what: 'w' }],
  });
  expect(left.map((f) => f.name)).toEqual(['code']);
  // A copy by a person: the day starts again, the others stay.
  expect(copyValues(def, doc).values).toMatchObject({ due: '2026-09-30', note: 'n' });
  expect(copyValues(def, doc).values).not.toHaveProperty('day');
});

it('leaves out what is about one day, and says so', () => {
  const { model } = loadSpec([
    { path: 'app.yaml', text: 'app: vet\nroles: [vet]\n' },
    {
      path: 'objects/visit.yaml',
      text: `object: visit
fields:
  animal: {type: text}
  weight: {type: decimal, copy: false}
  temp: {type: decimal, copy: false, required: true}
  drugs:
    type: table
    fields: {name: {type: text}, batch: {type: text, copy: false}}
  notes: {type: table, copy: false, fields: {text: {type: text}}}
permissions: {vet: all}
`,
    },
  ]);
  const def = model!.objects[0]!;
  const doc = {
    animal: 'Rex',
    weight: '41.0',
    temp: '38.5',
    drugs: [{ id: '1', name: 'A', batch: 'X7' }],
    notes: [{ id: '2', text: 'n' }],
  };
  const { values, left } = copyValues(def, doc);
  expect(values).toEqual({ animal: 'Rex', drugs: [{ name: 'A' }] });
  expect(left.map((f) => f.name)).toEqual(['weight', 'temp', 'batch', 'notes']);
  // One that comes back by itself takes what it cannot be without.
  const move = { day: '2027-01-01', date: (d: string) => d, skip: [] };
  expect(copyValues(def, doc, move).values).toHaveProperty('temp', '38.5');
  // A correction is the same record: nothing is left out.
  expect(amendValues(def, doc)).toMatchObject({ weight: '41.0', notes: [{ text: 'n' }] });
});
