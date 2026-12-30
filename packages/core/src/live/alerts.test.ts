// SPDX-License-Identifier: AGPL-3.0-or-later
/** Who is told of a live value, and how often (faz-34/06, D-340). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createRecordService, type RecordService } from '../data/records.js';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration, toPhysical } from '../index.js';
import { createPlatform } from '../platform/index.js';
import { createSignalAlerts, type SignalAlerts } from './alerts.js';
import { createSignalHub, type SignalHub } from './signals.js';
import { createSignalSilence } from './silence.js';

const { model: loaded, diagnostics } = loadSpec([
  {
    path: 'app.yaml',
    text: `app: plant
roles: [chief, fitter, sensor]
signals:
  heat:
    type: decimal
    of: machine
    write: [sensor]
    stale_after: 1m
    alerts:
      - { when: '>80', for: 1m, back: 5, to: [chief, keeper] }
      - { silent: 5m, to: fitter }
  queue: { type: int, read: [chief], write: [sensor], alerts: [{ when: '>= 9', for: 10s, to: chief }] }
  mode: { type: select, options: [on, off], of: machine, write: [sensor], alerts: [{ when: off, for: 10s, to: chief }] }
  load: { type: int, of: machine, write: [sensor], alerts: [{ when: '>most', for: 10s, back: 5, to: [chief, keeper] }] }
`,
  },
  {
    path: 'objects/machine.yaml',
    text: `object: machine
fields: { name: text, hall: text, most: { type: decimal, read: [chief] }, keeper: { type: link, to: user } }
permissions:
  chief: all
  fitter: { ops: [read], where: hall=a }
  sensor: [read]
`,
  },
]);
const model: SpecModel = loaded!;

let db: Db;
let records: RecordService;
let tenant = '';
const m: string[] = [];
const START = Date.UTC(2027, 4, 20, 9);
let t = START;
const now = () => t;

interface Server {
  hub: SignalHub;
  alerts: SignalAlerts;
}
const servers: Server[] = [];
/** A server as `serve` runs one, without its clock. */
const server = (on: Db = db): Server => {
  const alerts = createSignalAlerts(on, model, {
    now,
    say: (_tx, { signal, alert, hits, over }) =>
      `${over ? 'over ' : ''}${signal.name} ${alert.when ?? 'silent'}: ${hits
        .map(
          (h) =>
            `${m.includes(h.key) ? m.indexOf(h.key) : h.key}=${h.value}${h.limit === undefined ? '' : ` of ${h.limit}`}`,
        )
        .join(' ')}`,
  });
  const hub = createSignalHub(on, model, records, { batchMs: 5, now, onValue: alerts.heard });
  hub.start();
  const s = { hub, alerts };
  servers.push(s);
  return s;
};

