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
    text: 'object: firm\nfields: { name: text }\npermissions: { r: all }\n',
  },
  {
    path: 'objects/person.yaml',
    text: 'object: person\nfields: { name: text, firm: { type: link, to: firm } }\npermissions: { r: all }\n',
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
