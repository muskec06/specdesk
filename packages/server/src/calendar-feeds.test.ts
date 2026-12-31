// SPDX-License-Identifier: AGPL-3.0-or-later
/** Calendars for other programs (faz-24/05, D-257). */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  sql,
  testDb,
  toPhysical,
  type Db,
  type RecordService,
} from '@specdesk/core';
import { loadSpec, localDate, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';
import { fold, icsTime, toIcs } from './calendar-feeds.js';

const ZONE = 'Europe/Istanbul';
const model: SpecModel = (() => {
  const r = loadSpec([
    {
      path: 'app.yaml',
      text: `app: plan\nroles: [staff, guest]\ntimezone: ${ZONE}\nlanguages: [en, tr]\nlabel: { en: Plans, tr: Planlar }\n`,
    },
    {
      path: 'objects/visit.yaml',
      text: `object: visit
title_field: name
fields:
  name: { type: text, required: true }
  day: { type: date }
  until: { type: date }
  at: { type: datetime }
  open: { type: bool, default: true }
  place: { type: link, to: place }
  who: { type: link, to: user }
permissions:
  staff: { ops: [create, read, update, delete], where: open=true }
`,
    },
    {
      path: 'objects/place.yaml',
      text: 'object: place\nfields:\n  city: text\n  kind: { type: select, options: [{ value: hq, label: { en: Head office, tr: Merkez } }] }\npermissions: { staff: all }\n',
    },
    {
      path: 'views/visit.yaml',
      text: `object: visit
views:
  days:
    type: calendar
    label: { en: Days, tr: Günler }
    date_field: day
    end_field: until
  times: { type: calendar, date_field: at }
  people: { type: calendar, date_field: day, show: [name, who] }
  said: { type: calendar, date_field: day, show: [place.city, name, at, place.kind] }
`,
    },
  ]);
  if (!r.model) throw new Error(JSON.stringify(r.diagnostics));
  return r.model;
})();

type Entry = Record<string, string>;
/** A reader of its own: unfolds, splits and takes the escapes back. */
function parse(ics: string): { name: string; entries: Entry[] } {
  expect(ics.endsWith('\r\n')).toBe(true);
  for (const l of ics.split('\r\n')) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
  const lines = ics.replace(/\r\n /g, '').trimEnd().split('\r\n');
  const plain = (v: string) =>
    v.replace(/\\([\\;,nN])/g, (_, c: string) => (c.toLowerCase() === 'n' ? '\n' : c));
  let name = '';
  const entries: Entry[] = [];
  const open: string[] = [];
  for (const line of lines) {
    const i = line.indexOf(':');
    const [key, value] = [line.slice(0, i), line.slice(i + 1)];
    if (key === 'BEGIN') {
      open.push(value);
      if (value === 'VEVENT') entries.push({});
    } else if (key === 'END') expect(open.pop()).toBe(value);
    else if (open.at(-1) === 'VEVENT') entries.at(-1)![key] = plain(value);
    else if (key === 'X-WR-CALNAME') name = plain(value);
  }
  expect(open).toEqual([]);
  return { name, entries };
}

let db: Db;
let app: FastifyInstance;
let svc: RecordService;
const logs: string[] = [];
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};
const day = (n: number) => localDate(new Date(Date.now() + n * 86_400_000), ZONE);
const flat = (d: string) => d.replace(/-/g, '');

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  ids['tenant'] = t.id;
  for (const [name, role] of [
    ['ann', 'staff'],
    ['gus', 'guest'],
  ]) {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(t.id, u.id, [role!]);
    ids[name!] = u.id;
    tokens[name!] = (await pf.issueToken(t.id, u.id, { kind: 'session' })).token;
  }
  svc = createRecordService(db, model);
  app = await createServer({
    db,
    model,
    logLevel: 'info',
    logStream: { write: (l) => void logs.push(l) },
  });
}, 60_000);
afterAll(() => app.close());

const ann = () => ({ tenantId: ids['tenant']!, userId: ids['ann']!, roles: ['staff'] });
const call = (
  who: string | undefined,
  method: 'GET' | 'POST' | 'DELETE',
  url: string,
  body?: object,
) =>
  app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { host: 'plan.test', ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}) },
    ...(body ? { payload: body } : {}),
  });
