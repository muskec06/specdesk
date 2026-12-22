// SPDX-License-Identifier: AGPL-3.0-or-later
/** Values a before_save hook writes are checked like any other (faz-17/04c2, D-198). */
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRecordService, type Ctx, type Doc } from '../data/records.js';
import { uuidv7 } from '../data/uuid.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import type { HookFn } from './types.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: hv\nroles: [r]\n' },
  {
    path: 'objects/firm.yaml',
    text: 'object: firm\ntitle_field: name\nfields: { name: text }\npermissions: { r: all }\n',
  },
  {
    path: 'objects/person.yaml',
    text: 'object: person\ntitle_field: name\nfields: { name: text, firm: { type: link, to: firm } }\npermissions: { r: all }\n',
  },
  {
    path: 'objects/job.yaml',
    text: `object: job
fields:
  title: { type: text, required: true }
  size: { type: select, options: [s, l] }
  due: date
  at: { type: datetime, readonly: true }
  firm: { type: link, to: firm }
  person: { type: link, to: person, filter: 'firm={firm}' }
  twice: { type: int, computed: 'n * 2' }
  n: int
  lines:
    type: table
    fields:
      item: { type: text, required: true }
      qty: { type: int, min: 1 }
      day: date
      double: { type: int, computed: 'qty * 2' }
      who: { type: link, to: person, filter: 'firm={firm}' }
      who_name: { type: text, fetch: who.name }
permissions: { r: all }
`,
  },
]).model!;
const ctx: Ctx = { tenantId: uuidv7(), userId: uuidv7(), roles: ['r'] };
let db: Db;
let a: Doc;
let b: Doc;
let ann: Doc;

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const svc = createRecordService(db, model);
  a = await svc.insert(ctx, 'firm', { name: 'A' });
  b = await svc.insert(ctx, 'firm', { name: 'B' });
  ann = await svc.insert(ctx, 'person', { name: 'Ann', firm: a.id });
});
afterAll(() => db.close());

const save = (fn: HookFn, input: Record<string, unknown> = {}) =>
  createRecordService(db, model, {
    hooks: new Map([['job', { before_save: [{ name: 'h', fn }] }]]),
  })
    .insert(ctx, 'job', { title: 'T', ...input })
    .catch((e: unknown) => (e as Error).message);

it('refuses wrong values with the field and code', async () => {
  const set = (values: Record<string, unknown>, input?: Record<string, unknown>) =>
    save((_c, doc) => void Object.assign(doc, values), input);
  expect(await set({ size: 'xl' })).toMatch(/^job\.size DV/);
  expect(await set({ due: 'soon' })).toMatch(/^job\.due DV/);
  expect(await set({ title: undefined })).toMatch(/^job\.title DV001/);
  expect(await set({ firm: uuidv7() })).toMatch(/^job\.firm DV010/);
  // The link filter holds for a link the hook sets, and when it changes the named field.
  expect(await set({ person: ann.id }, { firm: b.id })).toMatch(/^job\.person DV013/);
  expect(await set({ firm: b.id }, { firm: a.id, person: ann.id })).toMatch(/^job\.person DV013/);
});

it('writes good ones, dates as Date too, and computes after them', async () => {
  const r = await save((_c, doc) => {
    doc['due'] = new Date('2027-04-05T10:00:00Z');
    doc['at'] = new Date('2027-04-05T10:00:00Z');
    doc['n'] = 4;
    doc['firm'] = a.id;
    doc['person'] = ann.id;
  });
  expect(r).toMatchObject({ due: '2027-04-05', at: '2027-04-05T10:00:00.000Z', n: 4, twice: 8 });
  expect(r).toMatchObject({ person: ann.id });
});

type Row = Record<string, unknown>;
const rowsOf = (d: Record<string, unknown>) => d['lines'] as Row[];

