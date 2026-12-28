// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  applyMigration,
  createIntegrations,
  createPlatform,
  sql,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import { createServer } from './app.js';
import { eventWriter, parseWatch, STREAMS } from './live.js';

const model = loadSpec([
  {
    path: 'app.yaml',
    text: `app: plant
roles: [chief, sensor, guest]
signals:
  temperature: { type: decimal, of: machine, read: [chief], write: [sensor] }
  queue: { type: int, read: [chief], write: [sensor] }
`,
  },
  {
    path: 'objects/machine.yaml',
    text: 'object: machine\nfields: { name: text }\npermissions: { chief: all, sensor: [read] }\n',
  },
]).model!;

let db: Db;
let a: FastifyInstance;
let b: FastifyInstance;
const token: Record<string, string> = {};
let machine = '';
let base = '';
let tenantId = '';

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('Plant');
  tenantId = t.id;
  for (const role of ['chief', 'guest', 'sensor']) {
    const u = await pf.createUser({ email: `${role}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    const kind =
      role === 'sensor' ? { kind: 'api_key' as const, agent: true } : { kind: 'session' as const };
    token[role === 'sensor' ? 'agent' : role] = (await pf.issueToken(t.id, u.id, kind)).token;
  }
  const keys = createIntegrations(db);
  token['sensor'] = (await keys.add(t.id, 'plc', { roles: ['sensor'] })).token;
  token['slow'] = (await keys.add(t.id, 'slow', { roles: ['sensor'], rate: 1 })).token;
  a = await createServer({ db, model, liveHeartbeat: 1 });
  base = await a.listen({ port: 0, host: '127.0.0.1' });
  b = await createServer({ db, model });
  machine = (await call(a, 'chief', 'POST', '/machine', { name: 'Press' })).body.data.id;
}, 60_000);
afterAll(async () => {
  await a.close();
  await b.close();
  await db.close();
});

const call = async (
  app: FastifyInstance,
  who: string,
  method: 'GET' | 'POST',
  url: string,
  payload?: object,
) => {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token[who] ?? 'none'}` },
    ...(payload ? { payload } : {}),
  });
  return { status: r.statusCode, body: r.json() };
};
const send = (who: string, ...values: unknown[]) => call(a, who, 'POST', '/_signals', { values });

describe('signals over the API (D-322)', () => {
  it('a value sent to one server is told by the other, with its age', async () => {
    const r = await send(
      'sensor',
      { signal: 'temperature', key: machine, value: 21.5 },
      { signal: 'queue', key: 'a,b', value: 4 },
      { signal: 'queue', key: 'c', value: 'four' },
    );
    expect(r).toEqual({
      status: 200,
      body: {
        data: { taken: 2, older: 0 },
        errors: [
          { target: 'values[2].value', code: 'DA023', message: 'queue must be a whole number' },
        ],
      },
    });
    let got = await call(b, 'chief', 'GET', '/_signals');
    for (let i = 0; i < 100 && got.body.data.length < 2; i++) {
      await new Promise((done) => setTimeout(done, 20));
      got = await call(b, 'chief', 'GET', '/_signals');
    }
    expect(got.body.data[0]).toEqual({
      signal: 'temperature',
      key: machine,
      value: 21.5,
      at: expect.stringMatching(/Z$/),
      age: expect.any(Number),
      stale: false,
    });
    const keys = async (q: string) =>
      (await call(a, 'chief', 'GET', `/_signals?${q}`)).body.data.map(
        (x: { key: string }) => x.key,
      );
    expect(await keys('signal=queue')).toEqual(['a,b']);
    expect(await keys(`key=${machine}&key=${encodeURIComponent('a,b')}`)).toEqual([machine, 'a,b']);
    expect(await keys('signal=nothing')).toEqual([]);
  });

  it('nothing for those without the right', async () => {
    expect((await call(a, 'guest', 'GET', '/_signals')).body).toEqual({ data: [] });
    // Not even what it sends.
    expect((await call(a, 'sensor', 'GET', '/_signals')).body).toEqual({ data: [] });
    expect((await call(a, 'nobody', 'GET', '/_signals')).status).toBe(401);
    const no = await send('chief', { signal: 'queue', key: 'x', value: 1 });
    expect(no.status).toBe(422);
    expect(no.body.errors[0].message).toBe("no signal 'queue' you may write");
    expect((await send('agent', { signal: 'queue', key: 'x', value: 1 })).body.errors[0].code).toBe(
      'AU012',
    );
  });

  it('keeps the limits', async () => {
    const one = { signal: 'queue', key: 'x', value: 1 };
    expect((await send('slow', one)).status).toBe(200);
    expect((await send('slow', one)).body.errors[0].code).toBe('AU007');
    const many = await send('sensor', ...Array.from({ length: 1001 }, () => one));
    expect(many.status).toBe(400);
    expect(many.body.errors[0].message).toBe('1001 values at once; at most 1000');
    expect(
      (await call(a, 'sensor', 'POST', '/_signals', { value: 1 })).body.errors[0],
    ).toMatchObject({ target: 'values', code: 'AP001' });
    expect(await send('sensor')).toMatchObject({ status: 200, body: { data: { taken: 0 } } });
  });

  it('is in the API description of an app with signals', async () => {
    const doc = (await call(a, 'sensor', 'GET', '/openapi.json')).body;
    expect(Object.keys(doc.paths)).toContain('/_signals');
  });
});

