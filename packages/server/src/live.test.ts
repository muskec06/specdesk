// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { applyMigration, createPlatform, testDb, toPhysical, type Db } from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

let db: Db;
let model: SpecModel;
const servers: FastifyInstance[] = [];
const urls: string[] = [];
const token: Record<string, string> = {};

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  for (const [who, role] of [
    ['bob', 'buyer'],
    ['ria', 'requester'],
    ['rex', 'requester'],
  ] as const) {
    const u = await pf.createUser({ email: `${who}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    token[who] = (await pf.issueToken(t.id, u.id, { kind: 'session' })).token;
  }
  // Two servers on one database, like two replicas.
  for (let i = 0; i < 2; i++) {
    const app = await createServer({ db, model, liveHeartbeat: 1 });
    urls.push(await app.listen({ port: 0, host: '127.0.0.1' }));
    servers.push(app);
  }
});
afterAll(async () => {
  for (const s of servers) await s.close();
  await db.close();
});

/** Opens the event stream; `text()` is everything received so far. */
async function stream(who: string, base: string) {
  const ac = new AbortController();
  const res = await fetch(`${base}/api/v1/_live`, {
    headers: { authorization: `Bearer ${token[who]}` },
    signal: ac.signal,
  });
  let text = '';
  const reader = res.body!.getReader();
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        text += new TextDecoder().decode(value);
      }
    } catch {
      // aborted
    }
  })();
  return { res, text: () => text, close: () => ac.abort() };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 20));
  expect(check()).toBe(true);
};
const changes = (text: string) =>
  [...text.matchAll(/event: change\ndata: (.+)\n/g)].map(
    (m) => JSON.parse(m[1]!) as Record<string, string>,
  );

describe('live updates over SSE (faz-15/04a)', () => {
  it('streams changes made on another server to those who may read them', async () => {
    const bob = await stream('bob', urls[0]!);
    const ria = await stream('ria', urls[0]!);
    const rex = await stream('rex', urls[0]!);
    expect(bob.res.headers.get('content-type')).toMatch(/^text\/event-stream/);
    await until(() => rex.text().includes(': connected'));

    const post = (who: string, path: string, body: object) =>
      fetch(`${urls[1]}/api/v1${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token[who]}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }).then((r) => r.json() as Promise<{ data: { id: string } }>);
    const item = await post('bob', '/item', { item_code: 'B-1', item_name: 'Bolt' });
    const pr = await post('ria', '/purchase_request', {
      subject: 'Bolts',
      lines: [{ item: item.data.id, qty: 1 }],
    });
    await post('ria', `/purchase_request/${pr.data.id}/_comments`, { body: 'Soon?' });

    await until(() => changes(bob.text()).length === 3);
    expect(changes(bob.text())).toEqual([
      {
        object: 'item',
        id: item.data.id,
        kind: 'record',
        action: 'insert',
        by: expect.any(String),
      },
      {
        object: 'purchase_request',
        id: pr.data.id,
        kind: 'record',
        action: 'insert',
        by: expect.any(String),
      },
      {
        object: 'purchase_request',
        id: pr.data.id,
        kind: 'comment',
        action: 'add',
        by: expect.any(String),
      },
    ]);
    await until(() => changes(ria.text()).length === 3);
    // rex reads only his own requests: he sees the item, not ria's request.
    await until(() => rex.text().includes(': ping'));
    expect(changes(rex.text()).map((c) => c.object)).toEqual(['item']);
    for (const s of [bob, ria, rex]) s.close();
  });

  it('needs a signed-in user', async () => {
    const res = await fetch(`${urls[0]}/api/v1/_live`);
    expect(res.status).toBe(401);
  });
});
