// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createIntegrations,
  createPgDb,
  createPlatform,
  drainOutbox,
  sql,
  testDb,
  toPhysical,
  type Db,
  type MailMessage,
} from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];
let root: Db | undefined;
let drop: (() => Promise<void>) | undefined;
let db: Db;
let model: SpecModel;
/** Without email: links are shown. */
let app: FastifyInstance;
/** With email. */
let mailing: FastifyInstance;
let tenant: string;
let other: string;
let admin: string;
const ids: Record<string, string> = {};
const logs: string[] = [];

type Res = { status: number; body: Record<string, any>; headers: Record<string, unknown> }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(
  method: 'GET' | 'POST' | 'PATCH',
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
  return { status: r.statusCode, body: r.body ? r.json() : {}, headers: r.headers };
}
const err = (r: Res) => `${r.status} ${r.body['errors']?.[0]?.code}`;
const login = (email: string, password: string) =>
  call('POST', '/_auth/login', undefined, { email, password });
const tokenIn = (path: string) => path.split('#')[1]!;
const add = (email: string, roles: string[], token = admin, server = app) =>
  call('POST', '/_admin/people', token, { email, roles }, server);
/** Adds a person and chooses their password. */
async function join(email: string, roles: string[], password = 'a long password') {
  const r = await add(email, roles);
  expect(r.status).toBe(201);
  const token = tokenIn(r.body['data'].link.path);
  expect((await call('POST', '/_auth/password', undefined, { token, password })).status).toBe(200);
  const s = await login(email, password);
  return { id: r.body['data'].person.id as string, token: s.body['data'].token as string };
}

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)))
  ).model!;
  if (PG_URL) {
    // The nightly runs this on PostgreSQL too: only there do two changes really race.
    const name = `specdesk_people_${Date.now()}`;
    root = createPgDb(PG_URL);
    await root.exec(`CREATE DATABASE ${name}`);
    db = createPgDb(PG_URL.replace(/\/[^/]*$/, `/${name}`));
    drop = () => root!.exec(`DROP DATABASE ${name}`);
  } else db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  tenant = (await pf.createTenant('Alpha')).id;
  other = (await pf.createTenant('Beta')).id;
  for (const [name, tenants] of [
    ['ann', [tenant]],
    ['bea', [tenant, other]],
    ['cem', [other]],
  ] as const) {
    const u = await pf.createUser({ email: `${name}@x.test`, password: `password of ${name}` });
    ids[name] = u.id;
    for (const t of tenants) await pf.addMember(t, u.id, name === 'ann' ? ['admin'] : ['buyer']);
  }
  app = await createServer({
    db,
    model,
    logLevel: 'info',
    logStream: { write: (l) => void logs.push(l) },
  });
  mailing = await createServer({ db, model, emailOutbox: true, emailLinks: true });
  admin = (await login('ann@x.test', 'password of ann')).body['data'].token;
});
afterAll(async () => {
  await app.close();
  await mailing.close();
  await db.close();
  await drop?.();
  await root?.close();
});

