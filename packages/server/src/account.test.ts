// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import {
  SIGN_INS_KEPT,
  applyMigration,
  createPlatform,
  createSessions,
  deviceOf,
  sql,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

const PASSWORD = 'a long password';
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
const PHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
let db: Db;
let app: FastifyInstance;
let tenant: string;
let other: string;
const ids: Record<string, string> = {};

interface Call {
  token?: string | undefined;
  body?: unknown;
  agent?: string;
  cookie?: string | undefined;
}
async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, c: Call = {}) {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      ...(c.token ? { authorization: `Bearer ${c.token}` } : {}),
      ...(c.agent ? { 'user-agent': c.agent } : {}),
      ...(c.cookie ? { cookie: c.cookie } : {}),
    },
    ...(c.body === undefined ? {} : { payload: c.body as Record<string, unknown> }),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const body: any = r.body ? r.json() : {};
  const set = [r.headers['set-cookie'] ?? []].flat() as string[];
  return {
    status: r.statusCode,
    data: body.data,
    error: `${r.statusCode} ${body.errors?.[0]?.code}`,
    browser: set.find((x) => x.startsWith('sd_browser='))?.split(';')[0],
    set,
  };
}
const signIn = async (name: string, c: Call = {}, password = PASSWORD) => {
  const r = await call('POST', '/_auth/login', {
    agent: FIREFOX,
    ...c,
    body: { email: `${name}@example.com`, password, tenant },
  });
  expect(r.status, r.error).toBe(200);
  return { token: r.data.token as string, browser: r.browser };
};
const mails = async () =>
  (
    await db.query<{ recipient: string; subject: string; body: string; link: string }>(
      sql`SELECT recipient, subject, body, link FROM sd_core.outbox ORDER BY id`,
    )
  ).map((m) => m);

beforeAll(async () => {
  const dir = fileURLToPath(new URL('../../../examples/purchasing', import.meta.url));
  const spec = (await loadSpecDir(dir)).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(spec));
  const pf = createPlatform(db);
  tenant = (await pf.createTenant('Acme')).id;
  other = (await pf.createTenant('Other')).id;
  for (const [name, role] of [
    ['olga', 'admin'],
    ['ann', 'buyer'],
    ['bea', 'buyer'],
    ['cem', 'buyer'],
    ['dora', 'buyer'],
  ] as const) {
    const u = await pf.createUser({ email: `${name}@example.com`, password: PASSWORD });
    ids[name] = u.id;
    await pf.addMember(tenant, u.id, [role]);
  }
  await pf.addMember(other, ids['bea']!, ['buyer']);
  app = await createServer({ db, model: spec, emailLinks: true });
}, 60_000);
afterAll(async () => {
  await app?.close();
  await db?.close();
});

