// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createPlatform,
  memoryStore,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createServer } from './app.js';
import { WriteLimiter } from './demo.js';

let db: Db;
let model: SpecModel;
let tenantId: string;
let buyer: string;

beforeAll(async () => {
  const r = await loadSpecDir(
    fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
  );
  model = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  tenantId = (await pf.createTenant('Demo')).id;
  buyer = (await pf.createUser({ email: 'buyer@demo.example' })).id;
  await pf.addMember(tenantId, buyer, ['buyer']);
});
afterAll(() => db.close());

describe('demo guardrails (D-123)', () => {
  it('limits writes per address and minute', async () => {
    let now = 0;
    const l = new WriteLimiter(2, 60_000, () => now);
    expect([await l.hit('a'), await l.hit('a'), await l.hit('b')]).toEqual([0, 0, 0]);
    now = 15_000;
    expect(await l.hit('a')).toBe(45);
    now = 60_000;
    expect(await l.hit('a')).toBe(0);
  });

  it('answers 429 over the write limit and caps uploads', async () => {
    // The limit counts by the minute of the clock, which must not turn between two writes.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    onTestFinished(() => void vi.useRealTimers());
    const app = await createServer({
      db,
      model,
      files: memoryStore(),
      demo: { tenantId, users: { buyer }, writesPerMinute: 3, maxUpload: 10 },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/_demo/login',
      payload: { role: 'buyer' },
    });
    const auth = { authorization: `Bearer ${login.json().data.token}` };
    const item = await app.inject({
      method: 'POST',
      url: '/api/v1/item',
      headers: auth,
      payload: { item_code: 'D1', item_name: 'Demo item', unit: 'pcs' },
    });
    expect(item.statusCode).toBe(201);
    const big = await app.inject({
      method: 'POST',
      url: `/api/v1/item/${item.json().data.id}/files/image?name=a.png`,
      headers: { ...auth, 'content-type': 'image/png' },
      payload: Buffer.alloc(11),
    });
    expect(big.statusCode).toBe(413);
    expect(big.json().errors[0]).toMatchObject({ code: 'AP006' });
    const over = await app.inject({
      method: 'POST',
      url: '/api/v1/item',
      headers: auth,
      payload: { item_code: 'D2', item_name: 'Demo item 2', unit: 'pcs' },
    });
    expect(over.statusCode).toBe(429);
    expect(over.headers['retry-after']).toMatch(/^\d+$/);
    expect(over.json().errors[0].message).toMatch(/^too many writes from this address; retry in/);
    await app.close();
  });

  it('has no demo routes outside demo mode', async () => {
    const app = await createServer({ db, model });
    // Like any unknown route: refused, never answered.
    expect((await app.inject({ url: '/api/v1/_demo' })).statusCode).toBe(401);
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/_demo/login',
      payload: { role: 'buyer' },
    });
    expect(login.statusCode).toBe(404);
    await app.close();
  });
});
