// SPDX-License-Identifier: AGPL-3.0-or-later
/** Ways around row, field and key limits found in the second security review (faz-21/03b). */
import {
  applyMigration,
  createIntegrations,
  createPgDb,
  createPlatform,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer } from './app.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: x\nroles: [boss, staff, viewer]\n' },
  {
    path: 'objects/account.yaml',
    text: `object: account
title_field: name
fields:
  name: text
  iban: text
permissions:
  boss: all
  staff: { ops: all, only: own }
  viewer: [read]
`,
  },
  {
    path: 'objects/note.yaml',
    text: `object: note
title_field: title
fields:
  title: text
  account: { type: link, to: account }
  iban: { type: text, fetch: account.iban }
  verdict: { type: select, options: [fire_ann, keep_ann], read: [boss] }
  parts:
    type: table
    fields:
      from: { type: link, to: account }
permissions:
  boss: all
  staff: all
  viewer: [read]
`,
  },
]).model!;

const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];
let db: Db;
let root: Db | undefined;
let drop = async (): Promise<unknown> => undefined;
let app: FastifyInstance;
let tenant = '';
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};
let secret = '';

type Answer = { status: number; body: string; code: string | undefined; data: Doc };
type Doc = Record<string, unknown> & { id: string; version: number };
const call = async (
  as: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  body?: object,
): Promise<Answer> => {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${tokens[as]}` },
    ...(body ? { payload: body } : {}),
  });
  const json = r.body ? (r.json() as { errors?: { code: string }[]; data?: Doc }) : {};
  return { status: r.statusCode, body: r.body, code: json.errors?.[0]?.code, data: json.data! };
};

beforeAll(async () => {
  if (PG_URL) {
    // The nightly runs this on PostgreSQL too: only there do two approvals really race.
    const name = `specdesk_security_${Date.now()}`;
    root = createPgDb(PG_URL);
    await root.exec(`CREATE DATABASE ${name}`);
    db = createPgDb(PG_URL.replace(/\/[^/]*$/, `/${name}`));
    drop = () => root!.exec(`DROP DATABASE ${name}`);
  } else db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  tenant = (await pf.createTenant('T')).id;
  const people = { boss: ['boss'], boss2: ['boss'], staff: ['staff'], both: ['viewer', 'staff'] };
  for (const [who, roles] of Object.entries(people)) {
    const u = await pf.createUser({ email: `${who}@x.test` });
    ids[who] = u.id;
    await pf.addMember(tenant, u.id, roles);
    tokens[who] = (await pf.issueToken(tenant, u.id, { kind: 'session' })).token;
  }
  const keys = createIntegrations(db);
  const limits = { roles: ['boss'], objects: { write: ['note'] }, rate: 500 };
  tokens['noteKey'] = (await keys.add(tenant, 'erp', limits)).token;
  app = await createServer({ db, model });
  secret = (await call('boss', 'POST', '/account', { name: 'Secret Ltd', iban: 'TR99' })).data.id;
});
afterAll(async () => {
  await app.close();
  await db.close();
  await drop();
  await root?.close();
});

it('a proposal is decided once, also by several at the same moment', async () => {
  const p = await call('staff', 'POST', '/_proposals', {
    object: 'account',
    operation: 'insert',
    values: { name: 'Once Ltd' },
    reason: 'new',
  });
  const answers = await Promise.all(
    ['boss', 'boss2', 'boss', 'boss2'].map((who) =>
      call(who, 'POST', `/_proposals/${p.data.id}/approve`),
    ),
  );
  expect(answers.map((a) => a.status).sort()).toEqual([200, 409, 409, 409]);
  const made = await call('boss', 'GET', '/account?name=Once%20Ltd');
  expect((JSON.parse(made.body) as { total: number }).total).toBe(1);
});

it('an id written into a text does not open the record it names', async () => {
  expect((await call('staff', 'GET', `/account/${secret}`)).status).toBe(404);
  const note = (await call('staff', 'POST', '/note', { title: secret })).data;
  const link = { account: secret, version: note.version };
  const r = await call('staff', 'PATCH', `/note/${note.id}`, link);
  expect([r.status, r.code]).toEqual([422, 'DV010']);
  expect(r.body).not.toContain('TR99');
});

it('a link stored by someone else stays when the record is saved', async () => {
  const note = { title: 'n', account: secret, parts: [{ from: secret }] };
  const made = (await call('boss', 'POST', '/note', note)).data;
  const r = await call('staff', 'PATCH', `/note/${made.id}`, {
    version: made.version,
    title: 'm',
    account: secret,
    parts: [{ from: secret }],
  });
  expect(r.status).toBe(200);
});

it('a key reaches no other object through a link', async () => {
  expect((await call('noteKey', 'GET', `/account/${secret}`)).code).toBe('PE002');
  const byName = await call('noteKey', 'POST', '/note', { title: 'x', account: 'secret ltd' });
  expect([byName.status, byName.code]).toEqual([422, 'DV019']);
  const byId = await call('noteKey', 'POST', '/note', { title: 'x', account: secret });
  expect([byId.status, byId.code]).toEqual([422, 'DV010']);
  expect(byName.body + byId.body).not.toContain('TR99');
});

it('a new key after a revoke keeps the limits', async () => {
  const keys = createIntegrations(db);
  await keys.revoke(tenant, 'erp');
  tokens['noteKey'] = (await keys.rotate(tenant, 'erp')).token;
  expect((await keys.list(tenant))[0]).toMatchObject({
    objects: { write: ['note'] },
    rate_limit: 500,
  });
  expect((await call('noteKey', 'GET', `/account/${secret}`)).code).toBe('PE002');
});

it('only who may delete this record deletes the comments of others', async () => {
  const at = `/account/${secret}/_comments`;
  const c = (await call('boss', 'POST', at, { body: 'keep me' })).data;
  expect((await call('both', 'GET', at)).status).toBe(200);
  expect((await call('both', 'DELETE', `${at}/${c.id}`)).status).toBe(403);
  const own = (await call('both', 'POST', '/account', { name: 'Mine' })).data;
  const mine = `/account/${own.id}/_comments`;
  const theirs = (await call('boss', 'POST', mine, { body: 'hi' })).data;
  expect((await call('both', 'DELETE', `${mine}/${theirs.id}`)).status).toBe(204);
});

it('the inbox names no record its reader may not open', async () => {
  const pf = createPlatform(db);
  await call('boss', 'POST', `/account/${secret}/_assignments`, { user: 'both@x.test' });
  const titles = async (as: string) =>
    ((await call(as, 'GET', '/_notifications')).data as unknown as { title: string }[]).map(
      (n) => n.title,
    );
  expect((await titles('both')).join()).toContain('Secret Ltd');
  const weak = { kind: 'api_key', roles: [] as string[] } as const;
  tokens['weak'] = (await pf.issueToken(tenant, ids['both']!, weak)).token;
  expect((await titles('weak')).join('')).toBe('');
  await pf.addMember(tenant, ids['both']!, ['staff']);
  expect((await titles('both')).join()).not.toContain('Secret');
});

it('a hidden field is not named in the API description, errors or saved views', async () => {
  expect((await call('boss', 'GET', '/openapi.json')).body).toContain('fire_ann');
  const columns = ['title', 'verdict'];
  const view = { object: 'note', name: 'v', query: '', shared: true, columns };
  expect((await call('boss', 'POST', '/_views/filters', view)).status).toBe(201);
  for (const url of [
    '/openapi.json',
    '/note?verdict=zz',
    '/note?sort=verdictt',
    '/note?format=csv&verdict=zz',
    '/note/_aggregate?group=verdict&verdict=zz',
    '/_views/filters?object=note',
  ]) {
    const r = await call('staff', 'GET', url);
    expect([url, r.status < 500]).toEqual([url, true]);
    expect([url, /fire_ann|keep_ann/.test(r.body)]).toEqual([url, false]);
  }
  const views = await call('staff', 'GET', '/_views/filters?object=note');
  expect(views.body).not.toContain('verdict');
});
