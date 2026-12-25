// SPDX-License-Identifier: AGPL-3.0-or-later
/** Forms for people without an account (faz-21/04a): what they may do and every misuse. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  memoryStore,
  testDb,
  toPhysical,
} from '@specdesk/core';
import type { Db, HookFn, Hooks, RecordService } from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServer } from './app.js';
import { addressKey, FORM_TRAP, FORM_VALUES, formInfo } from './forms.js';

const loaded = loadSpec([
  {
    path: 'app.yaml',
    text: `app: x
roles: [staff, site]
forms:
  ask:
    object: ticket
    role: site
    thanks: Bye
    fields: [subject, email, age, when, tag, shots, doc]
    required: [email]
    set: { channel: web }
`,
  },
  {
    path: 'objects/ticket.yaml',
    text: `object: ticket
naming: 'T-{####}'
fields:
  subject: { type: text, required: true, max_length: 40 }
  email: { type: text, format: email, write: [staff, site] }
  age: { type: int, max: 150 }
  channel: { type: select, options: [web, phone] }
  notes: text
  when: datetime
  tag: { type: text, index: true }
  code: { type: text, unique: true }
  shots: { type: attachment, multiple: true, accept: [image/png], max_size: 2KB }
  doc: attachment
permissions:
  staff: all
  site: [create]
`,
  },
]);
if (!loaded.model) throw new Error(JSON.stringify(loaded.diagnostics));
const model = loaded.model;

const guard: HookFn = (ctx, doc) => {
  if (doc['subject'] === 'told') ctx.fail('subject', 'HK1', 'not this one');
  if (doc['subject'] === 'hidden') ctx.fail('notes', 'HK2', 'firm Acme has 3 tickets');
  if (doc['subject'] === 'boom') throw new Error('secret path /srv/x');
  if (doc['subject'] === 'twice') doc['code'] = 'one';
};
const hooks: Hooks = new Map([['ticket', { before_save: [{ name: 'guard', fn: guard }] }]]);

let db: Db;
let app: FastifyInstance;
let tenant = '';
let staff = '';
const store = memoryStore();
let ip = 0;
const URL = '/api/v1/_forms/ask';

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  tenant = (await pf.createTenant('T')).id;
  const user = await pf.createUser({ email: 's@x.example', password: 'secret-pass-1' });
  await pf.addMember(tenant, user.id, ['staff']);
  staff = (await pf.issueToken(tenant, user.id, { kind: 'session' })).token;
  app = await createServer({
    model,
    db,
    hooks,
    files: store,
    formLimits: { bytes: 20_000, files: 2 },
  });
});
afterAll(async () => {
  await app.close();
  await db.close();
});
beforeEach(() => void ip++);

const from = () => ({ remoteAddress: `10.0.0.${ip}` });
const good = { subject: 'Help', email: 'a@b.example' };
const send = (payload: object, headers: Record<string, string> = {}, url = URL) =>
  app.inject({ method: 'POST', url, payload, headers, ...from() });
const list = async () => {
  const r = await app.inject({
    url: '/api/v1/ticket?sort=-created_at',
    headers: { authorization: `Bearer ${staff}` },
  });
  return r.json<{ data: Record<string, unknown>[]; total?: number }>().data;
};
type File = [field: string, name: string, type: string, data: string];
async function sendFiles(values: unknown, files: File[]) {
  const form = new FormData();
  if (values !== undefined) form.append(FORM_VALUES, JSON.stringify(values));
  for (const [field, name, type, data] of files)
    form.append(field, new File([data], name, { type }));
  const r = new Response(form);
  return app.inject({
    method: 'POST',
    url: URL,
    payload: Buffer.from(await r.arrayBuffer()),
    headers: { 'content-type': r.headers.get('content-type')! },
    ...from(),
  });
}

describe('public forms', () => {
  it('take a record from somebody who is not signed in and tell nothing about it', async () => {
    const asked = await app.inject({ url: URL });
    expect(asked.statusCode).toBe(200);
    const { data } = asked.json<{ data: { fields: { name: string; required: boolean }[] } }>();
    expect(data.fields.map((f) => [f.name, f.required])).toEqual([
      ['subject', true],
      ['email', true],
      ['age', false],
      ['when', false],
      ['tag', false],
      ['shots', false],
      ['doc', false],
    ]);
    // Neither roles nor what the form sets.
    expect(asked.body).not.toMatch(/staff|channel|notes|"write"|"role"/);
    const r = await send(good);
    expect([r.statusCode, r.json()]).toEqual([201, { data: { sent: true } }]);
    const [t] = await list();
    expect(t).toMatchObject({ ...good, channel: 'web', created_by: null });
  });

  it('write only the fields asked', async () => {
    const n = (await list()).length;
    for (const extra of [{ notes: 'x' }, { channel: 'phone' }, { id: 'x' }, { nothing: 1 }]) {
      const r = await send({ ...good, ...extra });
      expect(r.statusCode).toBe(422);
      // The same words whether the object has such a field or not.
      expect(r.json()).toEqual({
        errors: [{ target: Object.keys(extra)[0], code: 'AP001', message: 'not on this form' }],
      });
    }
    // The name of a file already stored cannot be given as a value.
    const ref = { id: 'x', name: 'x', size: 1, type: 'image/png' };
    expect((await send({ ...good, shots: [ref] })).statusCode).toBe(422);
    expect(
      (await send(JSON.parse('{"subject":"a","__proto__":{"x":1}}') as object)).statusCode,
    ).toBe(400);
    expect(await list()).toHaveLength(n);
  });

  it('give nothing back: no reading, changing or other methods without an account', async () => {
    const id = (await list())[0]!['id'] as string;
    for (const [method, url] of [
      ['GET', '/api/v1/ticket'],
      ['GET', `/api/v1/ticket/${id}`],
      ['POST', '/api/v1/ticket'],
      ['PATCH', `/api/v1/ticket/${id}`],
      ['GET', '/api/v1/_spec'],
    ] as const)
      expect(
        (await app.inject({ method, url, ...(method === 'GET' ? {} : { payload: {} }) }))
          .statusCode,
      ).toBe(401);
    const n = (await list()).length;
    for (const method of ['PUT', 'PATCH', 'DELETE'] as const) {
      const r = await app.inject({ method, url: URL, payload: {} });
      expect([401, 404]).toContain(r.statusCode);
    }
    expect(await list()).toHaveLength(n);
  });

  it('say what is wrong with a field asked, and nothing about the rest', async () => {
    const issues = async (v: object) => {
      const r = await send(v);
      return [
        r.statusCode,
        ...r
          .json<{ errors: { target: string; code: string }[] }>()
          .errors.map((e) => `${e.target} ${e.code}`),
      ];
    };
    expect(await issues({ subject: 'x' })).toEqual([422, 'email DV001']);
    expect(await issues({ email: 'a@b.example' })).toEqual([422, 'subject DV001']);
    expect(await issues({ ...good, email: 'no' })).toEqual([422, 'email DV007']);
    expect(await issues({ ...good, age: 200 })).toEqual([422, 'age DV005']);
    expect(await issues({ ...good, subject: 'told' })).toEqual([422, 'subject HK1']);
    ip++;
    // A hook's reason about another field, and a clash with a record, stay in the log.
    await send({ ...good, subject: 'twice' });
    for (const [subject, status] of [
      ['hidden', 422],
      ['twice', 422],
      ['boom', 500],
    ] as const) {
      const r = await send({ ...good, subject });
      expect(r.statusCode).toBe(status);
      expect(r.body).not.toMatch(/Acme|notes|srv|unique|guard|ticket|one/);
    }
  });

  it('drop what a program sends, without telling it', async () => {
    const n = (await list()).length;
    const r = await send({ ...good, [FORM_TRAP]: 'http://spam.example' });
    expect([r.statusCode, r.json()]).toEqual([201, { data: { sent: true } }]);
    expect(await list()).toHaveLength(n);
    // People leave it empty.
    expect((await send({ ...good, [FORM_TRAP]: '' })).statusCode).toBe(201);
    expect(await list()).toHaveLength(n + 1);
  });

  it('take files within limits and keep none of a refused form', async () => {
    const before = (await store.list()).length;
    const png: File = ['shots', 'a.png', 'image/png', 'png'];
    expect((await sendFiles(good, [png, png])).statusCode).toBe(201);
    const [t] = await list();
    expect(t!['shots']).toMatchObject([{ name: 'a.png', size: 3 }, { name: 'a.png' }]);
    expect(await store.list()).toHaveLength(before + 2);

    const told = async (v: unknown, files: File[]) => {
      const r = await sendFiles(v, files);
      return [
        r.statusCode,
        ...r
          .json<{ errors: { target: string; code: string }[] }>()
          .errors.map((e) => `${e.target} ${e.code}`),
      ];
    };
    expect(await told(good, [png, png, png])).toEqual([422, 'shots DA013']);
    expect(await told(good, [['shots', 'a.exe', 'application/x-msdownload', 'x']])).toEqual([
      422,
      'shots DA013',
    ]);
    expect(await told(good, [['shots', 'a.png', 'image/png', 'x'.repeat(3000)]])).toEqual([
      422,
      'shots DA013',
    ]);
    expect(
      await told(good, [
        ['doc', 'a', 'text/plain', '1'],
        ['doc', 'b', 'text/plain', '2'],
      ]),
    ).toEqual([422, 'doc DA013']);
    expect(await told(good, [['notes', 'a', 'text/plain', '1']])).toEqual([422, 'notes AP001']);
    expect(await told(good, [['doc', 'a', 'text/plain', 'x'.repeat(30_000)]])).toEqual([
      413,
      'body AP006',
    ]);
    ip++;
    // The record is refused after its files were stored.
    expect(await told({ ...good, subject: 'boom' }, [png])).toEqual([500, 'form AP500']);
    expect(await told({ ...good, age: 200 }, [png])).toEqual([422, 'age DV005']);
    expect(await told(undefined, [png])).toEqual([422, 'email DV001']);
    expect(await told([], [png])).toEqual([400, 'body AP001']);
    expect(await store.list()).toHaveLength(before + 2);
  });

  it('take a plain type and name from a file, whatever was sent', async () => {
    const name = `${'a'.repeat(254)}😀.txt`;
    expect(
      (await sendFiles(good, [['doc', name, `text/${'x'.repeat(5000)}`, '1']])).statusCode,
    ).toBe(201);
    const [t] = await list();
    expect(t!['doc']).toMatchObject({ name: 'a'.repeat(254), type: 'application/octet-stream' });
  });

  it('answer hostile values at once and as a mistake', async () => {
    const start = performance.now();
    for (const [field, value] of [
      ['email', `a@${'.'.repeat(200_000)} `],
      ['email', `a@${'b.'.repeat(100_000)}@`],
      ['age', `1.${'0'.repeat(200_000)}1`],
      ['subject', 'a\u0000b'],
      ['when', '9999-12-31T23:59:00-23:59'],
      ['tag', Array.from({ length: 20_000 }, () => Math.random().toString(36)[3]).join('')],
    ] as const) {
      const r = await send({ ...good, [field]: value });
      expect([field, r.statusCode]).toEqual([field, 422]);
    }
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it('refuse what a page of another site sends', async () => {
    expect((await send(good, { 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403);
    expect((await send(good, { 'sec-fetch-site': 'same-origin' })).statusCode).toBe(201);
  });

  it('refuse bodies that are too large or not a form', async () => {
    expect((await send({ ...good, subject: 'x'.repeat(300_000) })).statusCode).toBe(413);
    const raw = (payload: string, type: string) =>
      app.inject({
        method: 'POST',
        url: URL,
        payload,
        headers: { 'content-type': type },
        ...from(),
      });
    expect((await raw('[]', 'application/json')).statusCode).toBe(400);
    expect((await raw('{', 'application/json')).statusCode).toBe(400);
    expect((await raw('x', 'multipart/form-data; boundary=a')).statusCode).toBe(400);
    expect((await raw('subject=x', 'application/x-www-form-urlencoded')).statusCode).toBeLessThan(
      500,
    );
    expect((await raw('subject=x', 'text/plain')).statusCode).toBe(400);
  });

  it('answer alike for a form and a tenant that do not exist', async () => {
    const get = async (url: string) => {
      const r = await app.inject({ url });
      return [r.statusCode, r.json()] as const;
    };
    const none = await get('/api/v1/_forms/nope');
    expect(none[0]).toBe(404);
    expect(await get(`${URL}?tenant=nope`)).toEqual(none);
    expect((await get(`${URL}?tenant=${tenant}`))[0]).toBe(200);
  });

  it('do not use the session of a signed-in visitor', async () => {
    const r = await send(good, { authorization: `Bearer ${staff}` });
    expect(r.statusCode).toBe(201);
    expect((await list())[0]).toMatchObject({ created_by: null });
  });
});

describe('a form that offers linked records (faz-28/03)', () => {
  const booking = loadSpec([
    {
      path: 'app.yaml',
      text: `app: tr
roles: [office, site]
currency: EUR
forms:
  book:
    object: booking
    role: site
    fields: [session, attendee, proof]
    offer: { session: { where: 'status=open&left[gt]=0', show: [title, starts_on, left, price] } }
`,
    },
    {
      path: 'objects/session.yaml',
      text: `object: session
naming: 'S-{####}'
title_field: title
fields:
  title: { type: text, required: true, unique: true }
  starts_on: date
  seats: { type: int, default: 2 }
  price: money
  status: { type: select, options: [open, closed], default: open }
  secret: text
  taken: { type: int, count: booking }
  left: { type: int, computed: seats - taken, min: 0 }
permissions: { office: all }
`,
    },
    {
      path: 'objects/booking.yaml',
      text: `object: booking
naming: 'B-{####}'
fields:
  session: { type: link, to: session, required: true, filter: 'seats[gt]=0' }
  attendee: { type: text, required: true, max_length: 20 }
  proof: attachment
  paid: { type: money, fetch: session.price }
permissions: { office: all, site: [create] }
`,
    },
  ]);
  if (!booking.model) throw new Error(JSON.stringify(booking.diagnostics));
  const m = booking.model;
  const BOOK = '/api/v1/_forms/book';
  let one: Db;
  let srv: FastifyInstance;
  let records: RecordService;
  let ctx: { tenantId: string };
  const ids: Record<string, string> = {};
  let n = 0;
  const get = (remoteAddress = `10.1.0.${++n}`) => srv.inject({ url: BOOK, remoteAddress });
  const book = (payload: object) =>
    srv.inject({ method: 'POST', url: BOOK, payload, remoteAddress: `10.1.1.${++n}` });
  const choices = async () =>
    (await get())
      .json<{ data: { fields: { choices?: { id: string; values: object }[] }[] } }>()
      .data.fields[0]!.choices!.map((c) => c.values);
  const gone = [{ target: 'session', code: 'DV013', message: 'this choice is no longer offered' }];

  beforeAll(async () => {
    one = await testDb();
    await applyMigration(one, toPhysical(m));
    const pf = createPlatform(one);
    ctx = { tenantId: (await pf.createTenant('T')).id };
    records = createRecordService(one, m);
    for (const s of [
      { title: 'Late', starts_on: '2027-03-01', price: '10' },
      { title: 'Early', starts_on: '2027-01-01', seats: 1, secret: 'budget 900' },
      { title: 'Closed', starts_on: '2027-02-01', status: 'closed' },
      { title: 'None', starts_on: '2027-02-01', seats: 0 },
      { title: 'Deleted', starts_on: '2027-02-01' },
    ])
      ids[s.title] = (await records.insert(ctx, 'session', s)).id;
    await records.remove(ctx, 'session', ids['Deleted']!);
    srv = await createServer({ model: m, db: one, files: memoryStore() });
  });
  afterAll(async () => {
    await srv.close();
    await one.close();
  });

  it('lists only what the condition meets, with the fields named, the next day first', async () => {
    const r = await get();
    const { fields } = r.json<{ data: { fields: Record<string, unknown>[] } }>().data;
    expect(fields[0]).toMatchObject({ name: 'session', type: 'link', required: true });
    expect((fields[0]!['show'] as { name: string }[]).map((f) => f.name)).toEqual([
      'title',
      'starts_on',
      'left',
      'price',
    ]);
    expect(fields[0]!['choices']).toEqual([
      {
        id: ids['Early'],
        values: { title: 'Early', starts_on: '2027-01-01', left: 1, price: null },
      },
      {
        id: ids['Late'],
        values: { title: 'Late', starts_on: '2027-03-01', left: 2, price: '10.0000' },
      },
    ]);
    // Neither the object, its other records and fields, nor the condition.
    expect(r.body).not.toMatch(/Closed|None|Deleted|budget|secret|seats|S-000|status|"to"|where/);
  });

  it('refuses in the same words whatever was picked that is not on the list', async () => {
    const other = (await records.insert(ctx, 'booking', { session: ids['Late'], attendee: 'x' }))
      .id;
    for (const session of [
      ids['Closed'],
      ids['None'],
      ids['Deleted'],
      other,
      '0190a0a0-0000-7000-8000-000000000000',
      'Closed',
      'Nothing',
      { title: 'Late' },
      ['x'],
      7,
    ]) {
      const r = await book({ session, attendee: 'Ann' });
      expect([r.statusCode, r.json<{ errors: unknown }>().errors]).toEqual([
        422,
        gone.map((g) => expect.objectContaining(g) as unknown),
      ]);
    }
    const none = await book({ attendee: 'Ann' });
    expect(none.json()).toMatchObject({ errors: [{ target: 'session', code: 'DV001' }] });
  });

  it('gives the last place to one of those who ask at once, and takes it off the list', async () => {
    const all = await Promise.all(
      ['a', 'b', 'c', 'd'].map((attendee) => book({ session: ids['Early'], attendee })),
    );
    expect(all.map((r) => r.statusCode).sort()).toEqual([201, 422, 422, 422]);
    const no = all.filter((r) => r.statusCode === 422);
    for (const r of no) expect(r.json()).toMatchObject({ errors: gone });
    expect(no.map((r) => r.body).join()).not.toMatch(/left|Early|S-000/);
    expect(await choices()).toEqual([expect.objectContaining({ title: 'Late', left: 1 })]);
  });

  it('takes files with a pick, and fetches from the record picked', async () => {
    const form = new FormData();
    form.append(FORM_VALUES, JSON.stringify({ session: ids['Late'], attendee: 'Eve' }));
    form.append('proof', new File(['x'], 'a.txt', { type: 'text/plain' }));
    const body = new Response(form);
    const r = await srv.inject({
      method: 'POST',
      url: BOOK,
      payload: Buffer.from(await body.arrayBuffer()),
      headers: { 'content-type': body.headers.get('content-type')! },
    });
    expect([r.statusCode, r.json()]).toEqual([201, { data: { sent: true } }]);
    const { rows } = await records.list(ctx, 'booking', { filter: { attendee: 'Eve' } });
    expect(rows[0]).toMatchObject({ session: ids['Late'], paid: '10.0000' });
    expect(await choices()).toEqual([]);
  });

  it('shows what stands behind a link of an offered record, sorted by it (faz-29/03a)', async () => {
    const app = loadSpec([
      {
        path: 'app.yaml',
        text: `app: tl
roles: [office, site]
currency: EUR
currencies: [EUR, USD]
rates: fx
forms:
  ask: { object: visit, role: site, fields: [slot], offer: { slot: { show: [place.name, place.day.on, place.price] } } }
`,
      },
      {
        path: 'objects/fx.yaml',
        text: 'object: fx\nfields:\n  currency: { type: select, required: true, options: [USD] }\n  date: { type: date, required: true }\n  rate: { type: decimal, scale: 6, required: true }\npermissions: { office: all }\n',
      },
      {
        path: 'objects/day.yaml',
        text: 'object: day\nfields: { on: date }\npermissions: { office: all }\n',
      },
      {
        path: 'objects/place.yaml',
        text: 'object: place\ntitle_field: name\ncurrency: { field: cur, date: since }\nfields:\n  name: text\n  day: { type: link, to: day }\n  cur: { type: select, options: [EUR, USD] }\n  since: date\n  price: money\n  secret: text\npermissions: { office: all }\n',
      },
      {
        path: 'objects/slot.yaml',
        text: 'object: slot\nfields: { place: { type: link, to: place } }\npermissions: { office: all }\n',
      },
      {
        path: 'objects/visit.yaml',
        text: 'object: visit\nfields: { slot: { type: link, to: slot } }\npermissions: { office: all, site: [create] }\n',
      },
    ]);
    expect(app.diagnostics).toEqual([]);
    const db2 = await testDb();
    await applyMigration(db2, toPhysical(app.model!));
    const t = { tenantId: (await createPlatform(db2).createTenant('T')).id };
    const svc = createRecordService(db2, app.model!);
    for (const [name, on, cur] of [
      ['Late', '2027-03-01', 'USD'],
      ['Early', '2027-01-01', 'EUR'],
    ] as const) {
      const day = (await svc.insert(t, 'day', { on })).id;
      const place = (
        await svc.insert(t, 'place', { name, day, cur, price: '5', secret: 'budget 900' })
      ).id;
      await svc.insert(t, 'slot', { place });
    }
    await svc.insert(t, 'slot', {});
    const s2 = await createServer({ model: app.model!, db: db2 });
    const r = await s2.inject({ url: '/api/v1/_forms/ask' });
    const [slot] = r.json<{
      data: {
        fields: { show: { name: string; label: unknown }[]; choices: { values: object }[] }[];
      };
    }>().data.fields;
    expect(slot!.show.map((x) => x.name)).toEqual(['place.name', 'place.day.on', 'place.price']);
    expect(slot!.show[0]!.label).toMatchObject({ en: 'Place' });
    const none = { 'place.name': null, 'place.day.on': null };
    expect(slot!.choices.map((c) => c.values)).toEqual([
      expect.objectContaining({ 'place.name': 'Early', 'place.day.on': '2027-01-01' }),
      {
        'place.name': 'Late',
        'place.day.on': '2027-03-01',
        'place.price': '5.0000',
        'place.cur': 'USD',
      },
      expect.objectContaining(none),
    ]);
    expect(r.body).not.toMatch(/budget|secret/);
    await s2.close();
    await db2.close();
  });

  it('counts readers of the list on their own', async () => {
    const at = '10.9.9.9';
    const codes = [];
    for (let i = 0; i < 61; i++) codes.push((await get(at)).statusCode);
    expect([codes[59], codes[60]]).toEqual([200, 429]);
    // Sending is not used up by it.
    const r = await srv.inject({ method: 'POST', url: BOOK, payload: {}, remoteAddress: at });
    expect(r.statusCode).toBe(422);
  });
});

describe('limits of public forms', () => {
  let limited: FastifyInstance;
  beforeAll(async () => {
    limited = await createServer({
      model,
      db,
      formLimits: {
        perAddress: { max: 2, windowMs: 86_400_000 * 365 },
        perForm: { max: 5, windowMs: 86_400_000 * 365 },
      },
    });
  });
  afterAll(() => limited.close());
  const post = (remoteAddress: string, headers = {}) =>
    limited.inject({ method: 'POST', url: URL, payload: { subject: 'x' }, remoteAddress, headers });

  it('count tries per address, the refused ones too, and all of a form', async () => {
    const status = async (a: string, h = {}) => (await post(a, h)).statusCode;
    expect([await status('10.9.0.1'), await status('10.9.0.1')]).toEqual([422, 422]);
    const r = await post('10.9.0.1');
    expect([r.statusCode, r.json<{ errors: { code: string }[] }>().errors[0]!.code]).toEqual([
      429,
      'AP008',
    ]);
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    // A header a visitor writes does not make another address.
    expect(await status('10.9.0.1', { 'x-forwarded-for': '1.2.3.4' })).toBe(429);
    // A whole /64 is one visitor.
    expect([
      await status('2001:db8::1'),
      await status('2001:db8::2'),
      await status('2001:db8::3'),
    ]).toEqual([422, 422, 429]);
    // Reading what the form asks is not a try.
    expect((await limited.inject({ url: URL, remoteAddress: '10.9.0.1' })).statusCode).toBe(200);
  });

  it('stop a form that many addresses fill', async () => {
    const all: number[] = [];
    for (let i = 10; i < 18; i++) all.push((await post(`10.9.1.${i}`)).statusCode);
    expect(all.at(-1)).toBe(429);
  });

  it('see addresses as they are', () => {
    expect(addressKey('::ffff:10.0.0.1')).toBe('10.0.0.1');
    expect(addressKey('2001:db8:1:2:3::4')).toBe('2001:db8:1:2');
    expect(addressKey('2001:DB8::4')).toBe('2001:db8:0:0');
    expect(addressKey('::1')).toBe('0:0:0:0');
  });
});

describe('a server with several tenants', () => {
  it('gives the place of an upload free after its answer, over real connections', async () => {
    const one = await createServer({ model, db, files: store, formLimits: { uploads: 1 } });
    const at = await one.listen({ port: 0, host: '127.0.0.1' });
    const t = (await createPlatform(db).createTenant('U')).id;
    for (const subject of ['a', 'boom', 'b']) {
      const form = new FormData();
      form.append(FORM_VALUES, JSON.stringify({ ...good, subject }));
      form.append('doc', new File(['1'], 'a.txt', { type: 'text/plain' }));
      const r = await fetch(`${at}${URL}?tenant=${t}`, { method: 'POST', body: form });
      expect([subject, r.status]).toEqual([subject, 201]);
      await r.text();
    }
    await one.close();
  });

  it('counts each tenant on its own, and nothing for one that does not exist', async () => {
    const perForm = { max: 1, windowMs: 86_400_000 * 365 };
    const b = (await createPlatform(db).createTenant('B')).id;
    const one = await createServer({ model, db, formLimits: { perForm, uploads: 0 } });
    const post = async (t: string, n: number, headers = {}) =>
      (
        await one.inject({
          method: 'POST',
          url: `${URL}?tenant=${t}`,
          payload: '{}',
          headers: { 'content-type': 'application/json', ...headers },
          remoteAddress: `10.8.0.${n}`,
        })
      ).statusCode;
    expect([await post('bogus', 1), await post('bogus', 2)]).toEqual([404, 404]);
    expect([await post(b, 3), await post(b, 4)]).toEqual([422, 429]);
    const c = (await createPlatform(db).createTenant('C')).id;
    // No place to receive files: told before anything is read.
    expect(await post(c, 5, { 'content-type': 'multipart/form-data; boundary=x' })).toBe(429);
    await one.close();
  });

  it('needs the tenant and writes into that one', async () => {
    const other = (await createPlatform(db).createTenant('Other')).id;
    expect((await app.inject({ url: URL })).statusCode).toBe(404);
    expect((await send(good)).statusCode).toBe(404);
    const n = (await list()).length;
    expect((await send(good, {}, `${URL}?tenant=${other}`)).statusCode).toBe(201);
    expect(await list()).toHaveLength(n);
    ip++;
    expect((await send(good, {}, `${URL}?tenant=${tenant}`)).statusCode).toBe(201);
    expect(await list()).toHaveLength(n + 1);
  });
});

it('a form says whose clock its dates are on', () => {
  const def = model.objects.find((x) => x.name === 'ticket')!;
  const zoned = { ...model, app: { ...model.app, timezone: 'Europe/Istanbul' } };
  expect(formInfo(zoned, model.app.forms![0]!, def)).toMatchObject({ timezone: 'Europe/Istanbul' });
  expect(formInfo(model, model.app.forms![0]!, def)).not.toHaveProperty('timezone');
});

it('tells the words of the rules between what a form asks, and of no others (faz-29/01)', () => {
  const { model, diagnostics } = loadSpec([
    {
      path: 'app.yaml',
      text: 'app: x\nroles: [staff, site]\nforms: { ask: { object: stay, role: site, fields: [from_day, to_day] } }\n',
    },
    {
      path: 'objects/stay.yaml',
      text: `object: stay
fields: { from_day: date, to_day: date, cost: int }
permissions: { staff: all, site: [create] }
checks:
  order: { must: to_day >= from_day, message: { en: Leave after you come, tr: Önce gelin } }
  cheap: { must: cost < 100, message: We pay less than 100 }
`,
    },
  ]);
  expect(diagnostics).toEqual([]);
  const info = formInfo(model!, model!.app.forms![0]!, model!.objects[0]!);
  expect(info.rules).toEqual([{ en: 'Leave after you come', tr: 'Önce gelin' }]);
});
