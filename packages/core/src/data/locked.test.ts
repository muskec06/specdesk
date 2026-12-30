// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records locked by their state (`workflow.locked`, D-253). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeAll, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';

const text = `object: bill
fields:
  name: { type: text, required: true }
  paid_on: date
  state: { type: select, options: [draft, sent, paid], default: draft, readonly: true }
permissions: { clerk: all }
workflow:
  field: state
  locked: [sent, paid]
  transitions:
    send: { from: draft, to: sent }
    pay: { from: sent, to: paid, require: [paid_on] }
    reopen: { from: sent, to: draft }
  amend: {}
`;
const load = (t: string) =>
  loadSpec([
    { path: 'app.yaml', text: 'app: bills\n' },
    { path: 'objects/bill.yaml', text: t },
  ]);

let db: Db;
let model: SpecModel;
let svc: RecordService;
let clerk: Ctx;

beforeAll(async () => {
  model = load(text).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const u = await pf.createUser({ email: 'clerk@x.test' });
  await pf.addMember(t.id, u.id, ['clerk']);
  clerk = { tenantId: t.id, userId: u.id, roles: ['clerk'] };
  svc = createRecordService(db, model);
}, 60_000);

const LOCKED = expect.objectContaining({ code: 'DA019' }) as Error;

it('refuses changes and deletion while the state is locked', async () => {
  const a = await svc.insert(clerk, 'bill', { name: 'A' });
  const b = await svc.update(clerk, 'bill', a.id, { name: 'B', version: a.version });
  const sent = await svc.transition(clerk, 'bill', a.id, 'send', b.version);
  await expect(
    svc.update(clerk, 'bill', a.id, { name: 'C', version: sent.version }),
  ).rejects.toEqual(LOCKED);
  await expect(
    svc.update(clerk, 'bill', a.id, { name: 'C', version: 0 }, { latest: true }),
  ).rejects.toEqual(LOCKED);
  await expect(svc.remove(clerk, 'bill', a.id)).rejects.toEqual(LOCKED);
  expect(await svc.get(clerk, 'bill', a.id)).toMatchObject({ name: 'B', version: sent.version });
  // Code of the app still writes.
  const { userId, tenantId } = clerk;
  const auto = await svc.update({ tenantId, userId: userId! }, 'bill', a.id, {
    name: 'Auto',
    version: sent.version,
  });
  // Back in an open state it is changed again.
  const open = await svc.transition(clerk, 'bill', a.id, 'reopen', auto.version);
  await svc.update(clerk, 'bill', a.id, { name: 'D', version: open.version });
});

it('moves on with the values a transition needs, not with others, and is corrected', async () => {
  const a = await svc.insert(clerk, 'bill', { name: 'A' });
  await svc.transition(clerk, 'bill', a.id, 'send', a.version);
  const pay = (values: Record<string, unknown>) =>
    svc.transition(clerk, 'bill', a.id, 'pay', undefined, { values });
  await expect(pay({ paid_on: '2027-01-05', name: 'C' })).rejects.toEqual(LOCKED);
  const paid = await pay({ paid_on: '2027-01-05' });
  expect(paid).toMatchObject({ name: 'A', state: 'paid', paid_on: '2027-01-05' });
  const right = await svc.amend(clerk, 'bill', a.id, paid.version, { values: { name: 'E' } });
  expect(right).toMatchObject({ name: 'E', state: 'draft', amends: a.id });
});

it('names a state that is not there (WF001)', () => {
  const r = load(text.replace('[sent, paid]', '[sent, payd]'));
  expect(r.diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`)).toEqual([
    "9 WF001 'payd' in locked is not an option of state",
  ]);
});
