// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { applyMigration, createPlatform, sql, testDb, toPhysical, type Db } from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

const PASSWORD = 'a long password';
let db: Db;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const made: Record<string, string> = {};

async function call(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  token: string,
  body?: unknown,
) {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json: any = r.body ? r.json() : {};
  return {
    status: r.statusCode,
    data: json.data,
    error: `${r.statusCode} ${json.errors?.[0]?.code}`,
  };
}
const create = async (name: string, object: string, values: Record<string, unknown>) => {
  const r = await call('POST', `/${object}`, tokens['olga']!, values);
  expect(r.status, r.error).toBe(201);
  made[name] = r.data.id;
  return r.data;
};
const find = (q: string, token = tokens['olga']!) =>
  call('POST', '/_admin/personal/find', token, { q });
const names = async (q: string) => {
  const { data } = await find(q);
  const of = Object.fromEntries(Object.entries(made).map(([k, v]) => [v, k]));
  return Object.fromEntries(
    data.records.map((r: { id: string; in: string[] }) => [of[r.id], r.in.join(',')]),
  );
};

beforeAll(async () => {
  const dir = fileURLToPath(new URL('../../../examples/helpdesk', import.meta.url));
  const spec = (await loadSpecDir(dir)).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(spec));
  const pf = createPlatform(db);
  const tenant = (await pf.createTenant('Acme')).id;
  const other = (await pf.createTenant('Other')).id;
  for (const [name, roles, where] of [
    ['olga', ['admin', 'lead', 'agent'], tenant],
    ['ann', ['lead'], tenant],
    ['eve', ['admin', 'lead'], other],
  ] as const) {
    const u = await pf.createUser({ email: `${name}@example.com`, password: PASSWORD });
    await pf.addMember(where, u.id, [...roles]);
    tokens[name] = (await pf.issueToken(where, u.id, { kind: 'session' })).token;
    if (name === 'olga')
      tokens['key'] = (await pf.issueToken(where, u.id, { kind: 'api_key' })).token;
  }
  app = await createServer({ db, model: spec });
  await create('customer', 'customer', { name: 'Weber Ltd' });
  const customer = made['customer'];
  await create('jonas', 'contact', { name: 'Jonas Weber', email: 'jonas@weber.test', customer });
  await create('elif', 'contact', { name: 'Elif Aydın', email: 'elif@weber.test', customer });
  await create('mail', 'ticket', { subject: 'Printer', from_email: 'jonas@weber.test' });
  await create('gone', 'ticket', { subject: 'Old', from_name: 'Jonas Weber' });
  await call('DELETE', `/ticket/${made['gone']}`, tokens['olga']!);
  const was = await create('was', 'ticket', { subject: 'Renamed', from_name: 'Jonas W.' });
  const patched = await call('PATCH', `/ticket/${was.id}`, tokens['olga']!, {
    version: was.version,
    from_name: 'Somebody',
  });
  expect(patched.status, patched.error).toBe(200);
  await create('told', 'ticket', { subject: 'Told' });
  await call('POST', `/ticket/${made['told']}/_comments`, tokens['olga']!, {
    body: 'Jonas called again',
  });
}, 60_000);
afterAll(async () => {
  await app?.close();
  await db?.close();
});

