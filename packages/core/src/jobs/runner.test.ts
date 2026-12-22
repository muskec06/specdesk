// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { createRecordService } from '../data/records.js';
import { applyMigration } from '../migrate/store.js';
import { createInbox } from '../notify/inbox.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { loadJobs } from './load.js';
import { createJobRunner, type JobFn } from './runner.js';

const APP = fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url));

let db: Db;
let model: SpecModel;
let time = new Date('2026-03-01T05:00:00Z');
const clock = () => time;
const tenants: string[] = [];
let buyer = '';

beforeAll(async () => {
  model = (await loadSpecDir(APP)).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  for (const name of ['A', 'B']) tenants.push((await pf.createTenant(name)).id);
  const u = await pf.createUser({ email: 'bob@x.io' });
  await pf.addMember(tenants[0]!, u.id, ['buyer']);
  buyer = u.id;
});
afterAll(() => db.close());

const runs = () =>
  db.query<{ name: string; status: string; attempts: number; error: string | null }>(
    sql`SELECT name, status, attempts, error FROM sd_core.job_runs ORDER BY started_at, id`,
  );

describe('job runner', () => {
  it('runs a job when due, once per tenant, and moves the next run (UTC)', async () => {
    const seen: string[] = [];
    const fn: JobFn = (ctx) => {
      seen.push(`${ctx.tenantId === tenants[0] ? 'A' : 'B'} ${ctx.now.toISOString()}`);
    };
    const runner = createJobRunner({ db, model, jobs: new Map([['overdue_orders', fn]]), clock });
    expect(await runner.tick()).toEqual([]); // first tick schedules 06:00
    time = new Date('2026-03-01T05:59:00Z');
    expect(await runner.tick()).toEqual([]);
    time = new Date('2026-03-01T06:00:30Z');
    const done = await runner.tick();
    expect(done.map((r) => r.status)).toEqual(['ok', 'ok']);
    expect(seen).toEqual(['A 2026-03-01T06:00:30.000Z', 'B 2026-03-01T06:00:30.000Z']);
    expect(await runner.tick()).toEqual([]); // not again before tomorrow
    const [row] = await db.query<{ next: string }>(
      sql`SELECT next_run_at::text AS next FROM sd_core.jobs WHERE name = 'overdue_orders'`,
    );
    expect(new Date(row!.next).toISOString()).toBe('2026-03-02T06:00:00.000Z');
  });

  it('waits for calls the job does not await (D-201)', async () => {
    const forgets: JobFn = (ctx) => {
      void ctx.records.insert('supplier', { supplier_name: 'Forgotten' });
    };
    const wrong: JobFn = (ctx) => void ctx.records.insert('supplier', {});
    const run = (fn: JobFn) =>
      createJobRunner({ db, model, jobs: new Map([['overdue_orders', fn]]), clock }).run(
        'overdue_orders',
      );
    expect((await run(forgets)).map((r) => r.status)).toEqual(['ok', 'ok']);
    const [n] = await db.query<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM app_purchasing.supplier WHERE supplier_name = 'Forgotten'`,
    );
    expect(n!.n).toBe(2);
    expect((await run(wrong))[0]).toMatchObject({
      status: 'failed',
      error: expect.stringMatching(/supplier\.supplier_name DV001/),
    });
  });

  it('lets only the lease holder run a due job', async () => {
    let calls = 0;
    const slow: JobFn = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 20));
    };
    const jobs = new Map([['overdue_orders', slow]]);
    const a = createJobRunner({ db, model, jobs, clock, owner: 'a' });
    const b = createJobRunner({ db, model, jobs, clock, owner: 'b' });
    time = new Date('2026-03-02T06:00:10Z');
    const [ra, rb] = await Promise.all([a.tick(), b.tick()]);
    expect(ra.length + rb.length).toBe(2); // one runner, two tenants
    expect(calls).toBe(2);
  });

  it('retries once, logs the failure with its first line and keeps the schedule', async () => {
    await db.query(sql`DELETE FROM sd_core.job_runs`);
    let n = 0;
    const flaky: JobFn = (ctx) => {
      n++;
      if (ctx.tenantId === tenants[1]) throw new Error('disk full\nstack...');
      if (n === 1) throw new Error('first try fails');
    };
    const runner = createJobRunner({
      db,
      model,
      jobs: new Map([['overdue_orders', flaky]]),
      clock,
    });
    time = new Date('2026-03-03T06:00:00Z');
    const done = await runner.tick();
    expect(done.map((r) => [r.status, r.attempts, r.error ?? ''])).toEqual([
      ['ok', 2, ''],
      ['failed', 2, 'disk full'],
    ]);
    expect((await runs()).map((r) => [r.status, r.attempts, r.error])).toEqual([
      ['ok', 2, null],
      ['failed', 2, 'disk full'],
    ]);
    time = new Date('2026-03-03T07:00:00Z');
    expect(await runner.tick()).toEqual([]);
  });

  it('runs the purchasing job by hand: buyers hear about overdue sent orders', async () => {
    const records = createRecordService(db, model);
    const ctx = { tenantId: tenants[0]!, userId: buyer };
    const sup = await records.insert(ctx, 'supplier', { supplier_name: 'Acme' });
    const item = await records.insert(ctx, 'item', { item_code: 'B', item_name: 'Bolt' });
    const po = await records.insert(ctx, 'purchase_order', {
      supplier: sup.id,
      delivery_date: '2026-03-01',
      lines: [{ item: item.id, qty: 1, price: '2' }],
    });
    for (const [name, v] of [
      ['submit', 1],
      ['approve', 2],
      ['send', 3],
    ] as const)
      await records.transition({ tenantId: tenants[0]! }, 'purchase_order', po.id, name, v);
    const runner = createJobRunner({ db, model, jobs: await loadJobs(APP, model), clock });
    time = new Date('2026-03-05T09:00:00Z');
    const done = await runner.run('overdue_orders');
    expect(done.map((r) => r.status)).toEqual(['ok', 'ok']);
    const inbox = await createInbox(db).list(ctx);
    expect(inbox.map((x) => x.title).filter((t) => t.includes('delivery'))).toEqual([
      `${po.record_name} is past its delivery date (2026-03-01)`,
    ]);
    await expect(runner.run('nope')).rejects.toThrow("no job 'nope'; jobs: overdue_orders");
  });
});
