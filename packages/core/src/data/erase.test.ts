// SPDX-License-Identifier: AGPL-3.0-or-later
import { auditMisfits } from './audit-chain.js';
import { loadSpec, type Field, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgDb } from '../db/pg.js';
import { ident, sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { memoryStore } from '../files/index.js';
import { applyMigration } from '../migrate/store.js';
import { queueWebhooks } from '../notify/webhook.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { createEraser, erasedValue } from './erase.js';
import { createPersonalData } from './personal.js';
import { createRecordService, type Ctx, type Input } from './records.js';
import { uuidv7 } from './uuid.js';
import { validateRecord } from './validate.js';

const spec = (): SpecModel => {
  const r = loadSpec([
    {
      path: 'app.yaml',
      text: `app: eras
roles: [boss]
currency: EUR
webhooks:
  crm: { url: 'https://example.com/x', secret_env: X, on: [person.insert, person.update] }
`,
    },
    {
      path: 'objects/person.yaml',
      text: `object: person
title_field: name
comments: true
fields:
  name: {type: text, required: true, personal: true, max_length: 60}
  email: {type: text, format: email, required: true, unique: true, personal: true}
  phone: {type: text, format: phone, personal: true}
  born: {type: date, required: true, personal: true}
  photo: {type: attachment, personal: true}
  paper: {type: attachment}
  amount: {type: money}
  note: {type: longtext}
  boss: {type: link, to: person}
  owner: {type: link, to: person, required: false, personal: true}
  guests: {type: table, fields: {who: {type: text, personal: true}, cost: {type: money}}}
permissions:
  boss: all
`,
    },
  ]);
  if (!r.model) throw new Error(r.diagnostics.map((d) => `${d.code} ${d.message}`).join('\n'));
  return r.model;
};

// The nightly runs this on PostgreSQL too.
const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];