it('checks the child rows it changes or adds (faz-18/02a)', async () => {
  const add = (row: Row, input?: Row) =>
    save((_c, doc) => void (doc['lines'] = [...(rowsOf(doc) ?? []), row]), input);
  const one = { lines: [{ item: 'A', qty: 1 }] };
  expect(await add({ item: 'B', qty: 'many' }, one)).toMatch(/^job\.lines\[1\]\.qty DV002/);
  expect(await add({ item: 'B', qty: 0 }, one)).toMatch(/^job\.lines\[1\]\.qty DV004/);
  expect(await add({ qty: 2 }, one)).toMatch(/^job\.lines\[1\]\.item DV001/);
  expect(await add({ item: 'B', nope: 1 }, one)).toMatch(/^job\.lines\[1\]\.nope DA002/);
  expect(await add({ item: 'B', who: uuidv7() }, one)).toMatch(/^job\.lines\[1\]\.who DV010/);
  expect(await add({ item: 'B', who: ann.id }, { ...one, firm: b.id })).toBe(
    'job.lines[1].who DV013 person Ann does not match firm=B',
  );
  expect(await save((_c, doc) => void (doc['lines'] = 'x'))).toMatch(/^job\.lines DV002/);
  const ok = await add(
    { item: 'B', qty: '3', day: new Date('2027-04-05T10:00:00Z'), who: ann.id, double: 99 },
    one,
  );
  expect(rowsOf(ok as Doc)).toMatchObject([
    { item: 'A', qty: 1, double: 2 },
    { item: 'B', qty: 3, day: '2027-04-05', double: 6, who_name: 'Ann' },
  ]);
});

it('leaves rows alone that the hook did not touch', async () => {
  const plain = createRecordService(db, model);
  const eve = await plain.insert(ctx, 'person', { name: 'Eve', firm: a.id });
  const lines = [
    { item: 'A', qty: 1, who: eve.id },
    { item: 'B', qty: 2 },
  ];
  const first = await plain.insert(ctx, 'job', { title: 'T', firm: a.id, lines });
  // Eve has moved: her row would not pass today, but the hook changes the other one.
  await plain.update(ctx, 'person', eve.id, { version: eve.version, firm: b.id });
  const update = (fn: HookFn) =>
    createRecordService(db, model, {
      hooks: new Map([['job', { before_save: [{ name: 'h', fn }] }]]),
    }).update(ctx, 'job', first.id, { version: first.version, title: 'U' });
  // It counts when the hook changes the field the filter names (Eve is not of firm C).
  const c = await plain.insert(ctx, 'firm', { name: 'C' });
  await expect(
    update((_c, d) => {
      d['firm'] = c.id;
      rowsOf(d)[1]!['qty'] = 5;
    }),
  ).rejects.toThrow('job.lines[0].who DV013 person Eve does not match firm=C');
  const r = await update((_c, d) => void (rowsOf(d)[1]!['qty'] = 5));
  expect(rowsOf(r)).toMatchObject([
    { id: rowsOf(first)[0]!['id'], who: eve.id, qty: 1 },
    { id: rowsOf(first)[1]!['id'], qty: 5, double: 10 },
  ]);
});

it('names only what the caller may read (DV013)', async () => {
  const strict = structuredClone(model);
  strict.objects.find((o) => o.name === 'firm')!.permissions = {};
  const svc = createRecordService(db, strict);
  await expect(svc.insert(ctx, 'job', { title: 'T', firm: b.id, person: ann.id })).rejects.toThrow(
    /job\.firm DV010/,
  );
  const own = await createRecordService(db, model).insert(ctx, 'job', { title: 'T', firm: b.id });
  await expect(
    svc.update(ctx, 'job', own.id, { version: own.version, person: ann.id }),
  ).rejects.toThrow(`job.person DV013 person Ann does not match firm=${b.id}`);
  strict.objects.find((o) => o.name === 'job')!.fields.find((f) => f.name === 'firm')!.read = ['x'];
  await expect(
    createRecordService(db, strict).update(ctx, 'job', own.id, {
      version: own.version,
      person: ann.id,
    }),
  ).rejects.toThrow('job.person DV013 person Ann does not match firm={firm}');
});
