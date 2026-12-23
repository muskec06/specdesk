// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { applyMigration, createPlatform, sql, testDb, toPhysical, type Db } from '@specdesk/core';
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
  let ended = false;
  const reader = res.body!.getReader();
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) {
          ended = true;
          return;
        }
        text += new TextDecoder().decode(value);
      }
    } catch {
      // aborted
    }
  })();
  return { res, text: () => text, ended: () => ended, close: () => ac.abort() };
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

describe('live tickets for bearer clients (faz-16/04b)', () => {
  const ticket = (who: string, base = urls[0]!) =>
    fetch(`${base}/api/v1/_live/ticket`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token[who]}` },
    }).then(async (r) => ({
      status: r.status,
      cache: r.headers.get('cache-control'),
      body: (await r.json()) as { data: { ticket: string; expires_in: number } },
    }));
  const open = async (t: string, base = urls[0]!) => {
    const ac = new AbortController();
    const res = await fetch(`${base}/api/v1/_live?ticket=${encodeURIComponent(t)}`, {
      signal: ac.signal,
    });
    const out = { status: res.status, body: res.status === 200 ? '' : await res.text() };
    ac.abort();
    return out;
  };

  it('opens the stream on any replica without a header', async () => {
    const t = await ticket('bob');
    expect(t.status).toBe(200);
    expect(t.cache).toBe('no-store');
    expect(t.body.data.expires_in).toBe(60);
    expect(t.body.data.ticket).toMatch(/^sdt_/);
    expect((await open(t.body.data.ticket)).status).toBe(200);
    expect((await open(t.body.data.ticket, urls[1])).status).toBe(200);
  });

  it('refuses a forged, expired or revoked ticket, and elsewhere than /_live', async () => {
    const pf = createPlatform(db);
    const t = (await ticket('ria')).body.data.ticket;
    const forged = t.slice(0, -2) + (t.endsWith('AA') ? 'BB' : 'AA');
    const bad = await open(forged);
    expect(bad.status).toBe(401);
    expect(bad.body).toContain('AU013');
    const [, id] = /^sdt_([^.]+)\./.exec(t)!;
    const expired = await pf.liveTicket(id!, -1);
    expect((await open(expired!)).status).toBe(401);
    expect(await pf.resolveTicket(t, Date.now() + 61_000)).toBeUndefined();
    // Not a token anywhere else.
    const res = await fetch(`${urls[0]}/api/v1/item`, {
      headers: { authorization: `Bearer ${t}` },
    });
    expect(res.status).toBe(401);
    const q = await fetch(`${urls[0]}/api/v1/item?ticket=${encodeURIComponent(t)}`);
    expect(q.status).toBe(401);
    // Revoking the token ends its tickets.
    await pf.revokeToken(id!);
    expect((await open(t)).status).toBe(401);
  });

  it('ends the stream of a person who is deactivated (faz-20/02a)', async () => {
    const rex = await stream('rex', urls[1]!);
    await until(() => rex.text().includes(': connected'));
    const pf = createPlatform(db);
    const u = await pf.findUserByEmail('rex@x.test');
    await db.query(sql`UPDATE sd_core.memberships SET active = false WHERE user_id = ${u!.id}`);
    await until(rex.ended);
  });
});
