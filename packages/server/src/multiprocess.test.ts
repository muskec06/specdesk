// SPDX-License-Identifier: AGPL-3.0-or-later
/** Two server processes on one database behave like one (faz-13/04a). */
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createIntegrations,
  createJobRunner,
  createPlatform,
  createRateStore,
  drainChannel,
  sql,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';
import { WriteLimiter } from './demo.js';

let db: Db;
let model: SpecModel;
let tenant = '';
let a: FastifyInstance;
let b: FastifyInstance;

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  tenant = (await pf.createTenant('Acme')).id;
  const u = await pf.createUser({ email: 'ann@x.test', password: 'pw-ann-123' });
  await pf.addMember(tenant, u.id, ['buyer']);
  // No limiter options: the servers use the shared counters in the database.
  a = await createServer({ db, model });
  b = await createServer({ db, model });
});
afterAll(async () => {
  await a.close();
  await b.close();
  await db.close();
});

const login = (app: FastifyInstance, password: string) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/_auth/login',
    payload: { email: 'ann@x.test', password },
  });

describe('several server processes on one database', () => {
  it('share the sign-in failure limit', async () => {
    for (let i = 0; i < 5; i++) expect((await login(i % 2 ? a : b, 'wrong')).statusCode).toBe(401);
    for (const app of [a, b]) {
      const res = await login(app, 'pw-ann-123');
      expect(res.statusCode).toBe(429);
      expect(res.json().errors[0].code).toBe('AU004');
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    }
    await db.query(sql`DELETE FROM sd_core.login_failures`);
    expect((await login(b, 'pw-ann-123')).statusCode).toBe(200);
  });

  it('share the rate limit of an integration key', async () => {
    const key = await createIntegrations(db).add(tenant, 'erp', { roles: ['buyer'], rate: 3 });
    const get = (app: FastifyInstance) =>
      app.inject({ url: '/api/v1/supplier', headers: { authorization: `Bearer ${key.token}` } });
    const codes = [];
    for (const app of [a, b, a, b]) codes.push((await get(app)).statusCode);
    expect(codes).toEqual([200, 200, 200, 429]);
  });

  it('run a due job once', async () => {
    let runs = 0;
    let time = new Date('2026-05-01T00:00:00Z');
    const runner = (owner: string) =>
      createJobRunner({
        db,
        model: { ...model, app: { ...model.app, jobs: [] } },
        jobs: new Map(),
        clock: () => time,
        owner,
        system: [{ name: 'sd:test', cron: '* * * * *', run: async () => void runs++ }],
      });
    const [r1, r2] = [runner('p1'), runner('p2')];
    await Promise.all([r1.tick(), r2.tick()]);
    time = new Date('2026-05-01T00:01:00Z');
    await Promise.all([r1.tick(), r2.tick()]);
    expect(runs).toBe(1);
  });

  it('deliver each outbox message once', async () => {
    for (let i = 0; i < 6; i++)
      await db.query(sql`INSERT INTO sd_core.outbox
        (id, tenant_id, channel, recipient, subject, body)
        VALUES (${`01a27e6d-ac49-7000-814c-1b4b3eea7c${String(50 + i)}`}, ${tenant}, 'email',
          'x@x.test', ${`m${i}`}, 'b')`);
    const seen: string[] = [];
    const deliver = async (r: { subject: string }) => {
      seen.push(r.subject);
      return undefined;
    };
    await Promise.all([
      drainChannel(db, 'email', deliver, { batch: 4 }),
      drainChannel(db, 'email', deliver, { batch: 4 }),
    ]);
    expect(seen.sort()).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5']);
  });

  it('migrate one at a time: the second finds nothing to do', async () => {
    const fresh = await testDb();
    const physical = toPhysical(model);
    const [p1, p2] = await Promise.all([
      applyMigration(fresh, physical, { model }),
      applyMigration(fresh, physical, { model }),
    ]);
    expect([p1.ops.length > 0, p2.ops.length]).toEqual([true, 0]);
    await fresh.close();
  });

  it('share the demo write limit through the store', async () => {
    let now = 120_000;
    const store = createRateStore(db);
    const one = new WriteLimiter(2, 60_000, () => now, store);
    const two = new WriteLimiter(2, 60_000, () => now, store);
    expect([await one.hit('1.2.3.4'), await two.hit('1.2.3.4')]).toEqual([0, 0]);
    now = 135_000;
    expect(await one.hit('1.2.3.4')).toBe(45);
    now = 180_000;
    expect(await two.hit('1.2.3.4')).toBe(0);
  });
});