beforeAll(async () => {
  expect(diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  tenant = (await pf.createTenant('A')).id;
  const ids: Record<string, string> = {};
  for (const [name, role] of [
    ['ann', 'chief'],
    ['bob', 'fitter'],
    ['kim', 'fitter'],
    ['plc', 'sensor'],
  ] as const) {
    ids[name] = (await pf.createUser({ email: `${name}@x.test` })).id;
    await pf.addMember(tenant, ids[name], [role]);
  }
  records = createRecordService(db, model);
  for (const [name, hall, keeper] of [
    ['one', 'a', ids['bob']],
    ['two', 'b', ids['kim']],
    ['three', 'a', null],
  ])
    m.push((await records.insert({ tenantId: tenant }, 'machine', { name, hall, keeper })).id);
}, 60_000);
afterAll(() => db.close());
beforeEach(async () => {
  for (const s of servers.splice(0)) {
    await s.hub.close();
    await s.alerts.close();
  }
  await db.query(sql`DELETE FROM sd_core.signal_alerts`);
  await db.query(sql`DELETE FROM sd_core.signal_notices`);
  await db.query(sql`DELETE FROM sd_core.notifications`);
  t += 86_400_000;
});

const send = (s: Server, signal: string, ...v: [key: string, value: number][]) =>
  s.hub.publish(
    { tenantId: tenant },
    v.map(([key, value]) => ({ signal, key, value })),
  );
/** Who was told what since the last call. */
const told = async () => {
  const rows = await db.query<{ who: string; title: string; link: string | null }>(
    sql`WITH n AS (DELETE FROM sd_core.notifications RETURNING *)
      SELECT split_part(u.email, '@', 1) AS who, n.title, n.link FROM n
      JOIN sd_core.users u ON u.id = n.user_id ORDER BY 1, 2`,
  );
  return rows.map((r) => `${r.who}: ${r.title}`);
};
/** Values every ten seconds for that long, looked at after each. */
const run = async (on: Server[], seconds: number, ...v: [string, number][]) => {
  for (let i = 0; i < seconds; i += 10) {
    await send(on[0]!, 'heat', ...v);
    t += 10_000;
    for (const s of on) await s.alerts.look(s.hub);
  }
};

it('is told once when it lasts, and once when it is over', async () => {
  const s = server();
  await run([s], 50, [m[0]!, 90]);
  expect(await told()).toEqual([]);
  await run([s], 300, [m[0]!, 90]);
  // The chief by role; bob as the keeper of this machine.
  expect(await told()).toEqual(['ann: heat >80: 0=90', 'bob: heat >80: 0=90']);
  // Under the limit, but not by five.
  await run([s], 120, [m[0]!, 78]);
  expect(await told()).toEqual([]);
  await run([s], 120, [m[0]!, 70]);
  expect(await told()).toEqual(['ann: over heat >80: 0=70', 'bob: over heat >80: 0=70']);
  await run([s], 120, [m[0]!, 81]);
  expect(await told()).toHaveLength(2);
});

it('is judged by the limit of each record (D-344)', async () => {
  const most = async (i: number, value: number | null) => {
    const { version } = (await records.get({ tenantId: tenant }, 'machine', m[i]!))!;
    await records.update({ tenantId: tenant }, 'machine', m[i]!, { most: value, version });
  };
  await most(0, 50);
  await most(1, 80.5);
  const s = server();
  const load = async (seconds: number, value: number, on = s) => {
    for (let i = 0; i < seconds; i += 5) {
      await send(on, 'load', ...m.map((key): [string, number] => [key, value]));
      t += 5000;
      await on.alerts.look(on.hub);
    }
    return told();
  };
  // The third has none. Bob keeps the first machine and may not read its limit; Kim may not see the second.
  expect(await load(30, 60)).toEqual(['ann: load >most: 0=60 of 50', 'bob: load >most: 0=60']);
  expect(await load(30, 90)).toEqual(['ann: load >most: 1=90 of 80.5']);
  // Back by five of its own limit: 46 is not, 77 of the second neither.
  expect(await load(30, 77)).toEqual([]);
  // A limit somebody changes counts within half a minute, a restart in between or not.
  await most(1, 100);
  expect(await load(60, 77)).toEqual(['ann: over load >most: 1=77 of 100']);
  await most(0, null);
  const again = server();
  expect(await load(60, 77, again)).toEqual([
    'ann: over load >most: 0=77',
    'bob: over load >most: 0=77',
  ]);
  // Taken away: no limit, nothing to tell.
  expect(await load(30, 1000, again)).toEqual(['ann: load >most: 1=1000 of 100']);
  await load(30, 1, again);
});

it('is told of a choice, but not while somebody silenced the machine (D-345)', async () => {
  const s = server();
  const mode = async (seconds: number, value: string, ...keys: string[]) => {
    for (let i = 0; i < seconds; i += 5) {
      await s.hub.publish(
        { tenantId: tenant },
        keys.map((key) => ({ signal: 'mode', key, value })),
      );
      t += 5000;
      await s.alerts.look(s.hub);
    }
    return told();
  };
  const silence = createSignalSilence(db, model, () => new Date(t));
  const people = await db.query<{ id: string; who: string }>(
    sql`SELECT id, split_part(email, '@', 1) AS who FROM sd_core.users`,
  );
  const as = (who: string, ...roles: string[]) => ({
    tenantId: tenant,
    userId: people.find((p) => p.who === who)!.id,
    roles,
  });
  const [ann, bob, kim] = [as('ann', 'chief'), as('bob', 'fitter'), as('kim', 'fitter')];
  const [one, two] = [m[0]!, m[1]!];
  const until = (await silence.set(ann, 'machine', one, 1)).muted_until;
  // Bob is told of the first machine as its keeper; Kim of none there, and does not see the second.
  expect(await silence.get(bob, 'machine', one)).toMatchObject({
    muted_until: until,
    muted_by: { email: 'ann@x.test' },
    told: true,
  });
  expect(await silence.get(as('plc', 'sensor'), 'machine', one)).toMatchObject({ told: false });
  await expect(silence.get(kim, 'machine', two)).rejects.toThrow('DA003');
  await expect(silence.set(as('plc', 'sensor'), 'machine', one, 1)).rejects.toThrow('PL052');
  await expect(silence.set(bob, 'machine', two, 1)).rejects.toThrow('DA003');
  await expect(silence.set(ann, 'machine', one, 721)).rejects.toThrow('PL051');

  expect(await mode(60, 'off', one, two)).toEqual(['ann: mode off: 1=off']);
  // An hour later the first still stands: now she is told.
  t += 3_560_000;
  expect(await mode(60, 'off', one, two)).toEqual(['ann: mode off: 0=off']);
  // It ends in a silence: no word, and a new one after it is told.
  await silence.set(ann, 'machine', one, 1);
  expect(await mode(60, 'on', one, two)).toEqual(['ann: over mode off: 1=on']);
  expect((await silence.set(bob, 'machine', one, null)).muted_until).toBeNull();
  expect(await mode(30, 'on', one, two)).toEqual([]);
  expect(await mode(30, 'off', one)).toEqual(['ann: mode off: 0=off']);
});

it('is not told of a value that swings', async () => {
  const s = server();
  for (let i = 0; i < 10; i++) await run([s], 30, [m[0]!, i % 2 ? 90 : 60]);
  expect(await told()).toEqual([]);
  await run([s], 70, [m[0]!, 90]);
  expect(await told()).toHaveLength(2);
  for (let i = 0; i < 10; i++) await run([s], 30, [m[0]!, i % 2 ? 90 : 60]);
  expect(await told()).toEqual([]);
});

it('is told by one of two servers, and by none again after a restart', async () => {
  const [a, b] = [server(), server()];
  await run([a], 50, [m[0]!, 90], [m[2]!, 91]);
  await Promise.all([a, b].map((s) => s.hub.sure()));
  t += 20_000;
  // Both at once: b has heard nothing but what a told it.
  const n = await Promise.all([a, b].map((s) => s.alerts.look(s.hub)));
  expect(n[0]! + n[1]!).toBe(2);
  await run([a, b], 60, [m[0]!, 90], [m[2]!, 91]);
  expect(await told()).toEqual(['ann: heat >80: 0=90 2=91', 'bob: heat >80: 0=90']);
  const c = server();
  await run([c, a], 120, [m[0]!, 90], [m[2]!, 91]);
  expect(await told()).toEqual([]);
  await run([c, a, b], 90, [m[0]!, 60], [m[2]!, 60]);
  expect(await told()).toEqual(['ann: over heat >80: 0=60 2=60', 'bob: over heat >80: 0=60']);
});

it('does not tell an old story again: a server that lags', async () => {
  const [a, late] = [server(), server()];
  await run([a], 80, [m[0]!, 90]);
  await run([a], 80, [m[0]!, 60]);
  expect(await told()).toHaveLength(4);
  // It heard the bad value only, and its clock says that it still lasts.
  const heat = model.app.signals![0]!;
  const since = t - 100_000;
  late.alerts.heard(tenant, heat, m[0]!, 90, since);
  late.alerts.heard(tenant, heat, m[0]!, 90, t);
  await late.alerts.look({ sure: () => Promise.resolve(true) });
  expect(await told()).toEqual([]);
});

it('is told of silence, to those who may see the machine', async () => {
  const s = server();
  await run([s], 60, [m[0]!, 20], [m[1]!, 21], [m[2]!, 22]);
  t += 200_000;
  await s.alerts.look(s.hub);
  expect(await told()).toEqual([]);
  t += 100_000;
  await s.alerts.look(s.hub);
  await s.alerts.look(s.hub);
  // Machine two stands in a hall fitters do not see.
  expect(await told()).toEqual(['bob: heat silent: 0=20 2=22', 'kim: heat silent: 0=20 2=22']);
  await run([s], 200, [m[0]!, 20]);
  expect(await told()).toEqual([]);
  await run([s], 120, [m[0]!, 20]);
  expect(await told()).toEqual(['bob: over heat silent: 0=20', 'kim: over heat silent: 0=20']);
});

it('says nothing of silence while it does not hear the others', async () => {
  const s = server();
  await run([s], 20, [m[0]!, 20]);
  t += 400_000;
  expect(await s.alerts.look({ sure: () => Promise.resolve(false) })).toBe(0);
  expect(await told()).toEqual([]);
  // A database that takes no NOTIFY: the hub finds out by itself.
  const deaf = createSignalHub(
    { ...db, listen: async () => async () => undefined },
    model,
    records,
    {
      batchMs: 5,
    },
  );
  expect(await deaf.sure()).toBe(false);
  await deaf.close();
});

it('goes without records too, and links to the machine', async () => {
  const s = server();
  await send(s, 'queue', ['desk', 9]);
  t += 11_000;
  await s.alerts.look(s.hub);
  await run([s], 70, [m[1]!, 99]);
  const rows = await db.query(
    sql`SELECT object, link, record_id FROM sd_core.notifications ORDER BY link DESC LIMIT 2`,
  );
  expect(rows).toEqual([
    { object: 'queue', link: null, record_id: null },
    { object: 'machine', link: `/machine/${m[1]}`, record_id: m[1] },
  ]);
  // The keeper of machine two may not see it.
  expect(await told()).toEqual(['ann: heat >80: 1=99', 'ann: queue >= 9: desk=9']);
});

it('tries again when the notice could not be written', async () => {
  let broken = true;
  const alerts = createSignalAlerts(db, model, {
    now,
    say: () => {
      if (broken) throw new Error('no words');
      return 'said';
    },
  });
  const sure = { sure: () => Promise.resolve(true) };
  const queue = model.app.signals![1]!;
  alerts.heard(tenant, queue, 'desk', 12, t - 11_000);
  await expect(alerts.look(sure)).rejects.toThrow('no words');
  broken = false;
  expect(await alerts.look(sure)).toBe(1);
  expect(await told()).toEqual(['ann: said']);
});

it('gathers what a source gone mad begins and ends', async () => {
  const s = server();
  let n = 0;
  for (let i = 0; i < 180; i++) {
    // Every ten seconds another key is past its limit: half an hour of it.
    await send(s, 'queue', [`k${i}`, 12]);
    t += 11_000;
    n += await s.alerts.look(s.hub);
  }
  const notices = await told();
  expect(notices.length).toBeGreaterThan(12);
  expect(notices.length).toBeLessThan(12 + 8);
  // Nobody is forgotten who is still past it: the gathered ones name several.
  expect(notices.some((x) => x.split('=12').length > 4)).toBe(true);
  expect(n).toBeGreaterThan(30);
}, 60_000);

it('counts the notices of three servers together (D-357)', async () => {
  const queue = model.app.signals!.find((x) => x.name === 'queue')!;
  /** Every twenty seconds all of them hear of another key past its limit: who was told when. */
  const mad = async (on: SignalAlerts[], minutes: number) => {
    const at: number[] = [];
    const start = t;
    for (let i = 0; i < minutes * 3; i++) {
      for (const a of on) a.heard(tenant, queue, `k${i}`, 12, t);
      t += 20_000;
      await Promise.all(on.map((a) => a.look({ sure: () => Promise.resolve(true) })));
      at.push(...(await told()).map(() => t - start));
    }
    return at;
  };
  const process = () => createSignalAlerts(db, model, { now });
  const three = await mad([process(), process(), process()], 90);
  // Twelve as they come, then one in five minutes, which is twelve an hour.
  expect(three.filter((x) => x <= 300_000)).toHaveLength(12);
  const gaps = three.slice(12).map((x, i) => x - three[11 + i]!);
  expect(gaps.every((g) => g >= 300_000)).toBe(true);
  expect(three.filter((x) => x > 1_800_000).length).toBeLessThanOrEqual(12);
  const rows = await db.query(sql`SELECT cardinality(told) AS n FROM sd_core.signal_notices`);
  expect(rows).toEqual([{ n: 12 }]);
  // As many as with one server.
  await db.query(sql`DELETE FROM sd_core.signal_alerts`);
  await db.query(sql`DELETE FROM sd_core.signal_notices`);
  t += 86_400_000;
  expect(await mad([process()], 90)).toHaveLength(three.length);
}, 60_000);

it('is silenced for a key that has no record (D-357)', async () => {
  const s = server();
  const queue = async (...keys: string[]) => {
    for (let i = 0; i < 4; i++) {
      await send(s, 'queue', ...keys.map((k): [string, number] => [k, 12]));
      t += 5000;
      await s.alerts.look(s.hub);
    }
    return told();
  };
  const silence = createSignalSilence(db, model, () => new Date(t));
  const [ann] = await db.query<{ id: string }>(
    sql`SELECT id FROM sd_core.users WHERE email = 'ann@x.test'`,
  );
  const as = (role: string) => ({ tenantId: tenant, userId: ann!.id, roles: [role] });
  // Those of records are told of too, never to be silenced here (D-364).
  const ofRecords = ['heat', 'mode', 'load'].map((signal) => ({
    signal,
    told: false,
    silenced: [],
  }));
  expect(await silence.keys(as('chief'))).toEqual([
    { signal: 'queue', told: true, silenced: [] },
    ...ofRecords,
  ]);
  // Who may not read it learns nothing of it.
  expect(await silence.keys(as('fitter'))).toEqual(ofRecords);
  const set = (role: string, signal: string, keys: unknown[], hours: number | null) =>
    silence.setKeys(as(role), signal, keys as string[], hours);
  await expect(set('fitter', 'queue', ['desk'], 1)).rejects.toThrow('PL052');
  // One with a record is silenced on its page.
  await expect(set('chief', 'heat', ['desk'], 1)).rejects.toThrow('PL052');
  await expect(set('chief', 'queue', [], 1)).rejects.toThrow('PL051');
  await expect(set('chief', 'queue', [7], 1)).rejects.toThrow('PL051');
  await expect(set('chief', 'queue', ['desk'], 0)).rejects.toThrow('PL051');
  expect(await set('chief', 'queue', ['desk', 'desk'], 1)).toMatchObject({
    silenced: [{ key: 'desk', muted_by: { email: 'ann@x.test' } }],
  });
  expect(await queue('desk', 'gate')).toEqual(['ann: queue >= 9: gate=12']);
  expect((await set('chief', 'queue', ['desk'], null)).silenced).toEqual([]);
  expect(await queue('desk', 'gate')).toEqual(['ann: queue >= 9: desk=12']);
  // It ends by itself, and its row goes.
  await set('chief', 'queue', ['desk'], 1);
  t += 2 * 3_600_000;
  expect((await silence.keys(as('chief')))[0]!.silenced).toEqual([]);
  await s.alerts.look(s.hub);
  expect(await db.query(sql`SELECT key FROM sd_core.signal_key_silence`)).toEqual([]);
});

it('clears away what is over, while the server runs', async () => {
  const s = server();
  await run([s], 80, [m[0]!, 90]);
  await run([s], 80, [m[0]!, 60]);
  await run([s], 80, [m[2]!, 90]);
  const rows = () =>
    db.query<{ key: string }>(sql`SELECT key FROM sd_core.signal_alerts WHERE alert LIKE '>%'`);
  expect(await rows()).toHaveLength(2);
  t += 2 * 3_600_000;
  await s.alerts.look(s.hub);
  expect((await rows()).map((r) => r.key)).toEqual([m[2]]);
});
