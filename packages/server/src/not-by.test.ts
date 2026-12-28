// SPDX-License-Identifier: AGPL-3.0-or-later
/** Two pairs of eyes over HTTP (D-318): the button, a list of records, a stand-in and an agent. */
import { fileURLToPath } from 'node:url';
import { applyMigration, createPlatform, testDb, toPhysical, type Db } from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer } from './app.js';

let db: Db;
let app: FastifyInstance;
const token: Record<string, string> = {};
const user: Record<string, string> = {};

type Answer = { statusCode: number; json(): { data: never; errors: never } };
const call = (
  who: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  url: string,
  body?: object,
): Promise<Answer> =>
  app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token[who]}` },
    ...(body ? { payload: body } : {}),
  }) as never;

beforeAll(async () => {
  const dir = fileURLToPath(new URL('../../../examples/purchasing', import.meta.url));
  const model = (await loadSpecDir(dir)).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  // In a small firm one person has both roles; the rule is what keeps the two steps apart.
  for (const who of ['ada', 'bob']) {
    const u = await pf.createUser({ email: `${who}@x.test`, password: `pw-${who}-123` });
    await pf.addMember(t.id, u.id, ['buyer', 'approver']);
    user[who] = u.id;
    token[who] = (await pf.issueToken(t.id, u.id, { kind: 'session' })).token;
    token[`${who}-bot`] = (await pf.issueToken(t.id, u.id, { kind: 'api_key', agent: true })).token;
  }
  app = await createServer({ db, model });
}, 60_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

type Row = { id: string; version: number; status: string };
const get = async (who: string, id: string) =>
  (await call(who, 'GET', `/purchase_order/${id}`)).json().data as Row;
const step = (who: string, r: Row, name: string, body: object = {}) =>
  call(who, 'POST', `/purchase_order/${r.id}/_transition/${name}`, { version: r.version, ...body });
const first = (a: Answer) => (a.json().errors as { code: string; message: string }[])[0]!;

async function pending(): Promise<Row> {
  const s = await call('ada', 'POST', '/supplier', { supplier_name: `S${Math.random()}` });
  const i = await call('ada', 'POST', '/item', {
    item_code: `I${Math.random()}`,
    item_name: 'Bolt',
  });
  const made = await call('ada', 'POST', '/purchase_order', {
    supplier: (s.json().data as Row).id,
    order_date: '2027-01-05',
    lines: [{ item: (i.json().data as Row).id, qty: '2', price: '10.00' }],
  });
  expect(made.statusCode).toBe(201);
  const sent = await step('ada', made.json().data as Row, 'submit');
  expect(sent.statusCode).toBe(200);
  return sent.json().data as Row;
}

it('no way round it: button, several records, stand-in, agent, plain change', async () => {
  const orders = [await pending(), await pending()];
  // One after the other, as a list does it.
  for (const o of orders) {
    const r = await step('ada', o, 'approve');
    expect(r.statusCode).toBe(422);
    expect(first(r)).toMatchObject({
      code: 'DV031',
      message: 'you created it; it needs somebody else with role approver',
    });
  }
  const [o] = orders as [Row, Row];
  const options = (await call('ada', 'GET', `/purchase_order/${o.id}/_transitions`)).json()
    .data as { name: string; allowed: boolean; blockers: { code: string }[] }[];
  expect(options.find((x) => x.name === 'approve')).toMatchObject({
    allowed: false,
    blockers: [{ code: 'DV031' }],
  });

  const today = new Date().toISOString().slice(0, 10);
  const swap = (who: string, other: string) =>
    call(who, 'PUT', '/_stand_in', { user: user[other], from: today, to: today });
  expect((await swap('ada', 'bob')).statusCode).toBe(200);
  expect((await swap('bob', 'ada')).statusCode).toBe(200);
  expect(first(await step('ada', o, 'approve', { for: user['bob'] })).code).toBe('DV031');
  expect(first(await step('bob', o, 'approve', { for: user['ada'] })).code).toBe('DV031');

  // An agent proposes it; whoever accepts is the one who approves.
  const propose = async (who: string) =>
    (
      (
        await call(who, 'POST', '/_proposals', {
          object: 'purchase_order',
          operation: 'transition',
          id: o.id,
          version: o.version,
          transition: 'approve',
          reason: 'all in order',
        })
      ).json().data as Row
    ).id;
  const idea = await propose('bob-bot');
  const mine = await call('ada', 'POST', `/_proposals/${idea}/approve`);
  expect(mine.statusCode).toBe(422);
  expect(first(mine).code).toBe('DV031');

  // The state and who created it are not fields to write.
  for (const values of [{ status: 'approved' }, { created_by: user['bob'] }]) {
    const r = await call('ada', 'PATCH', `/purchase_order/${o.id}`, {
      ...values,
      version: o.version,
    });
    expect(r.statusCode).toBe(422);
  }
  expect((await get('ada', o.id)).status).toBe('pending_approval');

  expect((await call('bob', 'POST', `/_proposals/${idea}/approve`)).statusCode).toBe(200);
  expect((await get('ada', o.id)).status).toBe('approved');
});
