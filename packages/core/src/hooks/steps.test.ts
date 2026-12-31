// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createRecordService, type Ctx, type Doc, type RecordService } from '../data/records.js';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { createJobRunner, type JobFn } from '../jobs/runner.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import type { HookFn, Hooks } from './types.js';

const model = (() => {
  const r = loadSpec([
    { path: 'hooks/_jobs.ts', text: 'export function daily() {}\n' },
    {
      path: 'app.yaml',
      text: 'app: lettings\nroles: [office, boss]\njobs: { daily: { cron: "5 0 * * *", hook: daily } }\n',
    },
    {
      path: 'objects/flat.yaml',
      text: `object: flat
title_field: name
fields:
  name: text
  state: { type: select, options: [free, let], readonly: true }
workflow:
  field: state
  initial: free
  transitions:
    let: { from: free, to: let, roles: [office] }
    empty: { from: let, to: free, roles: [office] }
permissions: { office: all, boss: all }
`,
    },
    {
      path: 'objects/lease.yaml',
      text: `object: lease
fields:
  flat: { type: link, to: flat }
  first_day: date
  last_day: date
  why: text
  begun: { type: datetime, readonly: true }
  note: { type: text, readonly: true }
  status: { type: select, options: [draft, running, over], readonly: true }
workflow:
  field: status
  initial: draft
  locked: [over]
  transitions:
    start: { from: draft, to: running, roles: [office], if: first_day <= today(), set: { begun: now() }, not_by: [created_by], notify: [{ to: office, title: "{record_name} runs" }] }
    end: { from: running, to: over, roles: [boss], require: [why], approvals: { need: 2 } }
    again: { from: over, to: running, roles: [boss] }
permissions: { office: all, boss: all }
`,
    },
  ]);
  if (!r.model) throw new Error(JSON.stringify(r.diagnostics));
  return r.model;
})();

let db: Db;
let office: Ctx;
let svc: RecordService;
let flat: Doc;
let hooks: Hooks;
const fns: { save?: HookFn | undefined; step?: HookFn | undefined } = {};
const NOW = new Date('2027-01-10T00:05:00Z');

/** The flat follows its lease. */
const follow: HookFn = async (ctx, doc, prev) => {
  if (doc['status'] === prev?.['status']) return;
  const id = String(doc['flat']);
  if (doc['status'] === 'running') await ctx.records.transition('flat', id, 'let');
  if (doc['status'] === 'over') await ctx.records.transition('flat', id, 'empty');
};
const daily: JobFn = async (ctx) => {
  const { transition, list } = ctx.records;
  const due = await list('lease', { filter: { status: 'draft' } });
  for (const l of due.rows)
    if (String(l['first_day']) <= ctx.today) await transition('lease', l.id, 'start');
  const done = await list('lease', { filter: { status: 'running' } });
  for (const l of done.rows)
    if (String(l['last_day']) < ctx.today)
      await transition('lease', l.id, 'end', { why: 'time', note: 'by itself' });
};

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const u = await pf.createUser({ email: 'o@x.io' });
  await pf.addMember(t.id, u.id, ['office']);
  office = { tenantId: t.id, userId: u.id, roles: ['office'] };
  hooks = new Map([
    ['lease', { after_save: [{ name: 'follow', fn: (...a) => fns.save?.(...a) }] }],
    ['flat', { transitions: { let: { name: 'step', fn: (...a) => fns.step?.(...a) } } }],
  ]);
  svc = createRecordService(db, model, { hooks });
}, 60_000);
afterAll(() => db.close());
beforeEach(async () => {
  fns.save = follow;
  fns.step = undefined;
  await db.query(sql`DELETE FROM app_lettings.lease`);
  flat = await svc.insert(office, 'flat', { name: 'A1' });
});

const lease = (first_day: string, last_day: string) =>
  svc.insert(office, 'lease', { flat: flat.id, first_day, last_day });
