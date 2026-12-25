// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createPlatform,
  createSecondStep,
  sql,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { base32, codeAt } from '../../core/src/platform/second-step.js';
import { loadSpecDir } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

const KEY = 'a secret key of the operator, 32+';
const PASSWORD = 'a long password';
let db: Db;
let app: FastifyInstance;
let plainApp: FastifyInstance;
let otherKey: FastifyInstance;
let tenant: string;
const ids: Record<string, string> = {};

type Res = { status: number; body: any; retry: unknown }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token?: string,
  body?: unknown,
  server = app,
): Promise<Res> {
  const r = await server.inject({
    method,
    url: `/api/v1${url}`,
    ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
  return {
    status: r.statusCode,
    body: r.body ? r.json() : {},
    retry: r.headers['retry-after'],
  };
}
const err = (r: Res) => `${r.status} ${r.body.errors?.[0]?.code}`;
const login = (name: string, code?: string, server = app) =>
  call(
    'POST',
    '/_auth/login',
    undefined,
    { email: `${name}@example.com`, password: PASSWORD, ...(code === undefined ? {} : { code }) },
    server,
  );
const signIn = async (name: string, code?: string): Promise<string> => {
  const r = await login(name, code);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.data.token as string;
};
function unbase32(text: string): Buffer {
  let bits = '';
  for (const c of text)
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  return Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
}
const step = () => Math.floor(Date.now() / 30_000);
const code = (secret: string, shift = 0) => codeAt(unbase32(secret), step() + shift);
/** Forgets the last code taken, so that a test does not wait for the next half minute. */
const later = (id: string) =>
  db.query(sql`UPDATE sd_core.second_steps SET last_step = 0 WHERE user_id = ${id}`);
async function setUp(token: string): Promise<{ secret: string; codes: string[]; first: string }> {
  const b = await call('POST', '/_auth/second-step', token, { password: PASSWORD });
  expect(b.status, JSON.stringify(b.body)).toBe(201);
  const secret = b.body.data.secret as string;
  const first = code(secret);
  const c = await call('POST', '/_auth/second-step/confirm', token, { code: first });
  expect(c.status, JSON.stringify(c.body)).toBe(200);
  return { secret, first, codes: c.body.data.recovery_codes as string[] };
}

beforeAll(async () => {
  const model = (
    await loadSpecDir(fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  tenant = (await pf.createTenant('Acme')).id;
  for (const [name, roles] of Object.entries({
    ada: ['admin'],
    bo: ['buyer'],
    cy: ['buyer'],
    di: ['requester'],
    ed: ['buyer'],
    flo: ['buyer'],
  })) {
    ids[name] = (await pf.createUser({ email: `${name}@example.com`, password: PASSWORD })).id;
    await pf.addMember(tenant, ids[name], roles);
  }
  app = await createServer({ db, model, secretKey: KEY });
  plainApp = await createServer({ db, model });
  otherKey = await createServer({ db, model, secretKey: `${KEY} changed` });
});
afterAll(async () => {
  await Promise.all([app.close(), plainApp.close(), otherKey.close()]);
  await db.close();
});

describe('time codes', () => {
  it('match the examples of RFC 6238 and RFC 4648', () => {
    const secret = Buffer.from('12345678901234567890');
    const at = (seconds: number) => codeAt(secret, Math.floor(seconds / 30));
    // The RFC shows eight digits; the apps show the last six of them.
    expect([59, 1111111109, 1111111111, 1234567890, 2000000000, 20000000000].map(at)).toEqual([
      '287082',
      '081804',
      '050471',
      '005924',
      '279037',
      '353130',
    ]);
    expect(
      ['f', 'fo', 'foo', 'foob', 'fooba', 'foobar'].map((t) => base32(Buffer.from(t))),
    ).toEqual(['MY', 'MZXQ', 'MZXW6', 'MZXW6YQ', 'MZXW6YTB', 'MZXW6YTBOI']);
  });
});

describe('second step of the sign-in (faz-26/01)', () => {
  it('is set up with the password and a first code, then asked for', async () => {
    const token = await signIn('bo');
    expect((await call('GET', '/_auth/me', token)).body.data.second_step).toEqual({
      available: true,
      on: false,
    });
    expect(err(await call('POST', '/_auth/second-step', token, { password: 'wrong' }))).toBe(
      '400 AP001',
    );
    const begun = (await call('POST', '/_auth/second-step', token, { password: PASSWORD })).body
      .data;
    expect(begun.uri).toBe(
      `otpauth://totp/Purchasing%3Abo%40example.com?secret=${begun.secret}&issuer=Purchasing`,
    );
    // Not on before a code was given.
    expect((await login('bo')).status).toBe(200);
    expect(err(await call('POST', '/_auth/second-step/confirm', token, { code: '000000x' }))).toBe(
      '400 AP001',
    );
    const { secret, codes, first } = await setUp(token);
    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    expect(err(await call('POST', '/_auth/second-step', token, { password: PASSWORD }))).toBe(
      '409 PL045',
    );

    expect(err(await login('bo'))).toBe('401 AU015');
    // The code of the set-up was used; the next one works, once.
    expect(err(await login('bo', first))).toBe('401 AU016');
    const next = code(secret, 1);
    expect((await login('bo', next)).status).toBe(200);
    expect(err(await login('bo', next))).toBe('401 AU016');
    await later(ids['bo']!);
    expect(
      (await login('bo', ` ${code(secret).slice(0, 3)} ${code(secret).slice(3)}`)).status,
    ).toBe(200);
    // Two minutes off is too far.
    await later(ids['bo']!);
    expect(err(await login('bo', code(secret, 4)))).toBe('401 AU016');

    // A recovery code works once, however it is typed.
    expect((await login('bo', codes[0]!.toUpperCase().replace('-', ' '))).status).toBe(200);
    expect(err(await login('bo', codes[0]))).toBe('401 AU016');
    expect((await call('GET', '/_auth/second-step', token)).body.data).toMatchObject({
      on: true,
      recovery_codes: 9,
    });
    // Neither a wrong password nor no account says that there is a second step.
    const wrong = { email: 'bo@example.com', password: 'wrong' };
    expect(err(await call('POST', '/_auth/login', undefined, wrong))).toBe('401 AU002');
  });

  it('keeps no secret in the database that works without the key', async () => {
    const [row] = await db.query<{ secret: string }>(
      sql`SELECT secret FROM sd_core.second_steps WHERE user_id = ${ids['bo']!}`,
    );
    expect(row!.secret).toMatch(/^v1\./);
    await later(ids['bo']!);
    const other = await login('bo', '123456', otherKey);
    expect(err(other)).toBe('401 AU016');
    expect(other.body.errors[0].message).toMatch(/SECRET_KEY .* recovery code/);
    // Without a key nobody turns it on, but who has it is still asked.
    expect(err(await login('bo', undefined, plainApp))).toBe('401 AU015');
    const di = (await login('di', undefined, plainApp)).body.data.token as string;
    expect(
      err(await call('POST', '/_auth/second-step', di, { password: PASSWORD }, plainApp)),
    ).toBe('409 PL044');
    // A row moved to somebody else does not open.
    const second = createSecondStep(db, { key: KEY, issuer: 'x' });
    await db.query(sql`INSERT INTO sd_core.second_steps (user_id, secret, confirmed_at)
      VALUES (${ids['flo']!}, ${row!.secret}, now())`);
    expect(await second.check(ids['flo']!, '123456')).toBe('unreadable');
    await db.query(sql`DELETE FROM sd_core.second_steps WHERE user_id = ${ids['flo']!}`);
  });

  it('stops guessing, also from several places at once', async () => {
    const { secret, codes } = await setUp(await signIn('cy'));
    const tries = await Promise.all(Array.from({ length: 12 }, () => login('cy', '000000')));
    const got = tries.map(err);
    expect(got.filter((x) => x === '401 AU016').length).toBeLessThan(5);
    expect(got.filter((x) => x === '429 AU004').length).toBeGreaterThan(7);
    // Now the right one is refused too, until the wait is over.
    const stopped = await login('cy', code(secret, 1));
    expect(err(stopped)).toBe('429 AU004');
    expect(Number(stopped.retry)).toBeGreaterThan(800);
    expect(err(await login('cy', codes[1]))).toBe('429 AU004');
  });

  it('is turned off with the password and a code; new recovery codes replace the old', async () => {
    const elsewhere = await signIn('ed');
    const token = await signIn('ed');
    const { secret, codes } = await setUp(token);
    // Whoever got in with the password alone is out.
    expect(err(await call('GET', '/_auth/me', elsewhere))).toBe('401 AU001');
    await later(ids['ed']!);
    const renew = { password: PASSWORD, code: code(secret) };
    const fresh = await call('POST', '/_auth/second-step/recovery-codes', token, renew);
    expect(fresh.body.data.recovery_codes).toHaveLength(10);
    expect(err(await login('ed', codes[0]))).toBe('401 AU016');
    const off = (code: string, password = PASSWORD) =>
      call('POST', '/_auth/second-step/off', token, { password, code });
    expect(err(await off(codes[0]!))).toBe('400 AP001');
    expect(err(await off(fresh.body.data.recovery_codes[0], 'wrong'))).toBe('400 AP001');
    expect((await off(fresh.body.data.recovery_codes[0])).status).toBe(204);
    expect((await login('ed')).status).toBe(200);
  });

  it('is required for a role: such a person can only set it up', async () => {
    const admin = await signIn('ada');
    const di = await signIn('di');
    const ed = await signIn('ed');
    const key = (await call('POST', '/_auth/keys', ed, { name: 'k' })).body.data.token as string;
    expect(err(await call('PUT', '/_admin/second-step', di, { roles: ['*'] }))).toBe('403 AU006');
    expect(err(await call('PUT', '/_admin/second-step', admin, { roles: ['nobody'] }))).toBe(
      '400 AP001',
    );
    const put = await call('PUT', '/_admin/second-step', admin, { roles: ['buyer'] });
    expect(put.body.data).toEqual({ roles: ['buyer'] });
    // At once, also for who is signed in; keys and other roles go on.
    expect(err(await call('GET', '/purchase_order', ed))).toBe('403 AU017');
    expect(err(await call('POST', '/_auth/keys', ed, { name: 'k2' }))).toBe('403 AU017');
    expect((await call('GET', '/_auth/me', ed)).body.data.second_step).toEqual({
      available: true,
      on: false,
      required: true,
    });
    expect((await call('GET', '/purchase_order', key)).status).toBe(200);
    expect((await call('GET', '/purchase_request', di)).status).toBe(200);
    await setUp(ed);
    expect((await call('GET', '/purchase_order', ed)).status).toBe(200);
    // A session of the identity provider is the provider's to protect.
    const sso = await createPlatform(db).issueToken(tenant, ids['flo']!, {
      kind: 'session',
      sso: true,
    });
    expect((await call('GET', '/purchase_order', sso.token)).status).toBe(200);
    expect((await call('PUT', '/_admin/second-step', admin, { roles: [] })).status).toBe(200);
  });

  it('is reset by an admin, not for an account of another tenant, and by the operator', async () => {
    const admin = await signIn('ada');
    const ed = await login('ed');
    expect(err(ed)).toBe('401 AU015');
    const url = `/_admin/people/${ids['ed']!}/second-step`;
    expect((await call('DELETE', url, admin)).status).toBe(204);
    const token = await signIn('ed');
    expect(err(await call('DELETE', url, token))).toBe('403 AU006');
    const past = await call('GET', `/_admin/people/${ids['ed']!}/history`, admin);
    expect(
      past.body.data.map((h: { changes: Record<string, unknown> }) => h.changes['second_step']),
    ).toEqual(
      expect.arrayContaining([
        ['on', 'off'],
        ['off', 'on'],
      ]),
    );
    await setUp(token);
    const pf = createPlatform(db);
    const other = (await pf.createTenant('Other')).id;
    await pf.addMember(other, ids['ed']!, ['buyer']);
    expect(err(await call('DELETE', url, admin))).toBe('409 PL029');
    const second = createSecondStep(db, { issuer: '' });
    expect(await second.resetByEmail('Ed@example.com')).toBe(true);
    expect(await second.resetByEmail('nobody@example.com')).toBe(false);
  });

  it('is off limits to API keys', async () => {
    const admin = await signIn('ada');
    const key = (await call('POST', '/_auth/keys', admin, { name: 'k' })).body.data.token as string;
    for (const [m, u] of [
      ['GET', '/_auth/second-step'],
      ['POST', '/_auth/second-step'],
      ['PUT', '/_admin/second-step'],
      ['DELETE', `/_admin/people/${ids['bo']!}/second-step`],
    ] as const)
      expect(err(await call(m, u, key, m === 'GET' ? undefined : {}))).toBe('403 AU014');
  });
});
