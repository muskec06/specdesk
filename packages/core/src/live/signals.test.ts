// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRecordService, type Ctx, type RecordService } from '../data/records.js';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration, toPhysical } from '../index.js';
import { createPlatform } from '../platform/index.js';
import { createSignalHub, SIGNAL_KEYS, type SignalHub, type SignalHubOptions } from './signals.js';

const spec = (more = '') =>
  loadSpec([
    {
      path: 'app.yaml',
      text: `app: plant
roles: [chief, fitter, sensor, guest]
signals:
  temperature: { type: decimal, of: machine, write: [sensor], every: 250ms, stale_after: 1m }
  state: { type: select, options: [on, off], of: machine, read: [chief], write: [sensor] }
  queue: { type: int, read: [chief], write: [sensor] }
${more}`,
    },
    {
      path: 'objects/machine.yaml',
      text: `object: machine
fields: { name: text, hall: text }
permissions:
  chief: all
  fitter: { ops: [read], where: hall=a }
  sensor: [read]
`,
    },
  ]).model!;

let db: Db;
let model: SpecModel;
let records: RecordService;
const org: Record<'a' | 'b', string> = { a: '', b: '' };
const as = (role: string, o: 'a' | 'b' = 'a', more: Partial<Ctx> = {}): Ctx => ({
  tenantId: org[o],
  roles: [role],
  ...more,
});
let m1 = '';
let m2 = '';

beforeAll(async () => {
  db = await testDb();
  model = spec();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  org.a = (await pf.createTenant('A')).id;
  org.b = (await pf.createTenant('B')).id;
  records = createRecordService(db, model);
  m1 = (await records.insert(as('chief'), 'machine', { name: 'one', hall: 'a' })).id;
  m2 = (await records.insert(as('chief'), 'machine', { name: 'two', hall: 'b' })).id;
}, 60_000);
afterAll(() => db.close());

const hubs: SignalHub[] = [];
const hub = (opts: SignalHubOptions = {}, on: Db = db, app = model) => {
  const h = createSignalHub(on, app, records, { batchMs: 20, ...opts });
  hubs.push(h);
  h.start();
  return h;
};
afterEach(async () => {
  for (const h of hubs.splice(0)) await h.close();
});
const until = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 150 && !(await check()); i++) await new Promise((r) => setTimeout(r, 20));
  expect(await check()).toBe(true);
};
const values = async (h: SignalHub, ctx = as('chief')) =>
  (await h.read(ctx)).map(
    (r) => `${r.signal} ${r.key === m1 ? 1 : r.key === m2 ? 2 : r.key} ${String(r.value)}`,
  );
const send = (h: SignalHub, ...v: [signal: string, key: string, value: unknown, at?: string][]) =>
  h.publish(
    as('sensor'),
    v.map(([signal, key, value, at]) => ({ signal, key, value, ...(at ? { at } : {}) })),
  );

