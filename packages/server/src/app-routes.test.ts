// SPDX-License-Identifier: AGPL-3.0-or-later
/** Routes an app adds itself (D-420): what the platform does around their functions. */
import {
  applyMigration,
  createIntegrations,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Db,
  type RouteContext,
  type Routes,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

const ROUTES = `
  rooms:
    method: get
    roles: [clerk, guest]
    takes:
      floor: { type: int, min: 0 }
      kinds: { type: multiselect, options: [single, double, suite] }
      free: bool
      near: { type: link, to: room }
      day: { type: date, default: today }
      host: { type: link, to: user }
    gives: { room: { type: link, to: room, required: true }, name: text, price: money }
    many: true
  secret: { method: get, roles: [guest], gives: { price: money } }
  echo:
    method: get
    roles: [clerk]
    takes: { floor: int, kinds: { type: multiselect, options: [single, double] }, free: bool, day: { type: date, default: '2027-01-02' }, at: datetime, part: decimal }
    gives: { floor: int, kinds: { type: multiselect, options: [single, double] }, free: bool, day: date, at: datetime, part: decimal }
  sly: { method: get, roles: [clerk] }
  add:
    method: post
    roles: [clerk, guest]
    takes: { names: text, floor: { type: int, required: true }, how: { type: select, options: [own, full, silent, wrong, throw, fail, extra], default: own } }
    gives: { added: { type: int, required: true } }
  bare: { method: post, roles: [clerk] }
`;
const { model, diagnostics } = loadSpec([
  {
    path: 'app.yaml',
    text: `app: hotel\nroles: [clerk, guest]\ncurrency: EUR\nlanguages: [en, tr]\nroutes:${ROUTES}`,
  },
  {
    path: 'objects/room.yaml',
    text: `object: room
title_field: name
fields:
  name: { type: text, required: true, unique: true }
  floor: int
  price: { type: money, read: [clerk] }
  seen_by: { type: text, readonly: true }
permissions: { clerk: all, guest: [read] }
`,
  },
  {
    path: 'hooks/_routes.ts',
    text: ['rooms', 'secret', 'echo', 'sly', 'add', 'bare']
      .map((n) => `export const ${n} = 1;\n`)
      .join(''),
  },
]);

type Any = Record<string, never> & { name: string; floor: number; names: string; how: string };
const functions: Routes = new Map(
  Object.entries({
    rooms: async (ctx: RouteContext, t: Any) => {
      const { rows } = await ctx.records.list('room', {
        filter: t.floor === null ? {} : { floor: t.floor },
        sort: { field: 'name' },
      });
      return rows.map((r) => ({ room: r.id, name: r['name'], price: r['price'] }));
    },
    secret: async (ctx: RouteContext) => {
      const { rows } = await ctx.fullAccess.list('room', { filter: { name: 'A1' } });
      return { price: rows[0]!['price'] };
    },
    echo: (_ctx: RouteContext, t: object) => t,
    sly: async (ctx: RouteContext) => {
      await ctx.fullAccess.insert('room', { name: 'sly' });
    },
    add: async (ctx: RouteContext, t: Any) => {
      const names = t.names?.split(',') ?? [];
      const into = t.how === 'full' ? ctx.fullAccess : ctx.records;
      for (const name of names) {
        const values = { name, floor: t.floor, ...(t.how === 'full' ? { seen_by: 'x' } : {}) };
        // Without await: it belongs to the route all the same.
        if (t.how === 'silent') void into.insert('room', values);
        else await into.insert('room', values);
      }
      if (t.how === 'wrong') await into.insert('room', { name: 'n', seen_by: 'me' });
      if (t.how === 'throw') throw new Error('password=hunter2');
      if (t.how === 'fail') ctx.fail('names', 'HT001', { en: 'No room', tr: 'Oda yok' });
      if (t.how === 'extra') return { added: 1, secret: 'x' };
      return { added: names.length };
    },
    bare: () => undefined,
  }),
);

describe('routes of the app', () => {
  let db: Db & { close(): Promise<void> };
  let app: FastifyInstance;
  let tenantId: string;
  const token: Record<string, string> = {};
  const id: Record<string, string> = {};
  const log: string[] = [];
  const ask = async (
    who: string,
    method: 'GET' | 'POST',
    path: string,
    body?: object,
    lang = 'en',
  ) => {
    const r = await app.inject({
      method,
      url: `/api/v1/_app/${path}`,
      headers: { authorization: `Bearer ${token[who]}`, 'accept-language': lang },
      ...(body === undefined ? {} : { payload: body }),
    });
    const j = r.json<{
      data?: unknown;
      errors?: { target: string; code: string; message: string }[];
    }>();
    return j.errors
      ? `${r.statusCode} ${j.errors.map((e) => `${e.target} ${e.code} ${e.message}`).join('; ')}`
      : j.data;
  };
  const names = async () =>
    (
      await createRecordService(db, model!).list({ tenantId }, 'room', { sort: { field: 'name' } })
    ).rows
      .map((r) => r['name'])
      .join();

  beforeAll(async () => {
    expect(diagnostics).toEqual([]);
    db = await testDb();
    await applyMigration(db, toPhysical(model!), { model: model! });
    const platform = createPlatform(db);
    tenantId = (await platform.createTenant('Hotel')).id;
    const elsewhere = (await platform.createTenant('Elsewhere')).id;
    for (const [who, roles, tenant] of [
      ['cem', ['clerk'], tenantId],
      ['gus', ['guest'], tenantId],
      ['ada', ['admin'], tenantId],
      ['eve', ['clerk'], elsewhere],
    ] as const) {
      const u = await platform.createUser({ email: `${who}@x.test`, password: 'long-enough-1' });
      await platform.addMember(tenant, u.id, [...roles]);
      id[who] = u.id;
      token[who] = (await platform.issueToken(tenant, u.id, { kind: 'session' })).token;
    }
    const keys = createIntegrations(db);
    for (const [name, more] of [
      ['plain', {}],
      ['limited', { objects: { read: ['room'] } }],
    ] as const)
      token[name] = (await keys.add(tenantId, name, { roles: ['clerk'], ...more } as never)).token;
    token['agent'] = (
      await platform.issueToken(tenantId, id['cem']!, { kind: 'api_key', agent: true })
    ).token;
    const svc = createRecordService(db, model!);
    for (const [name, floor, price] of [
      ['A1', 1, '80.5'],
      ['B1', 2, '120'],
    ] as const)
      id[name] = (await svc.insert({ tenantId }, 'room', { name, floor, price })).id;
    app = await createServer({
      db,
      model: model!,
      routes: functions,
      logLevel: 'error',
      logStream: { write: (l) => void log.push(l) },
    });
  });
  beforeEach(() => void log.splice(0));
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it('a get reads with the rights of who asks', async () => {
    expect(await ask('cem', 'GET', 'rooms?floor=1')).toEqual([
      { room: id['A1'], name: 'A1', price: '80.5000' },
    ]);
    // The price is for clerks: here it is not there, as in the list of rooms.
    expect(await ask('gus', 'GET', 'rooms?floor=1')).toEqual([
      { room: id['A1'], name: 'A1', price: null },
    ]);
    expect(await ask('eve', 'GET', 'rooms')).toEqual([]);
    expect(await ask('gus', 'GET', 'secret')).toEqual({ price: '80.5000' });
  });

  it('values of an address are read by their type', async () => {
    expect(
      await ask(
        'cem',
        'GET',
        'echo?floor=3&kinds=double,single&free=0&at=2027-01-02T10:00%2B03:00&part=0.5',
      ),
    ).toEqual({
      floor: 3,
      kinds: ['single', 'double'],
      free: false,
      day: '2027-01-02',
      at: '2027-01-02T07:00:00.000Z',
      part: '0.5',
    });
    expect(await ask('cem', 'GET', 'echo?floor=')).toMatchObject({ floor: null, kinds: null });
  });

  it('what is wrong is said at once, before the function runs', async () => {
    expect(await ask('cem', 'GET', 'rooms?floor=-1&kinds=tent&day=2027-02-30')).toBe(
      "422 rooms.floor DV004 'floor' is -1, min 0; rooms.kinds DV006 'tent' is not an option of 'kinds' (single|double|suite); rooms.day DV012 'day' is not a valid date: '2027-02-30'",
    );
    expect(await ask('cem', 'GET', 'rooms?flor=1')).toMatch(/^400 flor AP010 unknown parameter/);
    expect(await ask('cem', 'POST', 'add', {})).toBe("422 add.floor DV001 'floor' is required");
    expect(await ask('cem', 'POST', 'add', { floor: 1, flor: 2 })).toMatch(/^422 add\.flor DA002/);
    expect(await ask('cem', 'POST', 'add', [1])).toMatch(/^400 body AP001/);
    expect(await ask('cem', 'POST', 'add?floor=1', { floor: 1 })).toMatch(/^400 floor AP010/);
  });

  it('a link it takes is a record of theirs, a user one of the organisation', async () => {
    expect(await ask('cem', 'GET', `rooms?near=${id['A1']}&host=${id['gus']}`)).toHaveLength(2);
    expect(await ask('eve', 'GET', `rooms?near=${id['A1']}`)).toMatch(/^422 rooms\.near DV010/);
    expect(await ask('cem', 'GET', `rooms?host=${id['eve']}`)).toMatch(/^422 rooms\.host DV010/);
  });

  it('only its roles call it, and keys as far as they go', async () => {
    expect(await ask('cem', 'GET', 'secret')).toBe('403 secret PE001 clerk cannot call secret');
    // Who may not call it is not told what it takes.
    expect(await ask('ada', 'GET', 'rooms?x=1')).toBe('403 rooms PE001 admin cannot call rooms');
    expect(await ask('nobody', 'GET', 'rooms')).toMatch(/^401/);
    expect(await ask('plain', 'GET', 'rooms')).toHaveLength(2);
    expect(await ask('limited', 'GET', 'rooms')).toBe(
      '403 rooms PE002 this key may not call rooms',
    );
    expect(await ask('agent', 'GET', 'rooms')).toHaveLength(2);
    expect(await ask('agent', 'POST', 'add', { floor: 1 })).toMatch(/^403 token AU012/);
  });

  it('a wrong method or name is told as such', async () => {
    expect(await ask('cem', 'GET', 'add?floor=1')).toBe(
      '404 /_app/add AP003 add is asked with POST',
    );
    expect(await ask('cem', 'GET', 'secret2')).toMatch(/AP003 the app has no such route$/);
    expect(await ask('ada', 'GET', 'add')).toMatch(/AP003 the app has no such route$/);
  });

  it('a get writes nothing, whatever its function tries', async () => {
    expect(await ask('cem', 'GET', 'sly')).toBe('500 sly AP501 route sly failed');
    expect(log.join()).toContain(
      "ctx.fullAccess.insert('room'): a route with method: get only reads",
    );
    expect(await names()).toBe('A1,B1');
  });

  it('a post writes all or nothing, with the rights of who asks', async () => {
    expect(await ask('gus', 'POST', 'add', { floor: 3, names: 'G' })).toMatch(/^403 room PE001/);
    expect(await ask('cem', 'POST', 'add', { floor: 3, names: 'C,A1' })).toMatch(/^409|^422/);
    expect(await ask('cem', 'POST', 'add', { floor: 3, names: 'C', how: 'wrong' })).toMatch(
      /^422 room\.seen_by DV009/,
    );
    expect(await names()).toBe('A1,B1');
    expect(await ask('cem', 'POST', 'add', { floor: 3, names: 'C,D' })).toEqual({ added: 2 });
    expect(await ask('cem', 'POST', 'add', { floor: 3, names: 'E', how: 'silent' })).toEqual({
      added: 1,
    });
    // Another name in the code, and more rights.
    expect(await ask('gus', 'POST', 'add', { floor: 3, names: 'F', how: 'full' })).toEqual({
      added: 1,
    });
    expect(await names()).toBe('A1,B1,C,D,E,F');
  });

  it('a refusal comes in their language, a mistake of the code only in the log', async () => {
    const add = (how: string, lang?: string) =>
      ask('cem', 'POST', 'add', { floor: 9, names: 'X', how }, lang);
    expect(await add('fail')).toBe('422 add.names HT001 No room');
    expect(await add('fail', 'tr')).toBe('422 add.names HT001 Oda yok');
    expect(await add('throw')).toBe('500 add AP501 route add failed');
    expect(log.join()).toContain('hunter2');
    log.splice(0);
    expect(await add('extra')).toBe('500 add AP501 route add failed');
    expect(log.join()).toContain("has 'secret', which gives: in app.yaml does not name");
    expect(await names()).not.toContain('X');
  });

  it('one without values, and one whose function is not here', async () => {
    expect(await ask('cem', 'POST', 'bare')).toEqual({});
    const preview = await createServer({ db, model: model! });
    const r = await preview.inject({
      method: 'POST',
      url: '/api/v1/_app/bare',
      headers: { authorization: `Bearer ${token['cem']}` },
    });
    expect([r.statusCode, r.json<{ errors: { code: string }[] }>().errors[0]!.code]).toEqual([
      501,
      'AP011',
    ]);
    await preview.close();
  });

  it('the description has those of the caller, with what they take and give', async () => {
    const doc = async (who: string) =>
      (
        await app.inject({
          url: '/api/v1/openapi.json',
          headers: { authorization: `Bearer ${token[who]}` },
        })
      ).json<{ paths: Record<string, Record<string, any>> }>().paths; // eslint-disable-line @typescript-eslint/no-explicit-any
    const own = (p: object) => Object.keys(p).filter((k) => k.startsWith('/_app/'));
    expect(own(await doc('gus'))).toEqual(['/_app/rooms', '/_app/secret', '/_app/add']);
    const paths = await doc('cem');
    expect(own(paths)).not.toContain('/_app/secret');
    expect(
      paths['/_app/rooms']!['get'].parameters.map((p: { name: string }) => p.name).join(),
    ).toBe('floor,kinds,free,near,day,host');
    expect(
      paths['/_app/add']!['post'].requestBody.content['application/json'].schema,
    ).toMatchObject({
      required: ['floor'],
      properties: { floor: { type: 'integer' } },
    });
  });
});