const subscribe = async (view = 'days', query = '') => {
  const r = await call('ann', 'POST', '/_calendars', { object: 'visit', view, query });
  expect(r.statusCode).toBe(201);
  return r.json<{ data: { id: string; path: string } }>().data;
};
const read = (path: string) =>
  app.inject({ method: 'GET', url: path, headers: { host: 'plan.test' } });

describe('iCalendar text', () => {
  it('folds long lines between characters and escapes texts', () => {
    const title = `Çay; süt, ekmek\\ve\nşeker ${'ğ🚚'.repeat(40)}`;
    const ics = toIcs('A, B', [
      { uid: 'x@y', version: 3, updated: '2026-01-05T09:00:00.000Z', title, start: '2026-01-31' },
    ]);
    const { name, entries } = parse(ics);
    expect(name).toBe('A, B');
    expect(entries[0]).toMatchObject({
      SUMMARY: title,
      SEQUENCE: '3',
      'DTSTART;VALUE=DATE': '20260131',
      'DTEND;VALUE=DATE': '20260201',
    });
    expect(fold('a'.repeat(76))).toBe(`${'a'.repeat(75)}\r\n a`);
    expect(icsTime('2026-01-05T09:00:00.123+03:00')).toBe('20260105T060000Z');
  });
});

describe('calendar addresses', () => {
  it('shows whole days and times, and moves an entry with its record', async () => {
    const at = '2026-05-04T09:30:00Z';
    const soon = `${day(3)}T09:30:00.000Z`;
    const trip = await svc.insert(ann(), 'visit', { name: 'Trip', day: day(1), until: day(3) });
    await svc.insert(ann(), 'visit', { name: 'Began long ago', day: day(-200), until: day(2) });
    await svc.insert(ann(), 'visit', { name: 'Over', day: day(-200), until: day(-150) });
    await svc.insert(ann(), 'visit', { name: 'Call', at: soon });
    await svc.insert(ann(), 'visit', { name: 'Old call', at: at.replace('2026', '2020') });
    const days = await subscribe();
    const res = await read(days.path);
    expect(res.headers['content-type']).toBe('text/calendar; charset=utf-8');
    expect(res.headers['cache-control']).toContain('private');
    const { name, entries } = parse(res.body);
    expect(name).toBe('Plans · Days');
    expect(entries.map((e) => e['SUMMARY'])).toEqual(['Trip', 'Began long ago']);
    expect(entries[0]).toMatchObject({
      UID: `${trip.id}@plan`,
      'DTSTART;VALUE=DATE': flat(day(1)),
      'DTEND;VALUE=DATE': flat(day(4)),
      URL: `http://plan.test/visit/${trip.id}`,
    });
    await svc.update(ann(), 'visit', trip.id, { version: 1, day: day(2) });
    const moved = parse((await read(days.path)).body).entries[0]!;
    expect(moved).toMatchObject({
      UID: `${trip.id}@plan`,
      SEQUENCE: '2',
      'DTSTART;VALUE=DATE': flat(day(2)),
    });
    const times = parse((await read((await subscribe('times')).path)).body).entries;
    expect(times).toMatchObject([{ SUMMARY: 'Call', DTSTART: icsTime(soon) }]);
    // A filter of the screen goes along.
    const some = await subscribe('days', 'name=Trip');
    expect(parse((await read(some.path)).body).entries).toHaveLength(1);
  });

  it('goes on when a condition has gone, and says so in its name', async () => {
    const { path, id } = await subscribe('days', 'name=Trip');
    await db.query(sql`UPDATE sd_core.calendar_feeds SET query = 'name=Trip&colour=red'
      WHERE id = ${id}`);
    const { name, entries } = parse((await read(path)).body);
    expect(name).toBe('Plans · Days (gone: colour=red)');
    expect(entries.map((e) => e['SUMMARY'])).toEqual(['Trip']);
  });

  it('says what the view names, also over links (faz-29/03b)', async () => {
    const place = await svc.insert(ann(), 'place', { city: 'Oslo', kind: 'hq' });
    await svc.insert(ann(), 'visit', {
      name: 'Tour',
      day: day(5),
      at: '2027-01-04T10:00:00Z',
      place: place.id,
    });
    const people = await subscribe('people', 'name=With Ann');
    await svc.insert(ann(), 'visit', { name: 'With Ann', day: day(1), who: ann().userId });
    const said = parse((await read(people.path)).body).entries.map((e) => e['SUMMARY']);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/^With Ann · .*ann/i);
    const { path } = await subscribe('said', 'name=Tour');
    const words = parse((await read(path)).body).entries[0]!['SUMMARY'];
    expect(words).toMatch(/^Oslo · Tour · 2027-01-04 \d\d:00 · (Head office|Merkez)$/);
  });

  it('is made by somebody signed in, for a calendar they may read', async () => {
    const make = (who: string, body: object) => call(who, 'POST', '/_calendars', body);
    expect((await make('gus', { object: 'visit', view: 'days' })).statusCode).toBeGreaterThan(399);
    expect((await make('ann', { object: 'visit', view: 'none' })).statusCode).toBe(404);
    expect((await make('ann', { object: 'visit', view: 'days', query: 'nope=1' })).statusCode).toBe(
      422,
    );
    tokens['key'] = (
      await createPlatform(db).issueToken(ids['tenant']!, ids['ann']!, { kind: 'api_key' })
    ).token;
    expect((await make('key', { object: 'visit', view: 'days' })).statusCode).toBe(403);
    expect((await call(undefined, 'GET', '/_calendars')).statusCode).toBe(401);
  });

  it('keeps the key as a hash, out of the list and out of the log', async () => {
    const { path, id } = await subscribe();
    await read(path);
    const key = path.split('key=')[1]!;
    const list = (await call('ann', 'GET', '/_calendars')).body;
    expect(list).toContain(id);
    const [row] = await db.query(sql`SELECT * FROM sd_core.calendar_feeds WHERE id = ${id}`);
    for (const text of [list, JSON.stringify(row), logs.join('')]) expect(text).not.toContain(key);
    expect(logs.join('')).toContain('/api/v1/_calendar.ics');
    expect(row!['last_read_at']).not.toBeNull();
  });

  it('is empty once its person may read it no more, and gone when taken back', async () => {
    const { path, id } = await subscribe();
    const n = async () => parse((await read(path)).body).entries.length;
    const set = async (roles: string[], active: boolean) =>
      db.query(sql`UPDATE sd_core.memberships SET roles = ${roles}, active = ${active}
        WHERE user_id = ${ids['ann']!}`);
    expect(await n()).toBeGreaterThan(0);
    await set(['guest'], true);
    expect(await n()).toBe(0);
    await set(['staff'], false);
    expect(await n()).toBe(0);
    await set(['staff'], true);
    expect(await n()).toBeGreaterThan(0);
    // Nobody else takes it back.
    expect((await call('gus', 'DELETE', `/_calendars/${id}`)).statusCode).toBe(404);
    expect((await call('ann', 'DELETE', `/_calendars/${id}`)).statusCode).toBe(204);
    expect((await read(path)).statusCode).toBe(404);
  });

  it('answers an error, not an empty calendar, when the database fails', async () => {
    const { path } = await subscribe();
    await db.exec('ALTER TABLE app_plan.visit RENAME TO gone');
    expect((await read(path)).statusCode).toBe(500);
    await db.exec('ALTER TABLE app_plan.gone RENAME TO visit');
    expect((await read(path)).statusCode).toBe(200);
  });

  it('limits how often it is asked for, and guesses', async () => {
    const { path } = await subscribe();
    const codes = async (url: string, times: number) => {
      const out = new Set<number>();
      for (let i = 0; i < times; i++) out.add((await read(url)).statusCode);
      return [...out];
    };
    expect(await codes(path, 61)).toEqual([200, 429]);
    expect(await codes('/api/v1/_calendar.ics?key=wrong', 25)).toEqual([404, 429]);
    // Guesses do not stop a calendar that is there.
    expect((await read((await subscribe()).path)).statusCode).toBe(200);
  });
});
