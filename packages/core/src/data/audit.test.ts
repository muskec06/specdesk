// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { uuidv7 } from './uuid.js';

const NOTE = `object: note
fields:
  title: { type: text, required: true }
  qty: int
  lines:
    type: table
    fields: { text: text }
permissions:
  owner: { ops: all, only: own }
  viewer: [read]
`;

let db: Db;
let m: SpecModel;
let svc: RecordService;
const tenantId = uuidv7();
const alice: Ctx = { tenantId, userId: uuidv7(), roles: ['owner'] };
const bob: Ctx = { tenantId, userId: uuidv7(), roles: ['owner'] };

beforeAll(async () => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: aud\n' },
    { path: 'objects/note.yaml', text: NOTE },
  ]);
  m = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(m));
  svc = createRecordService(db, m);
});
afterAll(() => db.close());

const count = async (id: string): Promise<number> =>
  Number(
    (
      await db.query(sql`SELECT count(*)::int8 AS n FROM sd_core.audit WHERE record_id = ${id}`)
    )[0]!['n'],
  );

describe('audit log', () => {
  it('records insert, update and delete with field changes', async () => {
    const n = await svc.insert(alice, 'note', { title: 'a', lines: [{ text: 'x' }] });
    const u1 = await svc.update(alice, 'note', n.id, { version: 1, title: 'b', qty: 3 });
    const u2 = await svc.update(alice, 'note', n.id, {
      version: u1.version,
      lines: [{ text: 'x' }, { text: 'y' }],
    });
    // Same content, new row ids: not a change.
    await svc.update(alice, 'note', n.id, {
      version: u2.version,
      lines: [{ text: 'x' }, { text: 'y' }],
    });
    await svc.remove(alice, 'note', n.id);

    const h = await svc.history(alice, 'note', n.id);
    expect(h.map((e) => [e.action, e.changes])).toEqual([
      ['delete', {}],
      ['update', {}],
      ['update', { lines: [1, 2, [{ n: 2, is: { text: 'y' } }]] }],
      ['update', { title: ['a', 'b'], qty: [null, 3] }],
      ['insert', { title: [null, 'a'], lines: [0, 1] }],
    ]);
    expect(h.every((e) => e.user_id === alice.userId)).toBe(true);
    expect(h[0]!.at > h[4]!.at).toBe(true);
    expect(await svc.history(alice, 'note', n.id, { limit: 2 })).toHaveLength(2);
  });

  it('writes nothing when the change rolls back', async () => {
    const n = await svc.insert(alice, 'note', { title: 'keep' });
    await expect(svc.update(alice, 'note', n.id, { version: 7, title: 'stale' })).rejects.toThrow(
      'DA004',
    );
    let inner = '';
    await expect(
      db.transaction(async (tx) => {
        const s = createRecordService(tx, m);
        inner = (await s.insert(alice, 'note', { title: 'gone' })).id;
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    expect(await count(n.id)).toBe(1);
    expect(inner).not.toBe('');
    expect(await count(inner)).toBe(0);
  });

  it('shows history only to users who may read the record', async () => {
    const n = await svc.insert(alice, 'note', { title: 'private' });
    await expect(svc.history(bob, 'note', n.id)).rejects.toThrow(
      `note DA003 record ${n.id} not found`,
    );
    const viewer: Ctx = { tenantId, userId: uuidv7(), roles: ['viewer'] };
    expect(await svc.history(viewer, 'note', n.id)).toHaveLength(1);
    await expect(svc.history({ tenantId, roles: [] }, 'note', n.id)).rejects.toThrow('PE001');
    await expect(svc.history({ tenantId: uuidv7() }, 'note', n.id)).rejects.toThrow('DA003');
  });
});