describe('erasing a person (faz-26/03b)', () => {
  const model = spec();
  const store = memoryStore();
  let db: Db;
  let done: () => Promise<void>;
  let who: { tenantId: string; userId: string };
  let ctx: Ctx;
  const id: Record<string, string> = {};
  const file = (name: string) => ({ id: uuidv7(), name, size: 1, type: 'image/png' });
  const photos = [file('jonas-old.png'), file('jonas.png'), file('contract.png')] as const;
  const key = (f: { id: string }) => `${who.tenantId}/person/${f.id}`;
  const svc = () => createRecordService(db, model);
  const personal = () => createPersonalData(db, model);
  const eraser = () => createEraser(db, model, store);
  const row = async (name: string) =>
    (await svc().get(ctx, 'person', id[name]!)) as Record<string, unknown>;

  /** Every table and column of the database whose text holds the words. */
  const places = async (words: string): Promise<string[]> => {
    const tables = await db.query<{ s: string; t: string }>(sql`
      SELECT table_schema AS s, table_name AS t FROM information_schema.tables
      WHERE table_schema IN ('sd_core', 'app_eras') ORDER BY 1, 2`);
    const out: string[] = [];
    for (const { s, t } of tables) {
      const found = await db.query(sql`SELECT 1 FROM ${ident(s, t)} x
        WHERE to_jsonb(x)::text ILIKE ${`%${words}%`} LIMIT 1`);
      if (found.length) out.push(`${s}.${t}`);
    }
    return out;
  };

  beforeAll(async () => {
    if (PG_URL) {
      const name = `specdesk_erase_${Date.now()}`;
      const root = createPgDb(PG_URL);
      await root.exec(`CREATE DATABASE ${name}`);
      const pg = createPgDb(PG_URL.replace(/\/[^/]*$/, `/${name}`));
      db = pg;
      done = async () => {
        await pg.close();
        await root.exec(`DROP DATABASE ${name}`);
        await root.close();
      };
    } else {
      const lite = await testDb();
      db = lite;
      done = () => lite.close();
    }
    await applyMigration(db, toPhysical(model));
    const pf = createPlatform(db);
    const tenantId = (await pf.createTenant('T')).id;
    const user = await pf.createUser({ email: 'boss@example.com', password: 'a long password' });
    await pf.addMember(tenantId, user.id, ['boss']);
    who = { tenantId, userId: user.id };
    ctx = { ...who, roles: ['boss'] };
    const make = async (name: string, values: Input) => {
      const doc = await svc().insert(ctx, 'person', {
        born: '1980-02-03',
        amount: '12.50',
        ...values,
      });
      id[name] = doc.id;
      return doc;
    };
    const jonas = await make('jonas', {
      name: 'Jonas Wéber',
      email: 'jonas@weber.test',
      phone: '+49 170 1234567',
      note: 'pays late',
      guests: [
        { who: 'Jonas Wéber', cost: '5' },
        { who: 'Elif Aydın', cost: '7' },
      ],
    });
    await make('elif', {
      name: 'Elif Aydın',
      email: 'elif@aydin.test',
      guests: [{ who: 'Jonas Wéber', cost: '3' }],
    });
    for (const f of photos) await store.put(key(f), new Uint8Array([1]));
    const files = (values: Input, version: number) =>
      svc().update(ctx, 'person', jonas.id, { version, ...values }, { files: true });
    const one = await files({ photo: photos[0], paper: photos[2] }, jonas.version);
    const two = await files({ photo: photos[1] }, one.version);
    await svc().update(ctx, 'person', jonas.id, { version: two.version, name: 'Jonas Weber-Kaya' });

    const old = await make('old', { name: 'Jonas Wéber', email: 'old@weber.test' });
    await svc().remove(ctx, 'person', old.id);

    const at = { app: 'eras', object: 'person', record: jonas.id };
    const comment = (text: string) =>
      db.query(sql`INSERT INTO sd_core.comments (id, tenant_id, app, object, record_id, author_id, body)
        VALUES (${uuidv7()}, ${tenantId}, ${at.app}, ${at.object}, ${at.record}, ${user.id}, ${text})`);
    await comment('Called +49 170 1234567 twice');
    await comment('Invoice is fine');
    const box = uuidv7();
    await db.query(sql`INSERT INTO sd_core.outbox (id, tenant_id, channel, recipient, subject, body)
      VALUES (${box}, ${tenantId}, 'email', 'jonas@weber.test', 'Your order', 'Dear customer')`);
    await db.query(sql`INSERT INTO sd_core.sendings (id, tenant_id, user_id, app, object, record_id,
        view, recipients, subject, body, file_name, outbox_id)
      VALUES (${uuidv7()}, ${tenantId}, ${user.id}, ${at.app}, ${at.object}, ${at.record}, 'print',
        ${['jonas@weber.test']}, 'Your order', 'Dear customer', 'x.pdf', ${box})`);
    // Only its PDF shows the person.
    const pdf = uuidv7();
    await db.query(sql`INSERT INTO sd_core.outbox
        (id, tenant_id, channel, recipient, subject, body, file)
      VALUES (${pdf}, ${tenantId}, 'email', 'buyer@shop.test', 'Papers', 'See attached',
        ${new Uint8Array([1])})`);
    await db.query(sql`INSERT INTO sd_core.sendings (id, tenant_id, user_id, app, object, record_id,
        view, recipients, subject, body, file_name, outbox_id)
      VALUES (${uuidv7()}, ${tenantId}, ${user.id}, ${at.app}, ${at.object}, ${at.record}, 'print',
        ${['buyer@shop.test']}, 'Papers', 'See attached', 'x.pdf', ${pdf})`);
    const out = uuidv7();
    await db.query(sql`INSERT INTO sd_core.take_outs (id, tenant_id, user_id, app, status)
      VALUES (${out}, ${tenantId}, ${user.id}, 'eras', 'ready')`);
    await store.put(`${tenantId}/_take_out/${out}`, new Uint8Array([1]));
    await db.query(sql`INSERT INTO sd_core.notifications
      (id, tenant_id, user_id, app, object, record_id, title)
      VALUES (${uuidv7()}, ${tenantId}, ${user.id}, ${at.app}, ${at.object}, ${at.record},
        'Jonas Weber-Kaya was assigned to you')`);
    // Named only by what its title is made of.
    await db.query(sql`INSERT INTO sd_core.notifications
      (id, tenant_id, user_id, app, object, record_id, title, words)
      VALUES (${uuidv7()}, ${tenantId}, ${user.id}, ${at.app}, ${at.object}, ${at.record}, 'Sold',
        ${JSON.stringify({ text: { en: 'Sold' }, values: { buyer: 'Jonas Weber-Kaya' } })}::jsonb)`);
    // A notice about another record says the title of a linked one (D-370).
    await db.query(sql`INSERT INTO sd_core.notifications
      (id, tenant_id, user_id, app, object, record_id, title, words)
      VALUES (${uuidv7()}, ${tenantId}, ${user.id}, ${at.app}, ${at.object}, ${uuidv7()}, 'Sold',
        ${JSON.stringify({
          text: { en: 'Sold', tr: '{boss} sattı' },
          values: { boss: jonas.id },
          linked: { boss: 'Jonas Weber-Kaya' },
        })}::jsonb)`);
    const propose = (operation: string, record: string | null, values: unknown, reason: string) =>
      db.query(sql`INSERT INTO sd_core.proposals
        (id, tenant_id, app, object, record_id, operation, "values", reason)
        VALUES (${uuidv7()}, ${tenantId}, ${at.app}, ${at.object}, ${record}, ${operation},
          ${JSON.stringify(values)}::jsonb, ${reason})`);
    await propose('update', jonas.id, { name: 'J. W. Kaya', amount: '99' }, 'as asked');
    await propose('comment', jonas.id, { body: 'Ask jonas@weber.test' }, 'as asked');
    await propose('insert', null, { name: 'Jonas Wéber jr', email: 'jr@weber.test' }, 'a new one');
    // A report by name told about a row (faz-31/07); it is closed, and would stay for 90 days.
    await db.query(sql`INSERT INTO sd_core.watches
      (id, tenant_id, app, object, view, measure, key, value, closed_at)
      VALUES (${uuidv7()}, ${tenantId}, ${at.app}, 'person', 'by_name', 'count', '["Jonas Weber"]', '3', now())`);
    // A live value whose key somebody made of a name (faz-34/06).
    await db.query(sql`INSERT INTO sd_core.signal_alerts (tenant_id, app, signal, alert, key, since)
      VALUES (${tenantId}, ${at.app}, 'desk', 'silent 60000', 'desk of Jonas Weber', now())`);
  }, 60_000);
  afterAll(async () => {
    // What the platform itself takes out is no tampering (faz-32/08).
    expect(await auditMisfits(db)).toEqual([]);
    await done?.();
  });

  it('tells first what would go and writes nothing', async () => {
    const { records } = await personal().find(who.tenantId, 'jonas');
    expect(records.map((r) => r.in.join())).toEqual(
      ['record,history', 'record', 'record,history,comments,messages,proposals', 'proposals'].map(
        (x) => expect.stringContaining(x.split(',')[0]!),
      ),
    );
    const before = await places('jonas');
    const plan = await eraser().erase(who, 'jonas', records, { preview: true });
    expect(plan).toMatchObject({ records: 3, comments: 1, messages: 2, proposals: 3, files: 2 });
    expect(await places('jonas')).toEqual(before);
    expect((await row('jonas'))['name']).toBe('Jonas Weber-Kaya');
    expect(await store.get(key(photos[1]))).toBeDefined();
  });

  it('leaves the name nowhere in the database', async () => {
    // The words were 'jonas'; the values beside it in the marked fields went too.
    const { records } = await personal().find(who.tenantId, 'jonas');
    const plan = await eraser().erase(who, 'jonas', records, { preview: true });
    expect(await eraser().erase(who, 'jonas', records)).toEqual(plan);
    for (const words of ['jonas', 'w\u00e9ber', 'Kaya', '1234567', '@weber.test'])
      expect(await places(words), words).toEqual([]);
    expect((await personal().find(who.tenantId, 'jonas')).records).toEqual([]);
    expect(await store.get(key(photos[0]))).toBeUndefined();
    expect(await store.get(key(photos[1]))).toBeUndefined();
    expect(await store.get(key(photos[2]))).toBeDefined();
    // Nor in what waits to be sent, or in a file made before.
    expect(await db.query(sql`SELECT 1 FROM sd_core.outbox WHERE file IS NOT NULL`)).toEqual([]);
    expect(await db.query(sql`SELECT 1 FROM sd_core.take_outs`)).toEqual([]);
    expect(store.keys().filter((k) => k.includes('_take_out'))).toEqual([]);
  });

  it('keeps the record, its amounts and what is about others', async () => {
    const doc = await row('jonas');
    expect(doc).toMatchObject({
      name: '[erased]',
      email: expect.stringMatching(/^[0-9a-f]{10}@erased\.invalid$/),
      phone: null,
      born: '1900-01-01',
      photo: null,
      paper: { name: 'contract.png' },
      amount: '12.5000',
      note: 'pays late',
      guests: [
        { who: null, cost: '5.0000' },
        { who: 'Elif Aydın', cost: '7.0000' },
      ],
    });
    expect(await row('elif')).toMatchObject({
      name: 'Elif Aydın',
      email: 'elif@aydin.test',
      guests: [{ who: null }],
    });
    const comments = await db.query(sql`SELECT body FROM sd_core.comments ORDER BY id`);
    expect(comments.map((c) => c['body'])).toEqual(['[erased]', 'Invoice is fine']);
    const proposals = await db.query(
      sql`SELECT status, "values" FROM sd_core.proposals ORDER BY id`,
    );
    expect(proposals).toEqual([
      { status: 'rejected', values: { amount: '99' } },
      { status: 'rejected', values: { body: '[erased]' } },
      { status: 'rejected', values: {} },
    ]);
    // Still a record that can be saved.
    const saved = await svc().update(ctx, 'person', id['jonas']!, {
      version: Number(doc['version']),
      note: 'closed',
    });
    expect(saved['note']).toBe('closed');
    const again = await svc().insert(ctx, 'person', {
      name: 'New',
      email: 'jonas@weber.test',
      born: '1990-01-01',
    });
    expect(again.id).not.toBe(id['jonas']);
    await svc().remove(ctx, 'person', again.id);
  });

  it('says in the history who erased which fields', async () => {
    const history = await svc().history(ctx, 'person', id['jonas']!);
    const entry = history.find((e) => e.action === 'erase')!;
    expect(entry.user_id).toBe(who.userId);
    expect(Object.keys(entry.changes)).toEqual(expect.arrayContaining(['name', 'email', 'guests']));
    expect(
      Object.values(entry.changes)
        .flat()
        .every((v) => v === null),
    ).toBe(true);
    const [log] = await db.query(sql`SELECT changes FROM sd_core.audit WHERE object = '_personal'`);
    expect(log!['changes']).toEqual({ erased: [null, 3] });
    // Programs that follow the records get the new state.
    const [call] = await db.query<{ body: string }>(
      sql`SELECT body FROM sd_core.outbox WHERE subject = 'person.update' ORDER BY id DESC LIMIT 1`,
    );
    expect(JSON.parse(call!.body).record).toMatchObject({ note: 'closed', name: '[erased]' });
  });

  it('touches nothing of another organisation', async () => {
    const other = { tenantId: uuidv7(), userId: who.userId };
    const refs = [{ object: 'person', id: id['elif']! }];
    expect(await eraser().erase(other, 'elif', refs, { preview: true })).toMatchObject({
      records: 0,
      fields: 0,
    });
    await queueWebhooks(db, model, { ...who, object: 'person', event: 'update', id: id['elif']! });
  });

  it('reaches what the history says of a field that has gone, and no more of somebody else', async () => {
    const less = spec();
    const def = less.objects.find((o) => o.name === 'person')!;
    def.fields = def.fields.filter((f) => f.name !== 'note');
    const make = async (name: string, note: string) => {
      const d = await svc().insert(ctx, 'person', {
        name,
        email: `${uuidv7()}@gone.test`,
        born: '1990-01-01',
        note,
      });
      await svc().update(ctx, 'person', d.id, { note: 'x', name: `${name} B`, version: 1 });
      return d.id;
    };
    const mia = await make('Mia Canada', 'likes tea');
    const bob = await make('Bob', 'moved to Canada');
    const old = async (rid: string) =>
      JSON.stringify((await svc().history(ctx, 'person', rid)).filter((e) => e.action !== 'erase'));
    const found = (await createPersonalData(db, less).find(who.tenantId, 'canada')).records;
    expect(found.map((r) => r.id).sort()).toEqual([mia, bob].sort());
    await createEraser(db, less, store).erase(who, 'canada', found);
    expect(await old(mia)).not.toMatch(/Mia|tea/);
    expect(await old(bob)).not.toMatch(/Canada/);
    expect(await old(bob)).toMatch(/Bob/);
    expect((await svc().get(ctx, 'person', bob))!['name']).toBe('Bob B');
  });
});