describe('own account (faz-26/02)', () => {
  it('lists the open sessions and ends them at once', async () => {
    const desk = await signIn('ann');
    const phone = await signIn('ann', { agent: PHONE });
    const third = await signIn('ann', { agent: 'curl/8.5.0' });
    const got = await call('GET', '/_auth/account', { token: desk.token });
    expect(got.data.password).toBe(true);
    expect(
      got.data.sessions.map((s: { device: string; current?: boolean }) => [s.device, s.current]),
    ).toEqual([
      ['Firefox · Linux', true],
      ['curl', undefined],
      ['Safari · iPhone', undefined],
    ]);
    const id = got.data.sessions[2].id as string;
    // Somebody else's session is not found, and stays.
    const olga = await signIn('olga');
    expect((await call('DELETE', `/_auth/sessions/${id}`, { token: olga.token })).error).toBe(
      '404 AP003',
    );
    expect((await call('GET', '/_auth/me', { token: phone.token })).status).toBe(200);
    expect((await call('DELETE', `/_auth/sessions/${id}`, { token: desk.token })).status).toBe(204);
    expect((await call('GET', '/_auth/me', { token: phone.token })).status).toBe(401);
    expect((await call('DELETE', `/_auth/sessions/${id}`, { token: desk.token })).status).toBe(404);
    expect((await call('DELETE', '/_auth/sessions/x', { token: desk.token })).status).toBe(404);
    expect((await call('DELETE', '/_auth/sessions', { token: desk.token })).data).toEqual({
      ended: 1,
    });
    expect((await call('GET', '/_auth/me', { token: third.token })).status).toBe(401);
    expect((await call('GET', '/_auth/me', { token: desk.token })).status).toBe(200);
  });

  it('changes the password with the old one and ends the other sessions', async () => {
    const a = await signIn('cem');
    const b = await signIn('cem');
    const put = (password: string, new_password: string) =>
      call('PUT', '/_auth/me/password', { token: a.token, body: { password, new_password } });
    expect((await put('wrong', 'another long one')).error).toBe('400 AP001');
    expect((await put(PASSWORD, 'short')).error).toMatch(/PL034$/);
    expect((await put(PASSWORD, 'cem@example.com')).error).toMatch(/PL034$/);
    expect((await call('GET', '/_auth/me', { token: b.token })).status).toBe(200);
    expect((await put(PASSWORD, 'another long one')).status).toBe(204);
    expect((await call('GET', '/_auth/me', { token: b.token })).status).toBe(401);
    expect((await call('GET', '/_auth/me', { token: a.token })).status).toBe(200);
    await signIn('cem', {}, 'another long one');
    const { events } = (await call('GET', '/_auth/account', { token: a.token })).data;
    expect(events.map((e: { what: string }) => e.what)).toEqual([
      'signed_in',
      'password',
      'signed_in',
      'signed_in',
    ]);
  });

  it('is not for API keys', async () => {
    const { token } = await signIn('ann');
    const key = await call('POST', '/_auth/keys', { token, body: { name: 'k' } });
    const k = { token: key.data.token as string };
    for (const [m, url] of [
      ['GET', '/_auth/account'],
      ['DELETE', '/_auth/sessions'],
      ['DELETE', `/_auth/sessions/${key.data.id}`],
    ] as const)
      expect((await call(m, url, k)).error).toBe('403 AU014');
    const pw = { password: PASSWORD, new_password: 'another long one' };
    expect((await call('PUT', '/_auth/me/password', { ...k, body: pw })).error).toBe('403 AU014');
  });

  it('notes refused tries, and nothing for an address without an account', async () => {
    const { token } = await signIn('dora');
    for (const email of ['DORA@example.com', 'nobody@example.com'])
      await call('POST', '/_auth/login', { agent: PHONE, body: { email, password: 'no' } });
    await expect
      .poll(async () => (await call('GET', '/_auth/account', { token })).data.events)
      .toMatchObject([
        { what: 'refused_password', device: 'Safari · iPhone' },
        { what: 'signed_in', device: 'Firefox · Linux' },
      ]);
    const rows = await db.query(sql`SELECT 1 FROM sd_core.sign_ins WHERE kind = 'password'`);
    expect(rows).toHaveLength(1);
  });

  it('keeps the newest of each kind', async () => {
    const s = createSessions(db, { app: 'purchasing', label: () => 'P' });
    const who = { userId: ids['dora']!, tenantId: tenant, device: 'x' };
    for (let i = 0; i < SIGN_INS_KEPT + 3; i++) await s.refused('dora@example.com', 'code', 'x');
    await s.signedIn(who);
    const [n] = await db.query<{ ok: string; no: string }>(sql`SELECT
        count(*) FILTER (WHERE kind = 'in')::text AS ok,
        count(*) FILTER (WHERE kind <> 'in')::text AS no
      FROM sd_core.sign_ins WHERE user_id = ${ids['dora']!}`);
    expect(n).toEqual({ ok: '2', no: String(SIGN_INS_KEPT) });
  });

  it('shows an admin the sign-ins in the own organisation only', async () => {
    const olga = await signIn('olga');
    const bea = await signIn('bea');
    const s = createSessions(db, { app: 'purchasing', label: () => 'P' });
    await s.signedIn({ userId: ids['bea']!, tenantId: other, device: 'elsewhere' });
    await s.refused('bea@example.com', 'password', 'anywhere');
    const seen = await call('GET', `/_admin/people/${ids['bea']}/sign-ins`, { token: olga.token });
    expect(seen.data).toMatchObject([{ what: 'signed_in', device: 'Firefox · Linux' }]);
    expect(seen.data).toHaveLength(1);
    const own = await call('GET', '/_auth/account', { token: bea.token });
    expect(own.data.events).toHaveLength(3);
    const no = await call('GET', `/_admin/people/${ids['ann']}/sign-ins`, { token: bea.token });
    expect(no.error).toBe('403 AU006');
    const gone = await call('GET', `/_admin/people/${tenant}/sign-ins`, { token: olga.token });
    expect(gone.error).toMatch(/PL027$/);
  });

  it('emails about a browser not seen before, once', async () => {
    await db.query(sql`DELETE FROM sd_core.outbox`);
    await db.query(sql`DELETE FROM sd_core.sign_ins WHERE user_id = ${ids['ann']!}`);
    const first = await signIn('ann');
    expect(first.browser).toMatch(/^sd_browser=[\w-]{32}$/);
    expect(await mails()).toEqual([]);
    // The same browser again, with its cookie.
    const again = await signIn('ann', { cookie: first.browser });
    expect(again.browser).toBe(first.browser);
    expect(await mails()).toEqual([]);
    await signIn('ann', { agent: PHONE });
    await signIn('ann', { agent: PHONE });
    const [m, ...rest] = await mails();
    expect(rest).toEqual([]);
    expect(m).toMatchObject({
      recipient: 'ann@example.com',
      subject: 'New sign-in to Purchasing',
      link: '/_account',
    });
    expect(m!.body).toContain('Safari · iPhone, 20');

    const olga = await signIn('olga');
    const rules = { token: olga.token };
    expect((await call('GET', '/_admin/sign-in', rules)).data).toEqual({
      new_device_mail: true,
      mail: true,
    });
    await call('PUT', '/_admin/sign-in', { ...rules, body: { new_device_mail: false } });
    await signIn('ann', { agent: 'other/1' });
    expect((await mails()).filter((x) => x.recipient === 'ann@example.com')).toHaveLength(1);
    await call('PUT', '/_admin/sign-in', { ...rules, body: { new_device_mail: true } });
  });

  it('names a device by browser and system', () => {
    expect(deviceOf(undefined)).toBeNull();
    expect(deviceOf('')).toBeNull();
    const start = performance.now();
    deviceOf(`Version/${'1'.repeat(200_000)}`);
    expect(performance.now() - start).toBeLessThan(200);
    expect(deviceOf('<script>')).toBeNull();
    expect(deviceOf('node')).toBe('node');
    const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
    expect(deviceOf(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome}`)).toBe(
      'Chrome · Windows',
    );
    expect(deviceOf(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Edg/140.0`)).toBe(
      'Edge · Windows',
    );
    expect(deviceOf(`Mozilla/5.0 (Linux; Android 15) ${chrome}`)).toBe('Chrome · Android');
  });
});
