// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAssignments } from '../data/assignments.js';
import { createComments } from '../data/comments.js';
import { createRecordService, type Ctx } from '../data/records.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/index.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/index.js';
import { createLiveHub, maySee, type LiveEvent } from './live.js';

let db: Db;
let model: SpecModel;
const ctx: Record<'bob' | 'ria' | 'rex', Ctx> = {
  bob: { tenantId: '', roles: ['buyer'] },
  ria: { tenantId: '', roles: ['requester'] },
  rex: { tenantId: '', roles: ['requester'] },
};

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  for (const [who, c] of Object.entries(ctx)) {
    const u = await pf.createUser({ email: `${who}@x.test` });
    await pf.addMember(t.id, u.id, c.roles!);
    c.tenantId = t.id;
    c.userId = u.id;
  }
});
afterAll(() => db.close());

describe('live updates (faz-15/04a)', () => {
  it('announces committed record, comment and assignment changes, ids only', async () => {
    const hub = createLiveHub(db);
    expect(hub.available).toBe(true);
    const seen: LiveEvent[] = [];
    const off = await hub.subscribe((e) => seen.push(e));
    const svc = createRecordService(db, model);
    const s = await svc.insert(ctx.bob, 'supplier', { supplier_name: 'Acme' });
    await svc.update(ctx.bob, 'supplier', s.id as string, { tax_id: 'T1', version: 1 });
    await createComments(db, model).add(ctx.bob, 'supplier', s.id as string, 'Hi');
    await createAssignments(db, model).assign(ctx.bob, 'supplier', s.id as string, {
      user: 'ria@x.test',
    });
    // A rolled back write announces nothing.
    await expect(
      db.transaction(async (tx) => {
        await createRecordService(tx, model).insert(ctx.bob, 'supplier', { supplier_name: 'X' });
        throw new Error('undo');
      }),
    ).rejects.toThrow('undo');
    await vi.waitFor(() => expect(seen).toHaveLength(4));
    expect(seen.map((e) => `${e.kind} ${e.action}`)).toEqual([
      'record insert',
      'record update',
      'comment add',
      'assignment add',
    ]);
    expect(seen[0]).toEqual({
      tenant: ctx.bob.tenantId,
      app: 'purchasing',
      object: 'supplier',
      id: s.id,
      kind: 'record',
      action: 'insert',
      by: ctx.bob.userId,
      owner: ctx.bob.userId,
    });
    off();
    await svc.update(ctx.bob, 'supplier', s.id as string, { tax_id: 'T2', version: 2 });
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(4);
    await hub.close();
  });

  it('lets a user see only events of records they may read', () => {
    const e = (over: Partial<LiveEvent>): LiveEvent => ({
      tenant: ctx.ria.tenantId,
      app: 'purchasing',
      object: 'purchase_request',
      id: 'x',
      kind: 'record',
      action: 'update',
      by: null,
      owner: ctx.ria.userId!,
      ...over,
    });
    expect(maySee(model, ctx.ria, e({}))).toBe(true);
    // Requesters read only their own requests.
    expect(maySee(model, ctx.rex, e({}))).toBe(false);
    expect(maySee(model, ctx.bob, e({}))).toBe(true);
    expect(maySee(model, ctx.ria, e({ tenant: 'other' }))).toBe(false);
    expect(maySee(model, ctx.ria, e({ app: 'other' }))).toBe(false);
    expect(maySee(model, ctx.ria, e({ object: 'nope' }))).toBe(false);
    expect(maySee(model, { ...ctx.bob, limits: { read: ['item'] } }, e({}))).toBe(false);
  });
});

const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];

describe.skipIf(!PG_URL)('live updates on PostgreSQL (nightly)', () => {
  it('delivers NOTIFY on commit through a dedicated connection', async () => {
    const { createPgDb } = await import('../db/pg.js');
    const { sql } = await import('../db/sql.js');
    const pg = createPgDb(PG_URL!);
    const got: string[] = [];
    const stop = await pg.listen!('specdesk_live_test', (p) => got.push(p));
    await pg.transaction(async (tx) => {
      await tx.query(sql`SELECT pg_notify('specdesk_live_test', 'one')`);
      await new Promise((r) => setTimeout(r, 50));
      expect(got).toEqual([]);
    });
    await expect(
      pg.transaction(async (tx) => {
        await tx.query(sql`SELECT pg_notify('specdesk_live_test', 'lost')`);
        throw new Error('undo');
      }),
    ).rejects.toThrow('undo');
    await pg.query(sql`SELECT pg_notify('specdesk_live_test', 'two')`);
    await vi.waitFor(() => expect(got).toEqual(['one', 'two']));
    await stop();
    await pg.query(sql`SELECT pg_notify('specdesk_live_test', 'three')`);
    await new Promise((r) => setTimeout(r, 100));
    expect(got).toEqual(['one', 'two']);
    expect(pg.stats!().total).toBeGreaterThanOrEqual(1);
    await pg.close();
  });
});