type News = {
  all?: true;
  more?: true;
  values: { signal: string; key: string; value: unknown }[];
  gone?: { signal: string; key: string }[];
};
/** Follows `/_live`; `hold` stops reading, as a client on a bad line does. */
function follow(who: string, watch?: string) {
  let text = '';
  let bytes = 0;
  let status = 0;
  let ended = false;
  let res: http.IncomingMessage | undefined;
  const req = http.get(
    `${base}/api/v1/_live${watch === undefined ? '' : `?watch=${watch}`}`,
    { headers: { authorization: `Bearer ${token[who]}` }, agent: false },
    (r) => {
      res = r;
      status = r.statusCode!;
      r.on('data', (d: Buffer) => {
        bytes += d.length;
        text += d.toString();
      });
      r.on('end', () => (ended = true));
      r.on('error', () => undefined);
    },
  );
  req.on('error', () => undefined);
  const news = () =>
    [...text.matchAll(/event: signal\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]!) as News);
  return {
    news,
    text: () => text,
    bytes: () => bytes,
    status: () => status,
    ended: () => ended,
    hold: () => void res!.pause(),
    go: () => void res!.resume(),
    close: () => void req.destroy(),
    /** The newest of each key. */
    now: () => {
      const m = new Map<string, unknown>();
      for (const n of news()) {
        for (const v of n.values) m.set(`${v.signal} ${v.key}`, v.value);
        for (const g of n.gone ?? []) m.delete(`${g.signal} ${g.key}`);
      }
      return m;
    },
  };
}
const until = async (check: () => boolean, ms = 8000) => {
  for (const end = Date.now() + ms; !check() && Date.now() < end;)
    await new Promise((done) => setTimeout(done, 20));
  expect(check()).toBe(true);
};

