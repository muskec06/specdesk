// SPDX-License-Identifier: AGPL-3.0-or-later
/** A route that asks another server first, and the time limit of a route (D-422). */
import {
  applyMigration,
  AskFault,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type AskContext,
  type AskSender,
  type Db,
  type RouteContext,
  type Routes,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

const names = ['price', 'ask_price', 'order', 'ask_order', 'stuck', 'ask_stuck'];
const { model, diagnostics } = loadSpec([
  {
    path: 'app.yaml',
    text: `app: shop
roles: [clerk]
servers: { maker: { url: 'https://maker.test', headers: { x-key: '\${MAKER_KEY}' } } }
routes:
  price:
    method: get
    roles: [clerk]
    takes: { item: { type: link, to: item, required: true } }
    gives: { name: text, price: decimal }
    ask: ask_price
  order:
    method: post
    roles: [clerk]
    takes: { name: { type: text, required: true }, how: text }
    gives: { name: text }
    ask: ask_order
  stuck: { method: post, roles: [clerk], takes: { how: text }, ask: ask_stuck, timeout: 1s }
`,
  },
  {
    path: 'objects/item.yaml',
    text: 'object: item\ntitle_field: name\nfields: { name: { type: text, unique: true } }\npermissions: { clerk: all }\n',
  },
  { path: 'hooks/_routes.ts', text: names.map((n) => `export const ${n} = 1;\n`).join('') },
]);

type Any = Record<string, never> & { item: string; name: string; how: string | null };
const never = () => new Promise<void>(() => undefined);
let lateWrite: Promise<unknown> = Promise.resolve();
const functions: Routes = new Map(
  Object.entries({
    price: {
      ask: async (ctx: AskContext, t: Any) => {
        const item = await ctx.records.get('item', t.item);
        const [a, b] = await Promise.all([
          ctx.ask<number>('maker', { path: '/net', query: { name: String(item!['name']) } }),
          ctx.ask<number>('maker', { path: '/tax' }),
        ]);
        return a + b;
      },
      run: async (ctx: RouteContext, t: Any, asked: number) => ({
        name: (await ctx.records.get('item', t.item))!['name'],
        price: asked,
      }),
    },
    order: {
      ask: async (ctx: AskContext, t: Any) => {
        if (t.how === 'writes') await ctx.records.insert('item', { name: 'x' });
        if (t.how === 'forgot') void ctx.ask('maker', { path: '/503' });
        else if (t.how === 'caught')
          return ctx.ask('maker', { path: '/503' }).catch((e: AskFault) => `after ${e.status}`);
        else return ctx.ask('maker', { path: '/order', body: { name: t.name } });
      },
      run: async (ctx: RouteContext, t: Any, asked: string) => {
        await ctx.records.insert('item', { name: `${t.name} ${asked}` });
        return { name: `${t.name} ${asked}` };
      },
    },
    stuck: {
      ask: async (ctx: AskContext, t: Any) =>
        t.how === 'ask' ? ctx.ask('maker', { path: '/never' }) : undefined,
      run: async (ctx: RouteContext, t: Any) => {
        await ctx.records.insert('item', { name: 'stuck' });
        if (t.how === 'goes on')
          // After its time it writes again, from a connection that is no longer its own.
          lateWrite = new Promise((r) => setTimeout(r, 1300)).then(() =>
            ctx.records.insert('item', { name: 'after' }),
          );
        await never();
      },
    },
  }),
);

describe('a route that asks another server', () => {
  let db: Db & { close(): Promise<void> };
  let app: FastifyInstance;
  let tenantId: string;
  let token: string;
  let item: string;
  const log: string[] = [];
  let send: AskSender;
  const call = async (method: 'GET' | 'POST', path: string, payload?: object) => {
    const r = await app.inject({
      method,
      url: `/api/v1/_app/${path}`,
      headers: { authorization: `Bearer ${token}` },
      ...(payload ? { payload } : {}),
    });
    const j = r.json<{
      data?: unknown;
      errors?: { target: string; code: string; message: string }[];
    }>();
    return j.errors
      ? `${r.statusCode} ${j.errors.map((e) => `${e.target} ${e.code} ${e.message}`).join('; ')}`
      : j.data;
  };
  const items = async () =>
    (
      await createRecordService(db, model!).list({ tenantId }, 'item', { sort: { field: 'name' } })
    ).rows
      .map((r) => r['name'])
      .join();

  beforeAll(async () => {
    expect(diagnostics).toEqual([]);
    db = await testDb();
    await applyMigration(db, toPhysical(model!), { model: model! });
    const platform = createPlatform(db);
    tenantId = (await platform.createTenant('Shop')).id;
    const u = await platform.createUser({ email: 'cem@x.test', password: 'long-enough-1' });
    await platform.addMember(tenantId, u.id, ['clerk']);
    token = (await platform.issueToken(tenantId, u.id, { kind: 'session' })).token;
    item = (await createRecordService(db, model!).insert({ tenantId }, 'item', { name: 'A' })).id;
    app = await createServer({
      db,
      model: model!,
      routes: functions,
      askSender: (...a) => send(...a),
      logLevel: 'error',
      logStream: { write: (l) => void log.push(l) },
    });
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it('has the answers before its transaction, which waits for nobody', async () => {
    const asked: string[] = [];
    let letGo!: () => void;
    const slow = new Promise<void>((r) => (letGo = r));
    send = async (_s, q) => {
      asked.push(`${q.method} ${q.path} ${q.query.join()}`);
      await slow;
      return q.path === '/net' ? 10 : 2;
    };
    const answer = call('GET', `price?item=${item}`);
    while (asked.length < 2) await new Promise((r) => setTimeout(r, 5));
    // This database has one connection: while the maker thinks, others write.
    await createRecordService(db, model!).insert({ tenantId }, 'item', { name: 'B' });
    letGo();
    expect(await answer).toEqual({ name: 'A', price: '12.000000' });
    expect(asked).toEqual(['GET /net name,A', 'GET /tax ']);
  });

  it('tells who asks what the other server did, and saves nothing', async () => {
    send = (s) => Promise.reject(new AskFault(s.name, 'late', 'after 10000 ms'));
    expect(await call('GET', `price?item=${item}`)).toBe(
      '502 server AP502 maker did not answer in time',
    );
    expect(log.join()).toContain('after 10000 ms');
    send = (s) => Promise.reject(new AskFault(s.name, 'status', undefined, 503));
    // Also when the function forgot to wait for it.
    for (const how of [null, 'forgot'])
      expect(await call('POST', 'order', { name: 'C', how })).toBe(
        '502 server AP502 maker answered 503',
      );
    expect(await items()).toBe('A,B');
    expect(await call('POST', 'order', { name: 'D', how: 'caught' })).toEqual({
      name: 'D after 503',
    });
    expect(await items()).toBe('A,B,D after 503');
  });

  it('what it takes is checked before anybody is asked, and the ask writes nothing', async () => {
    let asked = 0;
    send = () => Promise.resolve(++asked);
    expect(await call('GET', 'price?item=01a2d70a-344f-7000-a4a8-f77dc9b9b991')).toMatch(
      /^422 price\.item DV010/,
    );
    expect(await call('POST', 'order', { name: 'E', how: 'writes' })).toBe(
      '500 order AP501 route order failed',
    );
    expect(log.join()).toContain('the ask of a route only reads');
    expect(asked).toBe(0);
    expect(await items()).toBe('A,B,D after 503');
  });

  it('is stopped after its time, wherever it is, and lets go of the database', async () => {
    const late = '504 stuck AP504 stuck took longer than 1 s and was stopped; nothing was saved';
    send = () => never();
    expect(await call('POST', 'stuck', { how: 'ask' })).toBe(late);
    expect(await call('POST', 'stuck', {})).toBe(late);
    expect(await items()).toBe('A,B,D after 503');
    expect(await call('POST', 'stuck', { how: 'goes on' })).toBe(late);
    await expect(lateWrite).rejects.toThrow('was called after the hook ended');
    expect(await items()).toBe('A,B,D after 503');
  }, 15_000);
});
