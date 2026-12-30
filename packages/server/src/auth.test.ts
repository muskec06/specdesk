// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createIntegrations,
  createPlatform,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';
import { LoginLimiter } from './auth.js';

let db: Db;
let app: FastifyInstance;
let tenantA: string;
let tenantB: string;

beforeAll(async () => {
  const r = await loadSpecDir(
    fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
  );
  db = await testDb();
  await applyMigration(db, toPhysical(r.model!));
  const pf = createPlatform(db);
  tenantA = (await pf.createTenant('Alpha')).id;
  tenantB = (await pf.createTenant('Beta')).id;
  const ann = await pf.createUser({ email: 'ann@x.test', password: 'correct horse' });
  await pf.addMember(tenantA, ann.id, ['buyer', 'approver']);
  const bea = await pf.createUser({ email: 'bea@x.test', password: 'pw-bea-123' });
  await pf.addMember(tenantA, bea.id, ['requester']);
  await pf.addMember(tenantB, bea.id, ['buyer']);
  const dan = await pf.createUser({ email: 'dan@x.test', password: 'pw-dan-123' });
  await pf.addMember(tenantA, dan.id, ['requester']);
  app = await createServer({
    db,
    model: r.model!,
    limiter: new LoginLimiter({ attempts: 3, windowMs: 60_000 }),
  });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

// Response bodies are checked by shape in each test.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Res = { status: number; body: Record<string, any>; headers: Record<string, unknown> };
async function call(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  opts: { token?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {},
): Promise<Res> {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.token) headers['authorization'] = `Bearer ${opts.token}`;
  if (opts.cookie) headers['cookie'] = opts.cookie;
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers,
    ...(opts.body === undefined ? {} : { payload: opts.body as Record<string, unknown> }),
  });
  return { status: r.statusCode, body: r.body ? r.json() : {}, headers: r.headers };
}
const err = (r: Res): string => `${r.status} ${r.body.errors[0].code} ${r.body.errors[0].message}`;
const login = (email: string, password: string, tenant?: string) =>
  call('POST', '/_auth/login', { body: { email, password, ...(tenant ? { tenant } : {}) } });

