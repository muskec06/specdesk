// SPDX-License-Identifier: AGPL-3.0-or-later
/** Hooks that write other records: long chains, and what the person behind them is told (faz-43/05). */
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRecordService, type Ctx, type RecordService } from '../data/records.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import type { HookFn, Hooks } from './types.js';

const { model, diagnostics } = loadSpec([
  { path: 'app.yaml', text: 'app: plan\nroles: [staff, boss]\n' },
  {
    path: 'objects/task.yaml',
    text: `object: task
fields:
  after: { type: link, to: task }
  day: int
  why: text
  paid: int
  state: { type: select, options: [open, over], readonly: true }
workflow: { field: state, initial: open, transitions: { finish: { from: open, to: over, roles: [staff], require: [why] } } }
permissions: { staff: all }
`,
  },
  {
    path: 'objects/budget.yaml',
    text: `object: budget
title_field: name
fields:
  name: text
  given: { type: int, read: [boss] }
  spent: { type: int, sum: entry.amount, read: [boss] }
  left: { type: int, computed: given - spent, min: 0, read: [boss] }
permissions: { boss: all }
`,
  },
  {
    path: 'objects/entry.yaml',
    text: 'object: entry\nfields: { budget: { type: link, to: budget }, amount: int }\npermissions: { boss: all }\n',
  },
]);

let db: Db;
let svc: RecordService;
let all: Ctx;
const as = (...roles: string[]): Ctx => ({ ...all, roles });
let save: HookFn | undefined;

beforeAll(async () => {
  expect(diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model!));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const u = await pf.createUser({ email: 'ann@x.test' });
  await pf.addMember(t.id, u.id, ['staff']);
  all = { tenantId: t.id, userId: u.id };
  const fn: HookFn = (ctx, doc, prev) => save?.(ctx, doc, prev);
  const hooks: Hooks = new Map([['task', { after_save: [{ name: 'save', fn }] }]]);
  svc = createRecordService(db, model!, { hooks });
});
afterAll(() => db.close());

it('moves a long plan one by one', async () => {
  const ids: string[] = [];
  for (let i = 0; i < 70; i++)
    ids.push((await svc.insert(all, 'task', { day: i, after: ids.at(-1) ?? null })).id);
  save = async (ctx, doc, prev) => {
    if (doc['day'] === prev?.['day']) return;
    const { rows } = await ctx.records.list('task', { filter: { after: String(doc['id']) } });
    for (const r of rows) await ctx.records.update('task', r.id, { day: Number(doc['day']) + 1 });
  };
  await svc.update(all, 'task', ids[0]!, { day: 100, version: 1 });
  expect((await svc.get(all, 'task', ids.at(-1)!))!['day']).toBe(169);
});

it('runs a step with values though the hook of the record writes it once more', async () => {
  save = async (ctx, doc) => {
    if (doc['why'] && !doc['paid'])
      await ctx.records.update('task', String(doc['id']), { paid: 1 });
  };
  const t = await svc.insert(all, 'task', {});
  const done = await svc.transition(as('staff'), 'task', t.id, 'finish', t.version, {
    values: { why: 'done' },
  });
  expect(done).toMatchObject({ state: 'over', paid: 1, why: 'done' });
});

it('tells a person nothing of a record they may not read, also when a hook wrote it', async () => {
  const b = await svc.insert(all, 'budget', { name: 'Salaries', given: 300 });
  save = async (ctx) => {
    await ctx.records.insert('entry', { budget: b.id, amount: 500 });
  };
  const told = (ctx: Ctx) =>
    svc.insert(ctx, 'task', {}).then(
      () => '',
      (e: Error) => e.message,
    );
  expect(await told(as('staff'))).toMatch(/DV028 a linked record does not allow it/);
  expect(await told(as('staff'))).not.toMatch(/300|Salaries/);
  expect(await told(as('staff', 'boss'))).toMatch(/Salaries .* not -200 \(now 300\)/);
  // A job has nobody to hide it from.
  expect(await told({ tenantId: all.tenantId })).toMatch(/now 300/);
});