describe('values of signals (D-322)', () => {
  it('reach the other processes, also one that starts later, and no table', async () => {
    const size = async () =>
      JSON.stringify(
        await db.query(sql`SELECT relname, n_tup_ins + n_tup_upd AS n FROM pg_stat_all_tables
          WHERE schemaname IN ('sd_core', 'app_plant') ORDER BY 1`),
      );
    const before = await size();
    const [a, b] = [hub(), hub()];
    expect(await send(a, ['temperature', m1, 21.5], ['queue', 'desk 1', 4])).toEqual({
      taken: 2,
      older: 0,
      errors: [],
    });
    const both = ['temperature 1 21.5', 'queue desk 1 4'];
    // Known here at once.
    expect(await values(a)).toEqual(both);
    await until(async () => (await values(b)).length === 2);
    expect(await values(b)).toEqual(both);
    const late = hub();
    await until(async () => (await values(late)).length === 2);
    expect((await late.read(as('chief')))[0]).toMatchObject({ value: 21.5, stale: false });
    expect(await size()).toBe(before);
  });

  it('come back after the listening connection was cut, both ways', async () => {
    // A database whose notifications can be stopped.
    let cut = false;
    let back: () => void = () => undefined;
    const shaky: Db = {
      ...db,
      query: (q) =>
        cut && q.text.includes('pg_notify') ? Promise.reject(new Error('gone')) : db.query(q),
      listen: (channel, on, again) => {
        back = again!;
        return db.listen!(channel, (p) => void (cut || on(p)));
      },
    };
    const [a, b] = [hub(), hub({}, shaky)];
    await send(a, ['queue', 'x', 1]);
    await until(async () => (await values(b)).length === 1);
    cut = true;
    await send(a, ['queue', 'x', 2]);
    await send(b, ['queue', 'y', 7]);
    await new Promise((r) => setTimeout(r, 100));
    expect(await values(b)).toEqual(['queue x 1', 'queue y 7']);
    expect(await values(a)).toEqual(['queue x 2']);
    cut = false;
    back();
    for (const h of [a, b])
      await until(async () => (await values(h)).join() === 'queue x 2,queue y 7');
  });

  it('are the newest: an older time never replaces a newer one', async () => {
    let t = Date.parse('2026-05-01T10:00:00Z');
    const h = hub({ now: () => t });
    await send(h, ['queue', 'x', 1, '2026-05-01T09:59:30Z']);
    expect(await send(h, ['queue', 'x', 2, '2026-05-01T09:59:00Z'])).toMatchObject({
      taken: 0,
      older: 1,
    });
    // In one request the last one counts.
    await send(h, ['queue', 'y', 1], ['queue', 'y', 2], ['queue', 'y', 1]);
    expect(await values(h)).toEqual(['queue x 1', 'queue y 1']);
    t += 40_000;
    expect(await h.read(as('chief'), { keys: ['x'] })).toEqual([
      {
        signal: 'queue',
        key: 'x',
        value: 1,
        at: '2026-05-01T09:59:30.000Z',
        age: 70_000,
        stale: true,
      },
    ]);
  });

  it('are told at most once in `every`, the last one always', async () => {
    const told: string[] = [];
    const end = await db.listen!(
      'specdesk_signals',
      (p) => void (p.includes('"v"') && told.push(p)),
    );
    const [a, b] = [hub(), hub()];
    for (let i = 1; i <= 20; i++) {
      await send(a, ['temperature', m1, i]);
      await new Promise((r) => setTimeout(r, 10));
    }
    await until(async () => (await values(b)).join() === 'temperature 1 20');
    await end();
    expect(told.length).toBeLessThanOrEqual(4);
  });

  it('belong to an organisation and to those who may read them', async () => {
    const h = hub();
    await send(
      h,
      ['temperature', m1, 1],
      ['temperature', m2, 2],
      ['state', m1, 'on'],
      ['queue', 'x', 3],
    );
    expect(await values(h)).toHaveLength(4);
    // Row rules hold; `state` and `queue` are for the chief.
    expect(await values(h, as('fitter'))).toEqual(['temperature 1 1']);
    expect(await values(h, as('guest'))).toEqual([]);
    expect(await values(h, as('chief', 'b'))).toEqual([]);
    // A key limited to objects, here to none of these.
    expect(await values(h, as('chief', 'a', { limits: { read: ['machine'] } }))).toHaveLength(3);
    expect(await values(h, as('chief', 'a', { limits: { read: [] } }))).toEqual([]);
    await records.remove(as('chief'), 'machine', m2);
    expect(await values(h)).toEqual(['temperature 1 1', 'state 1 on', 'queue x 3']);
    await records.restore(as('chief'), 'machine', m2);
  });

  it('name what is wrong with each, and take the others', async () => {
    const h = hub();
    const other = '01890000-0000-7000-8000-000000000001';
    const r = await h.publish(as('sensor'), [
      { signal: 'queue', key: 'x', value: 1.5 },
      { signal: 'queue', key: 'x', value: 1 },
      { signal: 'tempo', key: 'x', value: 1 },
      { signal: 'temperature', key: other, value: 1 },
      { signal: 'temperature', key: 'one', value: 1 },
      { signal: 'queue', key: ' ', value: 1 },
      { signal: 'queue', key: 'x', value: 1, at: 'today' },
      { signal: 'queue', key: 'x', value: 1, at: '2999-01-01T00:00:00Z' },
      { signal: 'state', key: m1, value: 'broken' },
      { signal: 'queue', key: 'x', value: 1, unit: 'C' },
      null,
    ]);
    expect(r.taken).toBe(1);
    expect(r.errors.map((e) => `${e.target} ${e.message}`)).toEqual([
      'values[0].value queue must be a whole number',
      "values[2].signal no signal 'tempo' you may write; temperature, state, queue",
      'values[3].key no machine with this id that you may read',
      'values[4].key no machine with this id that you may read',
      'values[5].key the key must be a text of 1 to 200 characters',
      "values[6].at 'at' must be a time with its zone, like 2026-12-28T10:00:00Z",
      "values[7].at 'at' lies in the future: look at the clock of the source",
      'values[8].value state must be one of on, off',
      "values[9] unknown key 'unit'; signal, key, value, at",
      'values[10].signal no signal you may write; temperature, state, queue',
    ]);
    // Who may only read one learns nothing by trying.
    const no = await h.publish(as('chief'), [
      { signal: 'queue', key: 'x', value: 1 },
      { signal: 'nothing', key: 'x', value: 1 },
    ]);
    expect(no.errors.map((e) => e.message)).toEqual([
      "no signal 'queue' you may write",
      "no signal 'nothing' you may write",
    ]);
    // A key that may only read, or write other objects, sends nothing.
    for (const limits of [{ read: ['machine'] }, { write: ['order'] }])
      expect(
        await h.publish(as('sensor', 'a', { limits }), [
          { signal: 'temperature', key: m1, value: 1 },
        ]),
      ).toMatchObject({ taken: 0, errors: [{ code: 'DA023' }] });
  });

  it('do not fill the memory: stale ones make room, fresh ones stay', async () => {
    let t = Date.now();
    const h = hub({ now: () => t });
    const some = (from: number, n: number) =>
      send(
        h,
        ...Array.from({ length: n }, (_, i): [string, string, number] => [
          'queue',
          `k${from + i}`,
          1,
        ]),
      );
    for (let i = 0; i < SIGNAL_KEYS; i += 1000) await some(i, 1000);
    const no = await some(SIGNAL_KEYS, 2);
    expect(no).toMatchObject({ taken: 0 });
    expect(no.errors[0]!.message).toBe('the organisation has 5000 keys already, all of them fresh');
    // Known keys go on, other organisations too.
    expect((await some(0, 1)).taken).toBe(1);
    t += 120_000;
    expect((await some(SIGNAL_KEYS, 2)).taken).toBe(2);
    expect((await values(h)).length).toBeLessThanOrEqual(SIGNAL_KEYS);
  });

  it('without a time stay near now, however many come (D-334)', async () => {
    const start = Date.parse('2027-01-01T00:00:00Z');
    let t = start;
    const h = hub({ now: () => t });
    for (let i = 0; i < 70; i++)
      await send(
        h,
        ...Array.from(
          { length: 1000 },
          (_, k) => ['queue', 'x', i * 1000 + k] as [string, string, number],
        ),
      );
    const [v] = await h.read(as('chief'));
    expect(Date.parse(v!.at)).toBeLessThanOrEqual(start + 60_000);
    // The last one counts, also at the limit.
    expect(v!.value).toBe(69_999);
    await send(h, ['queue', 'x', 5]);
    expect((await h.read(as('chief')))[0]!.value).toBe(5);
    // A source with a clock is heard again a minute later, not hours.
    t += 61_000;
    const r = await h.publish(as('sensor'), [
      { signal: 'queue', key: 'x', value: 1, at: new Date(t).toISOString() },
    ]);
    expect(r.taken).toBe(1);
  });

  it('are told in parts when asked to', async () => {
    const h = hub();
    await send(h, ['queue', 'a', 1], ['queue', 'b', 2], ['queue', 'c', 3]);
    const f = h.follow(as('chief'), [{ signal: 'queue' }], () => undefined);
    const take = async () => {
      const { values: v, more } = await f.take(2);
      return [v.map((x) => x.value), more];
    };
    expect(await take()).toEqual([[1, 2], true]);
    await send(h, ['queue', 'a', 4]);
    expect(await take()).toEqual([[3, 4], false]);
    f.stop();
  });

  it('are followed: what is new of what was asked for, by the rights of now', async () => {
    const h = hub();
    await send(h, ['temperature', m1, 1], ['temperature', m2, 2], ['queue', 'x', 3]);
    let woken = 0;
    const f = h.follow(
      as('fitter'),
      [{ signal: 'temperature' }, { signal: 'queue' }],
      () => woken++,
    );
    const take = async () => {
      const { values: v, gone } = await f.take();
      return [v.map((x) => `${x.key === m1 ? 1 : 2} ${String(x.value)}`), gone.length];
    };
    expect(await take()).toEqual([['1 1'], 0]);
    await send(h, ['temperature', m1, 4], ['temperature', m1, 5], ['temperature', m2, 6]);
    expect(woken).toBe(2);
    // Of a key only the newest.
    expect(await take()).toEqual([['1 5'], 0]);
    expect(await take()).toEqual([[], 0]);
    // The machines change halls.
    const move = async (id: string, hall: string) => {
      const doc = (await records.get(as('chief'), 'machine', id))!;
      await records.update(as('chief'), 'machine', id, { hall, version: Number(doc.version) });
    };
    await move(m1, 'b');
    await move(m2, 'a');
    await f.refresh(as('fitter'));
    expect(await take()).toEqual([['2 6'], 1]);
    await f.refresh(as('guest'));
    expect(await take()).toEqual([[], 1]);
    await move(m1, 'a');
    await move(m2, 'b');
    f.stop();
    await send(h, ['temperature', m1, 9]);
    expect(await take()).toEqual([[], 0]);
  });

  it('are not shaken by what others put on the channel', async () => {
    const h = hub();
    await send(h, ['queue', 'x', 1]);
    await until(async () => (await values(h)).length === 1);
    const say = (m: unknown) =>
      db.query(
        sql`SELECT pg_notify('specdesk_signals', ${typeof m === 'string' ? m : JSON.stringify(m)})`,
      );
    const at = Date.now() + 5;
    for (const m of [
      'no json',
      'null',
      '[]',
      { a: 'plant' },
      { a: 'plant', t: org.a, v: 'x' },
      { a: 'other', t: org.a, v: [['queue', 'x', 9, at]] },
      {
        a: 'plant',
        t: org.a,
        v: [null, [], ['queue', 'x', 'nine', at], ['queue', 'x', 9, 'soon'], ['later', 'x', 9, at]],
      },
      { a: 'plant', t: org.a, v: [['queue', 'z', 5, at]] },
    ])
      await say(m);
    await until(async () => (await values(h)).join() === 'queue x 1,queue z 5');
  });
});