describe('GET /_live?watch= (faz-33/03)', () => {
  it('reads what is asked for', () => {
    expect(parseWatch('a,b:x:y%2C1,')).toEqual([
      { signal: 'a' },
      { signal: 'b', key: 'x' },
      { signal: 'b', key: 'y,1' },
    ]);
    expect(() => parseWatch('a:%E0')).toThrow(/not an encoded key/);
    expect(() => parseWatch(`a:${Array.from({ length: 201 }, () => 'k').join(':')}`)).toThrow(
      /201 entries; at most 200/,
    );
  });

  it('tells the newest first, then what is new, and only what was asked for', async () => {
    await send(
      'sensor',
      { signal: 'queue', key: 'w1', value: 1 },
      { signal: 'queue', key: 'w,2', value: 2 },
      { signal: 'temperature', key: machine, value: 20 },
    );
    const some = follow('chief', 'queue:w1:w%252C2,nothing');
    const all = follow('chief', 'temperature');
    const guest = follow('guest', 'queue,temperature');
    const plain = follow('chief');
    await until(() => [some, all, guest].every((f) => f.news().length === 1));
    expect(some.news()[0]).toMatchObject({ all: true, values: [{ value: 1 }, { value: 2 }] });
    expect(guest.news()).toEqual([{ all: true, values: [] }]);
    await send(
      'sensor',
      { signal: 'queue', key: 'w1', value: 5 },
      { signal: 'queue', key: 'w3', value: 6 },
      { signal: 'temperature', key: machine, value: 21 },
    );
    await until(() => some.news().length === 2 && all.news().length === 2);
    expect(some.news()[1]!.values).toEqual([expect.objectContaining({ key: 'w1', value: 5 })]);
    expect(guest.news()).toHaveLength(1);
    expect(plain.text()).not.toContain('event: signal');
    for (const f of [some, all, guest, plain]) f.close();
    const bad = follow('chief', 'queue:%25E0');
    await until(() => bad.status() === 400);
  });

  it('tells much in parts, and says when it has told all (D-334)', async () => {
    const values = Array.from({ length: 1000 }, (_, k) => ({
      signal: 'queue',
      key: `part ${k}`,
      value: k,
    }));
    await send('sensor', ...values);
    await send('sensor', { signal: 'queue', key: 'part x', value: 1 });
    const f = follow('chief', 'queue');
    await until(() => f.news().some((n) => !n.more));
    const news = f.news();
    expect(news.length).toBeGreaterThan(2);
    expect(news.map((n) => n.all === true)).toEqual(news.map((_, i) => i === 0));
    expect(news.map((n) => n.more === true)).toEqual(news.map((_, i) => i < news.length - 1));
    expect(news.every((n) => n.values.length <= 500)).toBe(true);
    expect([...f.now().keys()].filter((k) => k.startsWith('queue part ')).length).toBe(1001);
    f.close();
  });

  it('opens so many streams for one person and no more, and takes them back', async () => {
    const many = Array.from({ length: STREAMS.person }, () => follow('guest'));
    await until(() => many.every((f) => f.status() === 200));
    const no = await fetch(`${base}/api/v1/_live`, {
      headers: { authorization: `Bearer ${token['guest']}` },
    });
    expect(no.status).toBe(429);
    expect(await no.json()).toMatchObject({ errors: [{ code: 'AU007', target: '_live' }] });
    // Others are not in their way.
    const other = follow('chief');
    await until(() => other.status() === 200);
    for (const f of [...many, other]) f.close();
    let again = follow('guest');
    await until(() => {
      if (again.status() === 429) again = follow('guest');
      return again.status() === 200;
    });
    again.close();
  });

  it('counts a stream opened with a ticket as a request of its key', async () => {
    const { token: key } = await createIntegrations(db).add(tenantId, 'slow-stream', {
      roles: ['chief'],
      rate: 2,
    });
    const { data } = (await (
      await fetch(`${base}/api/v1/_live/ticket`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}` },
      })
    ).json()) as { data: { ticket: string } };
    const open = async () => {
      const stop = new AbortController();
      const r = await fetch(`${base}/api/v1/_live?ticket=${encodeURIComponent(data.ticket)}`, {
        signal: stop.signal,
      });
      stop.abort();
      return r.status;
    };
    const got = [await open(), await open(), await open()];
    expect(got[0]).toBe(200);
    expect(got).toContain(429);
  });

  it('a client that does not read gets the newest values later, not all of them', async () => {
    const f = follow('chief', 'queue');
    await until(() => f.news().some((n) => !n.more));
    f.hold();
    const before = f.bytes();
    const rounds = 100;
    let sent = 0;
    for (let i = 1; i <= rounds; i++) {
      const values = Array.from({ length: 1000 }, (_, k) => ({
        signal: 'queue',
        key: `slow-${k}`.padEnd(200, '-'),
        value: i,
      }));
      sent += JSON.stringify(values).length;
      await a.inject({
        method: 'POST',
        url: '/api/v1/_signals',
        headers: { authorization: `Bearer ${token['sensor']}` },
        payload: { values },
      });
      await new Promise((done) => setTimeout(done, 50));
    }
    f.go();
    await until(() => {
      const now = [...f.now()].filter(([k]) => k.startsWith('queue slow-'));
      return now.length === 1000 && now.every(([, v]) => v === rounds);
    });
    // What waited in the server and on the way was little of it.
    expect(f.bytes() - before).toBeLessThan(sent / 3);
    f.close();
  }, 60_000);

  it('a role taken away ends the values within a heartbeat, signing out the stream', async () => {
    const f = follow('chief', 'queue:w1,temperature');
    await until(() => f.now().has('queue w1'));
    const roles = (r: string) =>
      db.query(sql`UPDATE sd_core.memberships SET roles = ARRAY[${r}]::text[] WHERE user_id =
        (SELECT id FROM sd_core.users WHERE email = 'chief@x.test')`);
    await roles('guest');
    await until(() => f.now().size === 0, 3000);
    await send('sensor', { signal: 'queue', key: 'w1', value: 8 });
    await new Promise((done) => setTimeout(done, 400));
    expect(f.now().size).toBe(0);
    await roles('chief');
    await until(() => f.now().get('queue w1') === 8, 3000);
    await db.query(sql`UPDATE sd_core.memberships SET active = false WHERE user_id =
      (SELECT id FROM sd_core.users WHERE email = 'chief@x.test')`);
    await until(f.ended, 3000);
  });
});

describe('changes for a client that does not read', () => {
  it('wait once each, and past a limit the stream ends', () => {
    const written: string[] = [];
    let drain = () => undefined as unknown;
    const raw = {
      writableNeedDrain: false,
      write: (s: string) => written.push(s),
      on: (_: string, fn: () => void) => void (drain = fn),
    };
    let ended = 0;
    let idle = 0;
    const out = eventWriter(
      raw as unknown as http.ServerResponse,
      () => idle++,
      () => ended++,
    );
    out.change('a');
    raw.writableNeedDrain = true;
    for (const x of ['b', 'c', 'b']) out.change(x);
    out.ping();
    expect(written).toEqual(['id: 1\nevent: change\ndata: a\n\n']);
    raw.writableNeedDrain = false;
    drain();
    expect(written.slice(1).map((x) => /data: (.*)/.exec(x)![1])).toEqual(['b', 'c']);
    expect([idle, ended]).toEqual([1, 0]);
    raw.writableNeedDrain = true;
    for (let i = 0; i <= 500; i++) out.change(`${i}`);
    expect(ended).toBe(1);
    for (let i = 0; i < 12; i++) out.ping();
    expect(ended).toBe(2);
  });
});