describe('the value of an erased field', () => {
  const field = (f: Partial<Field>): Field =>
    ({
      name: 'x',
      label: {},
      required: true,
      unique: false,
      index: false,
      readonly: false,
      hidden: false,
      ...f,
    }) as Field;
  it('is one the spec allows', () => {
    const cases: Partial<Field>[] = [
      { type: 'text' },
      { type: 'text', max_length: 5, unique: true },
      { type: 'text', format: 'email', unique: true },
      { type: 'text', format: 'phone' },
      { type: 'text', format: 'phone', unique: true },
      { type: 'text', format: 'url' },
      { type: 'int', min: 5, max: 9 },
      { type: 'int', gt: 5, unique: true },
      { type: 'int', max: -3 },
      { type: 'decimal', gt: 0, lt: 1, scale: 2, precision: 4, unique: true },
      { type: 'money', min: 1.5 },
      { type: 'bool' },
      { type: 'date' },
      { type: 'date', unique: true },
      { type: 'datetime' },
      { type: 'select', options: [{ value: 'a', label: {} }] },
      { type: 'multiselect', options: [{ value: 'a', label: {} }] },
    ];
    for (const c of cases) {
      const f = field(c);
      const value = erasedValue(f, uuidv7());
      const r = validateRecord(
        { name: 'o', fields: [f] } as unknown as ObjectDef,
        { x: value },
        'insert',
      );
      expect(r.issues, JSON.stringify([c, value])).toEqual([]);
      if (c.max_length) expect(String(value).length).toBeLessThanOrEqual(c.max_length);
    }
    expect(erasedValue(field({ type: 'text', required: false }), uuidv7())).toBeNull();
    expect(erasedValue(field({ type: 'link', to: 'o' }), uuidv7())).toBeUndefined();
  });
});
