// SPDX-License-Identifier: AGPL-3.0-or-later
/** An option that goes while records have it (faz-37/05, D-363). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRecordService } from '../data/index.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/index.js';
import type { Db } from '../db/types.js';
import { sql, testDb } from '../db/index.js';
import { applyMigration, countEmpty, moveValues, planMigration } from './index.js';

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

it('tells a studio the values of its own tenant only', async () => {
  const other = { tenantId: (await createPlatform(db).createTenant('O')).id, roles: ['boss'] };
  const svc = createRecordService(db, first);
  const its = await svc.insert(other, 'call', { status: 'fixed' });
  const next = app('open, planned');
  const own = await planMigration(db, toPhysical(next), { tenantId: other.tenantId });
  expect(own.refused.map((r) => r.message)).toEqual([
    "1 record has 'fixed', which is no option any more",
    '1 record of other organisations has a value that is no option any more',
  ]);
  const second = { model: next, tenantId: other.tenantId };
  await svc.remove(other, 'call', its.id, its.version);
  await db.query(sql`DELETE FROM app_left.call WHERE id = ${its.id}`);
  await expect(applyMigration(db, toPhysical(next), second)).rejects.toThrow(
    /MG014 1 record of other organisations/,
  );
  await expect(applyMigration(db, toPhysical(next), second)).rejects.not.toThrow(/fixed/);
});

it('names five values at most and lets none of them steer a terminal', async () => {
  const text = (type: string) => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: left2\nroles: [boss]\n' },
      {
        path: 'objects/note.yaml',
        text: `object: note\nfields: { kind: ${type} }\npermissions: { boss: all }\n`,
      },
    ]);
    return r.model!;
  };
  const before = text('text');
  await applyMigration(db, toPhysical(before), { model: before });
  const ctx = { tenantId: (await createPlatform(db).createTenant('N')).id, roles: ['boss'] };
  const svc = createRecordService(db, before);
  for (const kind of ['a', 'b', 'c', 'd', 'e', 'f', 'g'])
    await svc.insert(ctx, 'note', { kind: `${kind}\u001b[31m` });
  const said = (
    await planMigration(db, toPhysical(text('{ type: select, options: [x] }')))
  ).refused.map((r) => r.message);
  expect(said).toHaveLength(6);
  expect(said[0]).toBe("1 record has 'a [31m', which is no option any more");
  expect(said[5]).toBe('and 2 other values');
});

it('lets another order and more options pass, and one nobody has go', async () => {
  const more = app('planned, open, waiting, fixed');
  expect(await refused(more)).toEqual([]);
  await applyMigration(db, toPhysical(more), { model: more });
  expect(await refused(first)).toEqual([]);
  // What is stored knows the rule, not the list twice.
  expect((await planMigration(db, toPhysical(more))).ops).toEqual([]);
});

it('moves them while the field is renamed too, and back again (faz-38/06)', async () => {
  const next = app('open, done, fixed', 'state');
  const to = toPhysical(next);
  const counts = async () =>
    (await refused(next)).map((x) => /MG014 (\d+) .*'(\w+)'/.exec(x)?.slice(1).join(' '));
  const was = await counts();
  expect(was.some((x) => x?.endsWith('planned'))).toBe(true);
  const moved = await moveValues(db, next, to, 'call.state', [{ from: 'planned', to: 'done' }]);
  expect(moved[0]!.count).toBeGreaterThan(0);
  expect((await counts()).some((x) => x?.endsWith('planned'))).toBe(false);
  // The spec of before, taken up again, finds what it does not know.
  expect((await refused(first))[0]).toMatch(/'done', which is no option/);
  await moveValues(db, first, toPhysical(first), 'call.status', [{ from: 'done', to: 'planned' }]);
  expect(await refused(first)).toEqual([]);
  await applyMigration(db, toPhysical(first), { model: first });
  expect(await countEmpty(db, first, toPhysical(first))).toEqual([]);
  expect((await planMigration(db, toPhysical(first))).ops).toEqual([]);
});