const run = async (fn: JobFn) => {
  const jobs = createJobRunner({
    db,
    model,
    hooks,
    jobs: new Map([['daily', fn]]),
    clock: () => NOW,
  });
  const [r] = await jobs.run('daily');
  return r!.error ?? r!.status;
};
const state = async (object: string, id: string) => {
  const d = (await svc.get(office, object, id))!;
  return d['status'] ?? d['state'];
};

it('starts and ends leases at night, and the flat follows', async () => {
  const a = await lease('2027-01-10', '2027-12-31');
  const later = await lease('2027-01-11', '2027-12-31');
  expect(await run(daily)).toBe('ok');
  const now = (await svc.get(office, 'lease', a.id))!;
  expect([now['status'], now['begun']]).toEqual(['running', NOW.toISOString()]);
  expect(await state('lease', later.id)).toBe('draft');
  expect(await state('flat', flat.id)).toBe('let');
  const [told] = await db.query<{ title: string }>(
    sql`SELECT title FROM sd_core.notifications WHERE record_id = ${a.id}`,
  );
  expect(told!.title).toMatch(/ runs$/);
  // As the button does it: in the history, by nobody.
  expect((await svc.history(office, 'lease', a.id))[0]).toMatchObject({
    action: 'transition',
    transition: 'start',
    user_id: null,
  });
  await svc.update(office, 'lease', a.id, { last_day: '2027-01-09', version: now.version });
  expect(await run(daily)).toBe('ok');
  expect(await svc.get(office, 'lease', a.id)).toMatchObject({
    status: 'over',
    why: 'time',
    note: 'by itself',
  });
  expect(await state('flat', flat.id)).toBe('free');
});

it('asks what the step asks of a record, and takes all back when one fails', async () => {
  const a = await lease('2027-01-10', '2027-12-31');
  const b = await lease('2027-02-01', '2027-12-31');
  const step = (id: string, name: string): Promise<string> =>
    run(async (ctx) => {
      await ctx.records.transition('lease', a.id, 'start');
      await ctx.records.transition('lease', id, name);
    });
  expect(await step(b.id, 'start')).toMatch(/lease DV016 'start' needs first_day <= today\(\)/);
  expect(await step(a.id, 'start')).toMatch(/DV015 'start' runs from draft, not running/);
  expect(await step(a.id, 'end')).toMatch(/lease\.why DV017/);
  expect(await step(a.id, 'stop')).toMatch(/DA007 'stop' is not a transition of lease/);
  expect(await state('lease', a.id)).toBe('draft');
  expect(await state('flat', flat.id)).toBe('free');
});

it('names the step to whoever writes the state', async () => {
  const a = await lease('2027-01-10', '2027-12-31');
  expect(
    await run(async (ctx) => void (await ctx.records.update('lease', a.id, { status: 'over' }))),
  ).toMatch(
    /lease\.status DV014 .*\(start, end, again\): ctx\.records\.transition\('lease', id, 'end'\)$/,
  );
  const person = await svc
    .update(office, 'lease', a.id, { status: 'over', version: a.version })
    .catch((e: Error) => e.message);
  expect(person).toMatch(/\(start, end, again\)$/);
});

it('does not run a step of the record it is about to write', async () => {
  fns.step = async (ctx, doc) => {
    await ctx.records.transition('flat', String(doc['id']), 'let');
  };
  await expect(svc.transition(office, 'flat', flat.id, 'let', undefined)).rejects.toThrow(
    /transition\('flat'\): .* run its transition in the after_save hook$/,
  );
});

it('stops hooks that never end', async () => {
  const a = await lease('2027-01-10', '2027-12-31');
  let n = 0;
  fns.save = async (ctx, doc) => {
    n++;
    const id = String(doc['id']);
    if (doc['status'] === 'running') await ctx.records.transition('lease', id, 'end', { why: 'x' });
    else if (doc['status'] === 'over') await ctx.records.transition('lease', id, 'again');
  };
  expect(await run((ctx) => void ctx.records.transition('lease', a.id, 'start'))).toMatch(
    /^hook follow \(lease after_save\) failed: hooks run one another 50 deep/,
  );
  // Twice: a job is tried again.
  expect(n).toBeLessThanOrEqual(100);
  expect(await state('lease', a.id)).toBe('draft');
});