describe('personal data (faz-26/03a)', () => {
  it('finds somebody in records, the trash, history and comments', async () => {
    expect(await names('jonas')).toEqual({
      jonas: 'record,history',
      mail: 'record,history',
      gone: 'record,history',
      was: 'history',
      told: 'comments',
    });
    // The customer's name is not marked: a company is not a person.
    expect(await names('Weber Ltd')).toEqual({});
    expect(await names('AYDIN')).toEqual({ elif: 'record,history' });
    expect(await names('100%')).toEqual({});
    const { data } = await find('olga@');
    expect(data.accounts).toMatchObject([{ email: 'olga@example.com' }]);
    expect(data.more).toBe(false);
  });

  it('takes out the picked records and notes that, without the name', async () => {
    const r = await call('POST', '/_admin/personal/take-out', tokens['olga']!, {
      q: 'jonas',
      records: [
        { object: 'contact', id: made['jonas'] },
        { object: 'ticket', id: made['told'] },
        { object: 'nothing', id: made['told'] },
        { object: 'ticket', id: 'x' },
      ],
    });
    expect(r.status, r.error).toBe(200);
    expect(r.data.records).toHaveLength(2);
    expect(r.data.records[0]).toMatchObject({
      object: 'contact',
      record: { name: 'Jonas Weber', email: 'jonas@weber.test' },
    });
    expect(r.data.records[1].comments).toMatchObject([{ body: 'Jonas called again' }]);
    expect(JSON.stringify(r.data)).not.toContain('Elif');
    const [row] = await db.query<{ changes: unknown }>(
      sql`SELECT changes FROM sd_core.audit WHERE object = '_personal'`,
    );
    expect(row!.changes).toEqual({ taken_out: [null, 2] });
  });

  it('erases after the words were sent again', async () => {
    const records = [
      { object: 'contact', id: made['jonas'] },
      { object: 'ticket', id: made['mail'] },
    ];
    const erase = (token: string, more = {}) =>
      call('POST', '/_admin/personal/erase', tokens[token]!, { q: 'jonas', records, ...more });
    expect((await erase('ann', { again: 'jonas' })).error).toBe('403 AU006');
    expect((await erase('key', { again: 'jonas' })).error).toBe('403 AU014');
    expect((await erase('olga', { again: 'jona' })).error).toBe('400 AP001');
    const plan = await erase('olga');
    expect(plan.data).toMatchObject({ records: 2, fields: 3 });
    expect((await names('jonas'))['jonas']).toBe('record,history');
    expect((await erase('eve', { again: 'jonas' })).data).toMatchObject({ records: 0 });
    expect((await erase('olga', { again: 'jonas' })).data).toEqual(plan.data);
    expect(Object.keys(await names('jonas')).sort()).toEqual(['gone', 'told', 'was']);
    const { data } = await call('GET', `/contact/${made['jonas']}`, tokens['olga']!);
    expect(data.name).toBe('[erased]');
    const log = await call('GET', `/contact/${made['jonas']}/_timeline`, tokens['olga']!);
    expect(log.data.map((e: { kind: string }) => e.kind)).toEqual(['erase', 'create']);
    expect(JSON.stringify(log.data)).not.toContain('onas');
  });

  it('lists keeping times and turns on the one that was seen', async () => {
    const get = (token: string) => call('GET', '/_admin/keeping', tokens[token]!);
    expect((await get('ann')).error).toBe('403 AU006');
    expect((await get('key')).error).toBe('403 AU014');
    const [rule] = (await get('olga')).data;
    expect(rule).toMatchObject({ object: 'ticket', on: false, due: 0, rows: [] });
    const put = (body: unknown, object = 'ticket') =>
      call('PUT', `/_admin/keeping/${object}`, tokens['olga']!, body);
    expect((await put({ on: true })).error).toBe('400 AP001');
    expect((await put({ on: true, rule: 'another' })).error).toBe('409 PL046');
    expect((await put({ on: false }, 'contact')).error).toBe('409 PL046');
    expect((await put({ on: true, rule: rule.rule })).data[0].on).toBe(true);
    expect((await get('eve')).data[0].on).toBe(false);
    expect((await put({ on: false })).data[0].on).toBe(false);
  });

  it('lists the emails that go by themselves only to a signed-in admin', async () => {
    const get = (token: string) => call('GET', '/_admin/emails', tokens[token]!);
    expect((await get('ann')).error).toBe('403 AU006');
    expect((await get('key')).error).toBe('403 AU014');
    expect((await get('olga')).data).toEqual({ mail: false, rules: [] });
    const put = (body: unknown) =>
      call('PUT', '/_admin/emails/ticket/thanks', tokens['olga']!, body);
    expect((await put({ on: true })).error).toBe('400 AP001');
    expect((await put({ on: false })).error).toBe('409 PL050');
  });

  it('is for signed-in admins, in their own organisation', async () => {
    expect((await find('jonas', tokens['ann'])).error).toBe('403 AU006');
    expect((await find('jonas', tokens['key'])).error).toBe('403 AU014');
    expect((await find('jonas', tokens['eve'])).data).toEqual({
      records: [],
      accounts: [],
      more: false,
    });
    const theirs = await call('POST', '/_admin/personal/take-out', tokens['eve']!, {
      q: 'jonas',
      records: [{ object: 'ticket', id: made['told'] }],
    });
    expect(theirs.data.records).toEqual([]);
    expect((await find('jo')).error).toBe('400 AP001');
    expect((await call('GET', '/_admin/personal', tokens['olga']!)).data.fields).toEqual([
      { object: 'contact', fields: [{ field: 'name' }, { field: 'email' }, { field: 'phone' }] },
      { object: 'ticket', fields: [{ field: 'from_name' }, { field: 'from_email' }] },
    ]);
  });
});
