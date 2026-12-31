// SPDX-License-Identifier: AGPL-3.0-or-later
/** A surcharge at weekends is a formula of the transition, no hook (faz-40/01a). */
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
} from '../index.js';

it('takes more for what comes back at a weekend', async () => {
  const { model, diagnostics } = loadSpec([
    { path: 'app.yaml', text: 'app: hire\nroles: [desk]\ntimezone: Europe/Istanbul\n' },
    {
      path: 'objects/hire.yaml',
      text: `object: hire
fields:
  due: { type: date, required: true }
  back: { type: date }
  fee: { type: decimal, scale: 2, readonly: true }
  status: { type: select, options: [out, back], default: out, readonly: true }
permissions: { desk: all }
workflow:
  field: status
  transitions:
    take:
      from: out
      to: back
      roles: [desk]
      set: { back: today(), fee: 'if(today() > due, 3 * (today() - due), 0) + if(weekday(today()) >= 6, 5, 0)' }
`,
    },
  ]);
  expect(diagnostics).toEqual([]);
  const db = await testDb();
  await applyMigration(db, toPhysical(model!));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const u = await pf.createUser({ email: 'ann@x.test' });
  await pf.addMember(t.id, u.id, ['desk']);
  const ctx = { tenantId: t.id, userId: u.id, roles: ['desk'] };
  const take = async (at: string) => {
    const records = createRecordService(db, model!, { clock: () => new Date(at) });
    const doc = await records.insert(ctx, 'hire', { due: '2027-01-01' });
    const done = await records.transition(ctx, 'hire', doc.id, 'take', undefined);
    return `${String(done['back'])} ${String(done['fee'])}`;
  };
  // Late on Friday in London it is Saturday here.
  expect(await take('2027-01-01T12:00:00Z')).toBe('2027-01-01 0.00');
  expect(await take('2027-01-01T22:00:00Z')).toBe('2027-01-02 8.00');
  expect(await take('2027-01-04T09:00:00Z')).toBe('2027-01-04 9.00');
  await db.close();
}, 60_000);