describe('people of a tenant (faz-20/02a)', () => {
  it('goes from an invitation to a session; the link works once and is stored hashed', async () => {
    const r = await add('dan@x.test', ['requester']);
    expect(r.status).toBe(201);
    expect(r.headers['cache-control']).toBe('no-store');
    const { person, link } = r.body['data'];
    expect(person).toMatchObject({
      email: 'dan@x.test',
      roles: ['requester'],
      status: 'invited',
      link: { kind: 'invite' },
    });
    expect(link).toMatchObject({ sent: false });
    expect(link.path).toMatch(/^\/set-password#sdl_[\w-]{43}$/);
    const token = tokenIn(link.path);
    const [row] = await db.query<{ j: string }>(
      sql`SELECT row_to_json(l)::text AS j FROM sd_core.password_links l WHERE user_id = ${person.id}`,
    );
    expect(row!.j).not.toContain(token);

    const open = await call('POST', '/_auth/link', undefined, { token });
    expect(open.body['data']).toEqual({ kind: 'invite', email: 'dan@x.test', full_name: null });
    for (const password of ['short', 'x'.repeat(201)])
      expect(err(await call('POST', '/_auth/password', undefined, { token, password }))).toBe(
        '422 PL034',
      );
    const use = () =>
      call('POST', '/_auth/password', undefined, { token, password: 'correct horse' });
    const both = await Promise.all([use(), use()]);
    expect(both.map((x) => x.status).sort()).toEqual([200, 410]);
    expect(err(await use())).toBe('410 PL032');
    expect(err(await call('POST', '/_auth/link', undefined, { token }))).toBe('410 PL032');
    expect((await login('dan@x.test', 'correct horse')).body['data'].roles).toEqual(['requester']);

    const list = await call('GET', '/_admin/people', admin);
    expect(list.body['roles']).toEqual([...new Set([...model.app.roles, 'admin'])]);
    expect(
      list.body['data'].map((p: { email: string; status: string }) => [p.email, p.status]),
    ).toEqual([
      ['ann@x.test', 'active'],
      ['bea@x.test', 'active'],
      ['dan@x.test', 'active'],
    ]);
    const history = await call('GET', `/_admin/people/${person.id}/history`, admin);
    expect(history.body['data'].map((h: { changes: unknown }) => h.changes)).toEqual([
      { password: [null, 'set'] },
      { email: [null, 'dan@x.test'], roles: [null, ['requester']] },
    ]);
    const kept = logs.join('') + JSON.stringify(history.body);
    for (const secret of [token, 'correct horse']) expect(kept).not.toContain(secret);
  });

  it('is for admins of the tenant who signed in, not for keys or other tenants', async () => {
    const eve = await join('eve@x.test', ['buyer']);
    expect(err(await call('GET', '/_admin/people', eve.token))).toBe('403 AU006');
    expect(err(await add('f@x.test', ['buyer'], eve.token))).toBe('403 AU006');
    expect(err(await call('GET', '/_admin/people'))).toBe('401 AU001');
    const key = (await call('POST', '/_auth/keys', admin, { name: 'k' })).body['data'].token;
    expect((await call('GET', '/_admin/people', key)).status).toBe(200);
    expect(err(await add('f@x.test', ['admin'], key))).toBe('403 AU014');
    expect(err(await call('PATCH', `/_admin/people/${eve.id}`, key, { roles: ['admin'] }))).toBe(
      '403 AU014',
    );
    expect(err(await call('POST', `/_admin/people/${eve.id}/link`, key))).toBe('403 AU014');
    // A person of another tenant only, an integration, and no id at all.
    await createIntegrations(db).add(tenant, 'crm', { roles: ['buyer'] });
    const [crm] = await db.query<{ id: string }>(
      sql`SELECT id FROM sd_core.users WHERE integration`,
    );
    for (const id of [ids['cem'], crm!.id, 'nope']) {
      expect(err(await call('PATCH', `/_admin/people/${id}`, admin, { active: false }))).toBe(
        '404 PL027',
      );
      expect(err(await call('POST', `/_admin/people/${id}/link`, admin))).toBe('404 PL027');
      expect(err(await call('GET', `/_admin/people/${id}/history`, admin))).toBe('404 PL027');
    }
  });

  it('refuses bad input, people already there and accounts of another tenant', async () => {
    expect(err(await add('no email', ['buyer']))).toBe('422 PL001');
    expect(err(await add('g@x.test', []))).toBe('422 PL028');
    expect(err(await add('g@x.test', ['boss']))).toBe('422 PL028');
    expect(err(await add('ANN@x.test', ['buyer']))).toBe('409 PL002');
    expect(err(await add('cem@x.test', ['buyer']))).toBe('409 PL029');
    const patch = await call('PATCH', `/_admin/people/${ids['ann']}`, admin, { email: 'z@x.test' });
    expect(err(patch)).toBe('400 AP001');
  });

  it('gives no link that would open an account another tenant uses', async () => {
    expect(err(await call('POST', `/_admin/people/${ids['bea']}/link`, admin))).toBe('409 PL029');
    // Nor does one made before the account got its second tenant work after it.
    const r = await add('hal@x.test', ['buyer']);
    const { person, link } = r.body['data'];
    await createPlatform(db).addMember(other, person.id, ['buyer']);
    const token = tokenIn(link.path);
    expect(err(await call('POST', '/_auth/password', undefined, { token, password: 'x'.repeat(12) }))).toBe('410 PL032'); // prettier-ignore
    // Deactivating here leaves the other tenant alone.
    const bea = (
      await call('POST', '/_auth/login', undefined, {
        email: 'bea@x.test',
        password: 'password of bea',
        tenant: other,
      })
    ).body['data'].token;
    await call('PATCH', `/_admin/people/${ids['bea']}`, admin, { active: false });
    expect((await call('GET', '/_auth/me', bea)).status).toBe(200);
    expect((await login('bea@x.test', 'password of bea')).body['data'].tenant.id).toBe(other);
  });

  it('deactivates at once: sessions, keys, links and lists; activating brings no key back', async () => {
    const ida = await join('ida@x.test', ['buyer']);
    const key = (await call('POST', '/_auth/keys', ida.token, { name: 'k' })).body['data'].token;
    const link = (await call('POST', `/_admin/people/${ida.id}/link`, admin)).body['data'];
    const off = await call('PATCH', `/_admin/people/${ida.id}`, admin, { active: false });
    expect(off.body['data']).toMatchObject({ status: 'deactivated', link: null });
    for (const t of [ida.token, key])
      expect(err(await call('GET', '/_auth/me', t))).toBe('401 AU001');
    expect(err(await login('ida@x.test', 'a long password'))).toBe('422 AU003');
    expect(err(await call('POST', '/_auth/link', undefined, { token: tokenIn(link.path) }))).toBe(
      '410 PL032',
    );
    expect(err(await call('POST', `/_admin/people/${ida.id}/link`, admin))).toBe('409 PL033');
    const emails = async (q: string) =>
      (await call('GET', `/_auth/members${q}`, admin)).body['data'] as { email: string }[];
    expect((await emails('')).some((m) => m.email === 'ida@x.test')).toBe(false);
    expect(await emails('?all=true')).toContainEqual(
      expect.objectContaining({ email: 'ida@x.test', active: false }),
    );
    await call('PATCH', `/_admin/people/${ida.id}`, admin, { active: true });
    expect((await login('ida@x.test', 'a long password')).status).toBe(200);
    for (const t of [ida.token, key])
      expect(err(await call('GET', '/_auth/me', t))).toBe('401 AU001');
  });

  it('changes roles for open sessions and keeps an admin who can sign in', async () => {
    const me = `/_admin/people/${ids['ann']}`;
    expect(err(await call('PATCH', me, admin, { active: false }))).toBe('409 PL030');
    expect(err(await call('PATCH', me, admin, { roles: ['buyer'] }))).toBe('409 PL030');
    // One who has only been invited does not count.
    await add('jan@x.test', ['admin']);
    expect(err(await call('PATCH', me, admin, { active: false }))).toBe('409 PL030');
    const kim = await join('kim@x.test', ['buyer']);
    const up = await call('PATCH', `/_admin/people/${kim.id}`, admin, {
      roles: ['buyer', 'admin'],
    });
    expect(up.body['data'].roles).toEqual(['buyer', 'admin']);
    expect((await call('GET', '/_admin/people', kim.token)).status).toBe(200);
    // Two admins who remove each other at the same time: one stays.
    const r = await Promise.all([
      call('PATCH', me, kim.token, { roles: ['buyer'] }),
      call('PATCH', `/_admin/people/${kim.id}`, admin, { roles: ['buyer'] }),
    ]);
    await createPlatform(db).addMember(tenant, ids['ann']!, ['admin']);
    const now = (await call('GET', '/_admin/people', admin)).body['data'] as {
      id: string;
      roles: string[];
    }[];
    // The later one is refused as the last admin, or is none any more when it comes to be asked.
    const [byKim, byAnn] = r.map((x) => x.status);
    expect([byKim, byAnn].filter((s) => s === 200)).toHaveLength(1);
    expect([403, 409]).toContain(byKim === 200 ? byAnn : byKim);
    const kimNow = now.find((p) => p.id === kim.id)!.roles;
    expect(kimNow).toEqual(byKim === 200 ? ['buyer', 'admin'] : ['buyer']);
  });

  it('resets a password: old sessions end, a newer link replaces the older', async () => {
    const lea = await join('lea@x.test', ['buyer']);
    const link = async () =>
      (await call('POST', `/_admin/people/${lea.id}/link`, admin)).body['data'].path as string;
    const [first, second] = [await link(), await link()];
    const use = (path: string) =>
      call('POST', '/_auth/password', undefined, {
        token: tokenIn(path),
        password: 'another password',
      });
    expect(err(await use(first))).toBe('410 PL032');
    // Too many failed sign-ins do not block the new password.
    for (let i = 0; i < 5; i++) await login('lea@x.test', 'wrong');
    expect(err(await login('lea@x.test', 'wrong'))).toBe('429 AU004');
    expect((await use(second)).status).toBe(200);
    expect(err(await call('GET', '/_auth/me', lea.token))).toBe('401 AU001');
    expect((await login('lea@x.test', 'another password')).status).toBe(200);
    // Expired.
    const late = await link();
    await db.query(sql`UPDATE sd_core.password_links SET expires_at = now() - interval '1 second'
      WHERE user_id = ${lea.id}`);
    expect(err(await use(late))).toBe('410 PL032');
  });

  it('emails links, keeps no secret after sending, and answers "forgot" the same for all', async () => {
    const r = await add('mia@x.test', ['buyer'], admin, mailing);
    expect(r.body['data'].link).toEqual({ sent: true, expires_at: expect.any(String) });
    const sent: MailMessage[] = [];
    const drain = () =>
      drainOutbox(db, (m) => Promise.resolve(void sent.push(m)), { publicUrl: 'https://erp.test' });
    await drain();
    expect(sent[0]).toMatchObject({ to: 'mia@x.test' });
    const url = /https:\/\/erp\.test\/set-password#(sdl_[\w-]+)/.exec(sent[0]!.text)!;
    const rows = await db.query<{ j: string }>(
      sql`SELECT row_to_json(o)::text AS j FROM sd_core.outbox o`,
    );
    expect(rows.map((x) => x.j).join('')).not.toContain(url[1]);

    const forgot = (email: string, server = mailing) =>
      call('POST', '/_auth/forgot', undefined, { email }, server);
    const answers = [
      await forgot('mia@x.test'),
      await forgot('nobody@x.test'),
      await forgot('ida@x.test', app),
    ];
    for (const a of answers)
      expect([a.status, a.body]).toEqual([202, { data: { accepted: true } }]);
    await expect.poll(async () => (await drain(), sent.length)).toBe(2);
    expect(sent[1]!.to).toBe('mia@x.test');
    // The invitation still works after somebody asked for a reset; then both are used up.
    const set = (text: string) =>
      call('POST', '/_auth/password', undefined, {
        token: /#(sdl_[\w-]+)/.exec(text)![1],
        password: 'chosen by mia',
      });
    expect((await set(sent[0]!.text)).status).toBe(200);
    expect(err(await set(sent[1]!.text))).toBe('410 PL032');
    for (let i = 0; i < 4; i++) await forgot('nobody@x.test');
    expect(err(await forgot('nobody@x.test'))).toBe('429 AU004');
  });

  it('has no links without password sign-in, and is off in a demo', async () => {
    const sso = await createServer({ db, model, passwordLogin: false, emailLinks: true });
    const r = await add('nil@x.test', ['buyer'], admin, sso);
    expect(r.body['data'].link).toBeUndefined();
    const id = r.body['data'].person.id;
    expect(err(await call('POST', `/_admin/people/${id}/link`, admin, undefined, sso))).toBe(
      '403 PL031',
    );
    const forgot = await call('POST', '/_auth/forgot', undefined, { email: 'nil@x.test' }, sso);
    expect(err(forgot)).toBe('403 AU008');
    await sso.close();
    const demo = await createServer({ db, model, demo: { tenantId: tenant, users: {} } });
    expect(err(await call('GET', '/_admin/people', admin, undefined, demo))).toBe('403 AP005');
    expect(err(await call('POST', '/_auth/link', undefined, { token: 'x' }, demo))).toBe(
      '403 AP005',
    );
    await demo.close();
  });

  it('writes to a new person in the language the admin chose (faz-38/05b)', async () => {
    const body = { email: 'lale@x.test', roles: ['requester'], lang: 'tr' };
    expect(err(await call('POST', '/_admin/people', admin, { ...body, lang: 'xx' }, mailing))).toBe(
      '400 AP001',
    );
    expect((await call('POST', '/_admin/people', admin, body, mailing)).status).toBe(201);
    const [mail] = await db.query<{ body: string; lang: string }>(
      sql`SELECT o.body, u.lang FROM sd_core.outbox o, sd_core.users u
        WHERE o.recipient = 'lale@x.test' AND u.email = o.recipient`,
    );
    expect(mail!.lang).toBe('tr');
    expect(mail!.body).toMatch(/uygulamasına eklendiniz/);
  });
});
