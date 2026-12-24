// SPDX-License-Identifier: AGPL-3.0-or-later
/** A key of the caller for a new record (D-256): the same one again makes no second record. */
import { loadSpec } from '@specdesk/spec';
import { beforeAll, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { uuidv7 } from './uuid.js';

let db: Db;
let svc: RecordService;
let ann: Ctx;
let ben: Ctx;
let other: Ctx;
beforeAll(async () => {
  const { model } = loadSpec([
    { path: 'app.yaml', text: 'app: notes\n' },
    {
      path: 'objects/note.yaml',
      text: 'object: note\nfields:\n  code: { type: text, required: true, unique: true }\npermissions: { staff: all }\n',
    },
  ]);
  db = await testDb();
  await applyMigration(db, toPhysical(model!));
  const pf = createPlatform(db);
  const roles = ['staff'];
  const person = async (tenantId: string, name: string): Promise<Ctx> => {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(tenantId, u.id, roles);
    return { tenantId, userId: u.id, roles };
  };
  const [a, b] = [await pf.createTenant('A'), await pf.createTenant('B')];
  ann = await person(a.id, 'ann');
  ben = await person(a.id, 'ben');
  other = await person(b.id, 'other');
  svc = createRecordService(db, model!);
}, 60_000);

const count = async () => (await svc.list(ann, 'note', {})).total;

it('makes one record for one key, whatever is sent again', async () => {
  const key = uuidv7();
  const first = await svc.insert(ann, 'note', { code: 'N1' }, { key });
  expect(first.id).toBe(key);
  // The answer got lost: the same again, though its code is taken by now.
  expect(await svc.insert(ann, 'note', { code: 'N1' }, { key })).toEqual(first);
  const twice = uuidv7();
  const both = await Promise.all(
    [1, 2].map(() => svc.insert(ann, 'note', { code: 'N2' }, { key: twice })),
  );
  expect(both[0]).toEqual(both[1]);
  expect(await count()).toBe(2);
});

it('refuses a key that stands for anything else', async () => {
  const key = uuidv7();
  const doc = await svc.insert(ann, 'note', { code: 'N3' }, { key });
  for (const who of [ben, other])
    await expect(svc.insert(who, 'note', { code: 'N4' }, { key })).rejects.toThrow(/DA020/);
  await svc.remove(ann, 'note', key, doc.version);
  await expect(svc.insert(ann, 'note', { code: 'N3' }, { key })).rejects.toThrow(/DA020/);
  await expect(svc.insert(ann, 'note', { code: 'N5' }, { key: 'x' })).rejects.toThrow(/DA006/);
});