describe('auth endpoints', () => {
  it('refuses cookie-signed writes from another site (faz-14/03a)', async () => {
    const r = await login('ann@x.test', 'correct horse');
    const cookie = `sd_session=${r.body.data.token as string}`;
    const body = { supplier_name: 'Cross Site' };
    for (const headers of [
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site' },
      { origin: 'https://evil.example' },
      { origin: 'null' },
    ]) {
      const w = await call('POST', '/supplier', { cookie, body, headers });
      expect(err(w), JSON.stringify(headers)).toBe('403 AU011 this request came from another site');
    }
    // Same origin, reads, and bearer tokens pass.
    const same = await call('POST', '/supplier', {
      cookie,
      body,
      headers: { 'sec-fetch-site': 'same-origin', origin: 'https://evil.example' },
    });
    expect(same.status, JSON.stringify(same.body)).toBe(201);
    const host = await call('POST', '/supplier', {
      cookie,
      body: { supplier_name: 'Same Host' },
      headers: { origin: 'http://localhost:80', host: 'localhost:80' },
    });
    expect(host.status).toBe(201);
    const read = await call('GET', '/supplier', {
      cookie,
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(read.status).toBe(200);
    const bearer = await call('POST', '/supplier', {
      token: r.body.data.token as string,
      body: { supplier_name: 'Bearer' },
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(bearer.status).toBe(201);
  });

  it('logs in with a session cookie and token, then logs out', async () => {
    const r = await login('ANN@x.test', 'correct horse');
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({
      user: { email: 'ann@x.test' },
      tenant: { id: tenantA, name: 'Alpha' },
      roles: ['buyer', 'approver'],
    });
    const token = r.body.data.token as string;
    expect(token).toMatch(/^sds_/);
    expect(r.headers['set-cookie']).toEqual([
      `sd_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1209600`,
      expect.stringMatching(
        /^sd_browser=[\w-]{32}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=31536000$/,
      ),
    ]);

    const me = await call('GET', '/_auth/me', { cookie: `sd_session=${token}` });
    expect(me.body.data).toMatchObject({
      tenant_id: tenantA,
      roles: ['buyer', 'approver'],
      token: { kind: 'session' },
    });

    expect(me.body.data.lang).toBeNull();
    // The UI language is saved on the user (D-116).
    expect((await call('PATCH', '/_auth/me', { token, body: { lang: 'tr' } })).body.data).toEqual({
      lang: 'tr',
    });
    expect((await call('GET', '/_auth/me', { token })).body.data.lang).toBe('tr');
    expect(err(await call('PATCH', '/_auth/me', { token, body: { lang: 'xx' } }))).toBe(
      "400 AP001 'lang' must be one of en, tr or null",
    );
    await call('PATCH', '/_auth/me', { token, body: { lang: null } });
    expect((await call('GET', '/_auth/me', { token })).body.data.lang).toBeNull();

    const members = await call('GET', '/_auth/members', { token });
    expect(members.body.data.map((m: { email: string }) => m.email)).toEqual([
      'ann@x.test',
      'bea@x.test',
      'dan@x.test',
    ]);
    expect(Object.keys(members.body.data[0]).sort()).toEqual(['email', 'full_name', 'id']);

    const out = await call('POST', '/_auth/logout', { token });
    expect(out.status).toBe(204);
    expect(String(out.headers['set-cookie'])).toContain('Max-Age=0');
    expect(err(await call('GET', '/_auth/me', { token }))).toBe(
      '401 AU001 token is invalid or expired',
    );
  });

  it('refuses wrong passwords and unknown users alike', async () => {
    expect(err(await login('ann@x.test', 'wrong'))).toBe('401 AU002 email or password is wrong');
    expect(err(await login('nobody@x.test', 'x'))).toBe('401 AU002 email or password is wrong');
    expect(err(await call('POST', '/_auth/login', { body: [] }))).toBe(
      '400 AP001 body must be a JSON object',
    );
  });

  it('asks for a tenant when the user has several', async () => {
    const r = await login('bea@x.test', 'pw-bea-123');
    expect(r.status).toBe(422);
    expect(r.body.errors[0]).toMatchObject({ target: 'login.tenant', code: 'AU003' });
    expect(r.body.errors[0].message).toContain(`${tenantB} (Beta)`);
    const b = await login('bea@x.test', 'pw-bea-123', tenantB);
    expect(b.body.data).toMatchObject({ tenant: { name: 'Beta' }, roles: ['buyer'] });
  });

  it('limits failed logins per email and address', async () => {
    for (let i = 0; i < 3; i++) await login('dan@x.test', 'nope');
    const r = await login('dan@x.test', 'pw-dan-123');
    expect(err(r)).toMatch(/^429 AU004 too many failed logins; retry in \d+ s$/);
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    // Other accounts are not affected.
    expect((await login('ann@x.test', 'correct horse')).status).toBe(200);
  });

  it('creates scoped API keys, lists them without secrets and revokes them', async () => {
    const session = (await login('ann@x.test', 'correct horse')).body.data.token as string;
    const k = await call('POST', '/_auth/keys', {
      token: session,
      body: { name: 'agent', roles: ['approver'], expires_in_days: 30 },
    });
    expect(k.status).toBe(201);
    expect(k.body.data).toMatchObject({ name: 'agent', roles: ['approver'] });
    const key = k.body.data.token as string;
    expect(key).toMatch(/^sdk_/);

    // The key carries only its roles: approver cannot create items.
    expect((await call('GET', '/_auth/me', { token: key })).body.data.roles).toEqual(['approver']);
    expect(
      err(await call('POST', '/item', { token: key, body: { item_code: 'K', item_name: 'K' } })),
    ).toBe('403 PE001 role(s) approver cannot create item');
    // Nobody gives a key more roles than they have, and a key makes no key (D-230).
    const more = { roles: ['boss'] };
    expect(err(await call('POST', '/_auth/keys', { token: session, body: more }))).toBe(
      '403 AU005 this token lacks role(s) boss',
    );
    expect(err(await call('POST', '/_auth/keys', { token: key, body: {} }))).toBe(
      '403 AU014 an API key may not change API keys',
    );

    const list = await call('GET', '/_auth/keys', { token: session });
    expect(list.body.data).toEqual([
      expect.objectContaining({ id: k.body.data.id, name: 'agent', roles: ['approver'] }),
    ]);
    expect(JSON.stringify(list.body)).not.toContain(key);

    const bea = (await login('bea@x.test', 'pw-bea-123', tenantA)).body.data.token as string;
    expect(err(await call('DELETE', `/_auth/keys/${k.body.data.id}`, { token: bea }))).toBe(
      '404 AP003 key not found',
    );
    expect((await call('DELETE', `/_auth/keys/${k.body.data.id}`, { token: session })).status).toBe(
      204,
    );
    expect((await call('GET', '/_auth/me', { token: key })).status).toBe(401);
  });

  it('rejects expired tokens', async () => {
    const pf = createPlatform(db);
    const ann = await pf.findUserByEmail('ann@x.test');
    const t = await pf.issueToken(tenantA, ann!.id, { kind: 'api_key', ttlSeconds: -1 });
    expect(err(await call('GET', '/_auth/me', { token: t.token }))).toBe(
      '401 AU001 token is invalid or expired',
    );
  });
});

describe('LoginLimiter', () => {
  it('forgets failures after the window and on success', async () => {
    let now = 0;
    const l = new LoginLimiter({ attempts: 2, windowMs: 1000 }, () => now);
    await l.fail('k');
    await l.fail('k');
    expect(await l.blockedFor('k')).toBe(1);
    now = 1001;
    expect(await l.blockedFor('k')).toBe(0);
    await l.fail('k');
    await l.fail('k');
    await l.clear('k');
    expect(await l.blockedFor('k')).toBe(0);
  });
});

describe('integration keys (faz-11/03a)', () => {
  it('reads orders, is refused elsewhere, counts use and stops once revoked', async () => {
    const ints = createIntegrations(db);
    const first = await ints.add(tenantA, 'erp-sync', {
      roles: ['buyer'],
      objects: { read: ['purchase_order'], write: ['supplier'] },
    });
    expect((await call('GET', '/purchase_order', { token: first.token })).status).toBe(200);
    expect(err(await call('GET', '/item', { token: first.token }))).toBe(
      '403 PE002 this key may not read item',
    );
    expect(
      err(await call('POST', '/purchase_order', { token: first.token, body: { supplier: 'x' } })),
    ).toBe('403 PE002 this key may not create purchase_order');
    const sup = await call('POST', '/supplier', {
      token: first.token,
      body: { supplier_name: 'From ERP' },
    });
    expect(sup.status).toBe(201);
    const hist = await call('GET', `/supplier/${sup.body.data.id}/history`, {
      token: first.token,
    });
    const members = await createPlatform(db).membersOf(tenantA);
    const who = members.find((m) => m.id === hist.body.data[0].user_id);
    expect(who?.full_name).toBe('erp-sync');

    const [info] = await ints.list(tenantA);
    expect(info).toMatchObject({
      name: 'erp-sync',
      roles: ['buyer'],
      objects: { read: ['purchase_order'], write: ['supplier'] },
      key_id: first.id,
      use_count: 5,
    });

    const second = await ints.rotate(tenantA, 'erp-sync');
    expect((await call('GET', '/purchase_order', { token: first.token })).status).toBe(401);
    expect((await call('GET', '/purchase_order', { token: second.token })).status).toBe(200);
    expect(await ints.revoke(tenantA, 'erp-sync')).toBe(1);
    expect(err(await call('GET', '/purchase_order', { token: second.token }))).toBe(
      '401 AU001 token is invalid or expired',
    );
    await expect(ints.add(tenantA, 'erp-sync', { roles: ['buyer'] })).rejects.toThrow(
      "integration 'erp-sync' exists",
    );
    await expect(ints.revoke(tenantA, 'nope')).rejects.toThrow("no integration 'nope'");
  });
});

describe('integration limits and admin routes (faz-11/03b)', () => {
  it('answers 429 with retry-after over the key limit', async () => {
    // The window is the clock minute: do not start right before it ends.
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 4_000) await new Promise((r) => setTimeout(r, left + 50));
    const ints = createIntegrations(db);
    const k = await ints.add(tenantA, 'shop', { roles: ['buyer'], rate: 2 });
    expect((await call('GET', '/purchase_order', { token: k.token })).status).toBe(200);
    expect((await call('GET', '/purchase_order', { token: k.token })).status).toBe(200);
    const over = await call('GET', '/purchase_order', { token: k.token });
    expect(err(over)).toBe('429 AU007 over 2 requests a minute');
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    const [info] = (await ints.list(tenantA)).filter((i) => i.name === 'shop');
    expect(info?.rate_limit).toBe(2);
    const next = await ints.rotate(tenantA, 'shop');
    const [after] = (await ints.list(tenantA)).filter((i) => i.name === 'shop');
    expect(after).toMatchObject({ key_id: next.id, rate_limit: 2 });
    await expect(ints.add(tenantA, 'bad', { roles: ['buyer'], rate: 0 })).rejects.toThrow(
      'rate must be a whole number > 0',
    );
  }, 15_000);

  it('lists, rotates and revokes integrations for admins only', async () => {
    const pf = createPlatform(db);
    const root = await pf.createUser({ email: 'root@x.test', password: 'pw-root-123' });
    await pf.addMember(tenantA, root.id, ['admin']);
    const admin = (await login('root@x.test', 'pw-root-123')).body.data.token as string;
    const ann = (await login('ann@x.test', 'correct horse')).body.data.token as string;
    await createIntegrations(db).add(tenantA, 'crm', { roles: ['buyer'] });

    expect((await call('GET', '/_auth/me', { token: admin })).body.data.admin).toBe(true);
    expect((await call('GET', '/_auth/me', { token: ann })).body.data.admin).toBeUndefined();
    expect(err(await call('GET', '/_admin/integrations', { token: ann }))).toBe(
      '403 AU006 needs the admin role',
    );
    const list = await call('GET', '/_admin/integrations', { token: admin });
    const crm = list.body.data.find((i: { name: string }) => i.name === 'crm');
    expect(crm).toMatchObject({ roles: ['buyer'], use_count: 0 });
    expect(JSON.stringify(list.body)).not.toContain('sdk_');

    const rot = await call('POST', '/_admin/integrations/crm/rotate', { token: admin });
    expect(rot.body.data.token).toMatch(/^sdk_/);
    expect((await call('GET', '/supplier', { token: rot.body.data.token })).status).toBe(200);
    const del = await call('DELETE', '/_admin/integrations/crm', { token: admin });
    expect(del.body.data).toEqual({ revoked: 1 });
    expect((await call('GET', '/supplier', { token: rot.body.data.token })).status).toBe(401);
    expect(err(await call('DELETE', '/_admin/integrations/nope', { token: admin }))).toBe(
      "404 PL012 no integration 'nope'",
    );
  });
});
