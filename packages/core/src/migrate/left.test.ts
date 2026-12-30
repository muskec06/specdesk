// SPDX-License-Identifier: AGPL-3.0-or-later
/** An option that goes while records have it (faz-37/05, D-363). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRecordService } from '../data/index.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/index.js';
import type { Db } from '../db/types.js';
import { testDb } from '../db/index.js';
import { applyMigration, planMigration } from './index.js';

const app = (states: string, field = 'status', size = 'small, large'): SpecModel => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: left\nroles: [boss]\n' },
    {
      path: 'objects/call.yaml',
      text: `object: call
fields:
  ${field}: { type: select, options: [${states}]${field === 'status' ? '' : ', renamed_from: status'} }
  parts: { type: table, fields: { size: { type: select, options: [${size}] } } }
permissions: { boss: all }
`,
    },
  ]);
  expect(r.diagnostics).toEqual([]);
  return r.model!;
};
const first = app('open, planned, fixed');
let db: Db;
beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(first), { model: first });
  const ctx = { tenantId: (await createPlatform(db).createTenant('T')).id, roles: ['boss'] };
  const svc = createRecordService(db, first);
  for (const status of ['open', 'planned', 'planned', 'planned', 'fixed'])
    await svc.insert(ctx, 'call', { status, parts: [{ size: 'large' }] });
  const gone = await svc.insert(ctx, 'call', { status: 'planned' });
  await svc.remove(ctx, 'call', gone.id, gone.version);
});
afterAll(() => db.close());

const refused = async (m: SpecModel, allowDestructive = false) =>
  (await planMigration(db, toPhysical(m), { allowDestructive })).refused.map(
    (r) => `${r.target} ${r.code} ${r.message}`,
  );

it('is refused with the number of records, and nothing changes', async () => {
  const want = [
    "call.status MG014 4 records have 'planned', which is no option any more (1 deleted)",
  ];
  expect(await refused(app('open, fixed'))).toEqual(want);
  // The rule of the database would hold it up all the same.
  expect(await refused(app('open, fixed'), true)).toEqual(want);
  const next = app('open, fixed');
  await expect(applyMigration(db, toPhysical(next), { model: next })).rejects.toThrow(/MG014/);
  expect(await refused(first)).toEqual([]);
});

it('counts in a field renamed at the same time, and in child rows', async () => {
  expect(await refused(app('open, planned', 'state'))).toEqual([
    "call.state MG014 1 record has 'fixed', which is no option any more",
  ]);
  expect((await refused(app('open, planned, fixed', 'status', 'small')))[0]).toMatch(
    /parts\.size MG014 5 records have 'large'/,
  );
});

it('lets another order and more options pass, and one nobody has go', async () => {
  const more = app('planned, open, waiting, fixed');
  expect(await refused(more)).toEqual([]);
  await applyMigration(db, toPhysical(more), { model: more });
  expect(await refused(first)).toEqual([]);
  // What is stored knows the rule, not the list twice.
  expect((await planMigration(db, toPhysical(more))).ops).toEqual([]);
});
