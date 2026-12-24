// SPDX-License-Identifier: AGPL-3.0-or-later
/** Correcting a closed record (D-250). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeAll, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createComments } from './comments.js';
import { importRows, parseCsv } from './import.js';
import { createProposals } from './proposals.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { createRepeats } from './repeats.js';
import { createTimeline } from './timeline.js';

const APP = `app: shop
label: Shop
currency: TRY
roles: [clerk, boss, viewer]
`;
const bill = (amend: string) => `object: bill
naming: "B-{####}"
title_field: customer
repeat: true
fields:
  customer: { type: text, required: true }
  code: { type: text, unique: true }
  day: { type: date, default: today }
  due: { type: date, default: today }
  secret: { type: text, hidden: true }
  cost: { type: money, read: [boss] }
  status:
    { type: select, options: [open, paid, void], default: open, readonly: true }
  paid_by: { type: link, to: user, readonly: true }
  lines:
    type: table
    fields:
      item: { type: text, required: true }
      amount: { type: money, required: true }
  total: { type: money, computed: "sum(lines.amount)", readonly: true }
permissions:
  clerk: all
  boss: [read, create, update]
  viewer: [read]
workflow:
  field: status
${amend}  transitions:
    pay: { from: open, to: paid, roles: [clerk], set: { paid_by: $user } }
    drop: { from: [open, paid], to: void, roles: [clerk] }
`;

let db: Db;
let model: SpecModel;
let svc: RecordService;
let clerk: Ctx;

function spec(amend: string): SpecModel {
  const { model: m, diagnostics } = loadSpec([
    { path: 'app.yaml', text: APP },
    { path: 'objects/bill.yaml', text: bill(amend) },
  ]);
  expect(diagnostics).toEqual([]);
  return m!;
}

const boss = (): Ctx => ({ ...clerk, roles: ['boss'] });
const refused = (p: Promise<unknown>) =>
  p.then(
    () => 'done',
    (e: Error) => e.message,
  );
const paid = async (code: string, more: Record<string, unknown> = {}) => {
  const d = await svc.insert(clerk, 'bill', {
    customer: 'Acme',
    code,
    lines: [{ item: 'a', amount: '10' }],
    ...more,
  });
  return svc.transition(clerk, 'bill', d.id, 'pay', d.version);
};
const count = async (where: { field: string; op: 'eq' | 'null'; value: never }[] = []) =>
  (await svc.aggregate(clerk, 'bill', { measures: [{ fn: 'count' }], where }))[0]!.values[0];

beforeAll(async () => {
  db = await testDb();
  // An app from before `amend` gets the columns and the narrower unique index.
  await applyMigration(db, toPhysical(spec('')));
  const pf = createPlatform(db);
  const tenant = await pf.createTenant('T');
  const user = await pf.createUser({ email: 'c@x.test', password: 'long-enough-password' });
  await pf.addMember(tenant.id, user.id, ['clerk']);
  clerk = { tenantId: tenant.id, userId: user.id, roles: ['clerk'] };
  model = spec('  amend: { from: [paid], roles: [clerk, boss] }\n');
  await applyMigration(db, toPhysical(model));
  svc = createRecordService(db, model);
}, 60_000);

it('makes a copy that starts over, and locks the old record', async () => {
  const old = await paid('X1', { secret: 's', due: null });
  const next = await svc.amend(clerk, 'bill', old.id, old.version, {
    values: { customer: 'Acme 2' },
  });
  expect(next).toMatchObject({
    record_name: `${old.record_name}-1`,
    customer: 'Acme 2',
    code: 'X1',
    secret: 's',
    due: null,
    status: 'open',
    paid_by: null,
    amends: old.id,
    replaced_by: null,
    total: '10.0000',
  });
  const was = (await svc.get(clerk, 'bill', old.id))!;
  expect(was).toMatchObject({ status: 'paid', replaced_by: next.id, version: old.version + 1 });

  const locked = `bill DA018 replaced by ${next.record_name}`;
  expect(
    await refused(svc.update(clerk, 'bill', old.id, { customer: 'Q', version: was.version })),
  ).toBe(locked);
  expect(await refused(svc.remove(clerk, 'bill', old.id))).toBe(locked);
  expect(await refused(svc.amend(clerk, 'bill', old.id, old.version))).toBe(locked);
  expect(await svc.transitions(clerk, 'bill', old.id)).toEqual([]);
  expect(await refused(svc.transition(clerk, 'bill', old.id, 'drop', was.version))).toContain(
    'DV015',
  );

  // The next correction counts on; a value names the record that counts.
  const again = await svc.amend(
    clerk,
    'bill',
    next.id,
    (await svc.transition(clerk, 'bill', next.id, 'pay', next.version)).version,
  );
  expect(again.record_name).toBe(`${old.record_name}-2`);
  const r = await importRows(
    db,
    model,
    (tx) => createRecordService(tx, model),
    clerk,
    'bill',
    parseCsv('code,customer\nX1,From file\n') as never,
    { key: 'code' },
  );
  expect(r).toMatchObject({ ok: true, updated: 1 });
  expect(await svc.get(clerk, 'bill', again.id)).toMatchObject({ customer: 'From file' });
});

it('is refused by state, by role, and on a stale version', async () => {
  const open = await svc.insert(clerk, 'bill', { customer: 'Open' });
  expect(await refused(svc.amend(clerk, 'bill', open.id, 1))).toBe(
    'bill DA017 a record is corrected from paid, not open',
  );
  const old = await paid('X2');
  expect(await refused(svc.amend({ ...clerk, roles: ['viewer'] }, 'bill', old.id, 2))).toContain(
    'PE001',
  );
  expect(await refused(svc.amend(clerk, 'bill', old.id, 1))).toContain('DA004');
  expect(
    await refused(svc.amend(clerk, 'bill', old.id, 2, { values: { customer: '' } })),
  ).toContain('DV001');
  // Nothing was written by the refused ones.
  expect(await svc.get(clerk, 'bill', old.id)).toMatchObject({ version: 2, replaced_by: null });
});

it('gives two people who correct it at once one new record', async () => {
  const old = await paid('X3');
  const both = await Promise.all([
    refused(svc.amend(clerk, 'bill', old.id, old.version)),
    refused(svc.amend(boss(), 'bill', old.id, old.version)),
  ]);
  expect(both.sort()).toEqual([`bill DA018 replaced by ${old.record_name}-1`, 'done']);
  expect(await svc.list(clerk, 'bill', { filter: { amends: old.id } })).toMatchObject({ total: 1 });
});

it('keeps what the caller may not read, without showing it', async () => {
  const made = await paid('X4');
  const old = await svc.update(boss(), 'bill', made.id, { cost: '7', version: made.version });
  const next = await svc.amend(clerk, 'bill', old.id, old.version);
  expect(next).not.toHaveProperty('cost');
  expect(await svc.get(boss(), 'bill', next.id)).toMatchObject({ cost: '7.0000' });
});

it('leaves replaced records out of sums unless the filter names them', async () => {
  const before = await count();
  const old = await paid('X5');
  await svc.amend(clerk, 'bill', old.id, old.version);
  expect(await count()).toBe(Number(before) + 1);
  const replaced = await count([{ field: 'replaced_by', op: 'null', value: false as never }]);
  const all = await svc.list(clerk, 'bill', { limit: 1 });
  expect(Number(before) + 1 + Number(replaced)).toBe(all.total);
});

it('hands what comes back on a rhythm to the record that counts', async () => {
  const old = await paid('X8');
  const rhythms = createRepeats(db, model);
  const day = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
  await rhythms.set(clerk, 'bill', old.id, {
    every: 'month',
    step: 1,
    next_on: day,
    ends_on: null,
    skip: [],
  });
  const next = await svc.amend(clerk, 'bill', old.id, old.version);
  expect((await rhythms.list(clerk, 'bill')).map((r) => r.record_id)).toEqual([next.id]);
  await svc.remove(clerk, 'bill', next.id);
  expect((await rhythms.list(clerk, 'bill')).map((r) => r.record_id)).toEqual([old.id]);
});

it('puts the old record back when the new one is deleted', async () => {
  const old = await paid('X6');
  const next = await svc.amend(clerk, 'bill', old.id, old.version);
  await svc.remove(clerk, 'bill', next.id);
  const back = (await svc.get(clerk, 'bill', old.id))!;
  expect(back['replaced_by']).toBeNull();
  // Restored: it takes the place again. Corrected again meanwhile: it says so.
  await svc.restore(clerk, 'bill', next.id);
  expect(await svc.get(clerk, 'bill', old.id)).toMatchObject({ replaced_by: next.id });
  await svc.remove(clerk, 'bill', next.id);
  const v = (await svc.get(clerk, 'bill', old.id))!.version;
  const other = await svc.amend(clerk, 'bill', old.id, v);
  expect(other.record_name).toBe(`${old.record_name}-2`);
  expect(await refused(svc.restore(clerk, 'bill', next.id))).toContain(
    `bill.amends DV026 ${old.record_name} was replaced by ${other.record_name} since`,
  );
  expect((await svc.history(clerk, 'bill', old.id)).map((h) => h.action)).toEqual([
    'amend',
    'amend',
    'amend',
    'amend',
    'amend',
    'transition',
    'insert',
  ]);
  const events = (await createTimeline(db, model).record(clerk, 'bill', old.id)).data;
  expect(events[0]).toMatchObject({ kind: 'amend', changes: { replaced_by: [null, other.id] } });
});

it('is a proposal for an agent, approved by who may correct', async () => {
  const old = await paid('X7');
  const agent: Ctx = { ...clerk, agent: true };
  expect(await refused(svc.amend(agent, 'bill', old.id, old.version))).toContain('PE003');
  const props = createProposals(db, model, {
    records: (tx) => createRecordService(tx, model),
    comments: (tx) => createComments(tx, model),
  });
  const p = await props.propose(agent, {
    object: 'bill',
    operation: 'amend',
    id: old.id,
    values: { customer: 'Right' },
    reason: 'wrong customer',
  });
  expect(await svc.get(clerk, 'bill', old.id)).toMatchObject({ replaced_by: null });
  expect(await props.list(boss(), { decidable: true })).toHaveLength(1);
  expect(await props.list({ ...clerk, roles: ['viewer'] }, { decidable: true })).toHaveLength(0);
  const { proposal, record } = await props.approve(clerk, p.id);
  expect(record).toMatchObject({ customer: 'Right', record_name: `${old.record_name}-1` });
  expect(proposal.result_id).toBe(record!.id);
  await expect(
    props.propose(agent, { object: 'bill', operation: 'amend', id: old.id, reason: 'again' }),
  ).rejects.toThrow('a corrected record replaced this one');
});
