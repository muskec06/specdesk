// SPDX-License-Identifier: AGPL-3.0-or-later
/** Emails that go by themselves (faz-28/01): the switch, the limit, once, and what stops them. */
import { emailIn, loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTimeline } from '../data/timeline.js';
import { createRecordService, type Ctx } from '../data/records.js';
import { sendReminders } from '../data/reminders.js';
import { createPgDb } from '../db/pg.js';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createEmailRules, writeDueEmails, type WriteEmail } from './emails.js';
import { drainOutbox } from './outbox.js';

const spec = (text = 'Dear {who}'): SpecModel => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: lessons\nroles: [office, guest]\n' },
    {
      path: 'objects/booking.yaml',
      text: `object: booking
fields:
  who: { type: text, required: true }
  email: { type: text, read: [office] }
  day: date
  state: { type: select, options: [asked, confirmed], default: asked, readonly: true }
permissions: { office: all, guest: [read] }
workflow:
  field: state
  transitions:
    confirm: { from: asked, to: confirmed }
    reopen: { from: confirmed, to: asked }
emails:
  thanks: { on: create, to: email, where: "who[ne]=Quiet", subject: We have it, text: Thanks }
  confirmed: { on: confirm, to: email, subject: "Booked", text: "${text}" }
  soon: { date: day, before: 2, where: state=confirmed, to: email, subject: Soon, text: See you }
`,
    },
  ]);
  if (!r.model) throw new Error(r.diagnostics.map((d) => `${d.code} ${d.message}`).join('\n'));
  return r.model;
};

const NOW = new Date('2026-07-01T09:00:00Z');
let db: Db;
let model: SpecModel;
let ctx: Ctx;
let guest: Ctx;
let admin: { tenantId: string; userId: string };
let close: () => Promise<void>;

/** Stands for the real writer of the CLI package. */
const write: WriteEmail = async (tx, tenantId, object, id, rule) => {
  const doc = await createRecordService(tx, model).get({ tenantId }, object, id);
  if (!doc) return undefined;
  const fill = (s: string) => s.replace('{who}', String(doc['who']));
  return {
    to: String(doc['email'] ?? '').split(','),
    subject: emailIn(rule.subject, 'en'),
    text: fill(emailIn(rule.text, 'en')),
    lang: 'en',
  };
};
const mails: { to: string; text: string; html?: string | undefined }[] = [];
const pass = async (perHour?: number) => {
  const n = await writeDueEmails(db, model, write, perHour === undefined ? {} : { perHour });
  await drainOutbox(
    db,
    (m) => {
      if (m.to.startsWith('gone')) return Promise.reject(new Error('no such mailbox'));
      mails.push({ to: m.to, text: m.text, html: m.html });
      return Promise.resolve();
    },
    { maxAttempts: 1 },
  );
  return n;
};
const rules = () => createEmailRules(db, model, true);
const turn = async (name: string, on: boolean) => {
  const row = (await rules().list(admin.tenantId)).rules.find((r) => r.rule.name === name)!;
  await rules().set(admin, 'booking', name, on, row.key);
};
const row = async (name: string) =>
  (await rules().list(admin.tenantId)).rules.find((r) => r.rule.name === name)!;
const add = (who: string, more: Record<string, unknown> = {}, c: Ctx = ctx) =>
  createRecordService(db, model).insert(c, 'booking', {
    who,
    email: `${who.toLowerCase()}@out.test`,
    ...more,
  });
const go = async (id: string, name: string, version?: number) =>
  createRecordService(db, model).transition(ctx, 'booking', id, name, version);
const notices = async () =>
  (
    await db.query<{ title: string }>(
      sql`SELECT title FROM sd_core.notifications ORDER BY created_at, id`,
    )
  ).map((n) => n.title);

// The nightly runs this on PostgreSQL too.
const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];
let n = 0;
async function open(): Promise<[Db, () => Promise<void>]> {
  if (!PG_URL) {
    const own = await testDb();
    return [own, () => own.close()];
  }
  const name = `specdesk_emails_${Date.now()}_${n++}`;
  const root = createPgDb(PG_URL);
  await root.exec(`CREATE DATABASE ${name}`);
  const own = createPgDb(PG_URL.replace(/\/[^/]*$/, `/${name}`));
  return [
    own,
    async () => {
      await own.close();
      await root.exec(`DROP DATABASE ${name}`);
      await root.close();
    },
  ];
}

beforeEach(async () => {
  await close?.();
  mails.length = 0;
  model = spec();
  [db, close] = await open();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const tenant = (await pf.createTenant('T')).id;
  const user = async (name: string, roles: string[]) => {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(tenant, u.id, roles);
    return u.id;
  };
  admin = { tenantId: tenant, userId: await user('boss', ['admin']) };
  ctx = { tenantId: tenant, userId: await user('olga', ['office']), roles: ['office'] };
  guest = { tenantId: tenant, userId: await user('gus', ['guest']), roles: ['guest'] };
});
afterAll(() => close());

describe('emails that go by themselves', () => {
  it('sends nothing before an admin turned it on, and each once after', async () => {
    const early = await add('Early');
    await go(early.id, 'confirm');
    expect(await pass()).toBe(0);
    await expect(rules().set(admin, 'booking', 'confirmed', true, 'x')).rejects.toThrow('PL050');
    await expect(rules().set(admin, 'booking', 'other', true, 'x')).rejects.toThrow('PL050');
    await turn('confirmed', true);
    expect(await pass()).toBe(0); // not for what was before

    const ann = await add('Ann');
    await go(ann.id, 'confirm');
    expect(await pass()).toBe(1);
    expect(await pass()).toBe(0);
    expect(mails).toEqual([
      { to: 'ann@out.test', text: 'Dear Ann', html: expect.stringContaining('Dear Ann') as string },
    ]);
    expect(await row('confirmed')).toMatchObject({ on: true, sent: 1, failed: 0, waiting: 0 });
    // A guest sees that it went, not to whom: the address is not theirs to read.
    const seen = async (c: Ctx) =>
      (await createTimeline(db, model).record(c, 'booking', ann.id)).data.find(
        (e) => e.kind === 'sent',
      )?.sending;
    expect(await seen(ctx)).toEqual({
      to: ['ann@out.test'],
      file: '',
      status: 'sent',
      rule: 'confirmed',
    });
    expect(await seen(guest)).toMatchObject({ to: [], rule: 'confirmed' });
    expect(await row('confirmed')).toMatchObject({ hidden: ['email'] });
  });

  it('nothing leaves for a write that does not commit', async () => {
    await turn('thanks', true);
    await expect(
      db.transaction(async (tx) => {
        await createRecordService(tx, model).insert(ctx, 'booking', {
          who: 'X',
          email: 'x@y.test',
        });
        throw new Error('no');
      }),
    ).rejects.toThrow('no');
    expect(await pass()).toBe(0);
  });

  it('writes to new records its filter meets, not to imported ones or ones without an address', async () => {
    await turn('thanks', true);
    await add('Ann');
    await add('Quiet');
    await add('None', { email: null });
    await add('Odd', { email: 'not an address' });
    await add('Bulk', {}, { ...ctx, import: '00000000-0000-7000-8000-000000000001' });
    const gone = await add('Gone');
    await createRecordService(db, model).remove(ctx, 'booking', gone.id);
    expect(await pass()).toBe(1);
    expect(mails.map((m) => m.to)).toEqual(['ann@out.test']);
    expect(await row('thanks')).toMatchObject({ sent: 1, waiting: 0 });
  });

  it('stops when the app changes it, and says so to the admins once', async () => {
    await turn('confirmed', true);
    model = spec('Pay {who}');
    expect(await row('confirmed')).toMatchObject({ on: false, changed: true });
    for (const who of ['Ann', 'Bob']) await go((await add(who)).id, 'confirm');
    expect(await pass()).toBe(0);
    expect(await notices()).toEqual([
      expect.stringContaining('"booking.confirmed" stopped') as string,
    ]);
    await turn('confirmed', true);
    await go((await add('Cem')).id, 'confirm');
    expect(await pass()).toBe(1);
  });

  it('lets so many leave in an hour; turning it off drops the ones that wait', async () => {
    await turn('thanks', true);
    for (const who of ['A', 'B', 'C', 'D']) await add(who);
    expect(await pass(2)).toBe(2);
    expect(await pass(2)).toBe(0);
    expect(await row('thanks')).toMatchObject({ sent: 2, waiting: 2 });
    expect(await notices()).toEqual([expect.stringContaining('More than 2 emails') as string]);
    // An hour later the next ones go.
    await db.query(sql`UPDATE sd_core.sendings SET written_at = written_at - interval '61 minutes'
      WHERE written_at IS NOT NULL`);
    expect(await pass(1)).toBe(1);
    expect(mails.map((m) => m.to[0])).toEqual(['a', 'b', 'c']);
    await turn('thanks', false);
    expect(await pass()).toBe(0);
    expect(await row('thanks')).toMatchObject({ on: false, waiting: 0 });
  });

  it('visitors of a form never use up the limit, nor flood one address', async () => {
    await turn('thanks', true);
    const visitor: Ctx = { tenantId: ctx.tenantId, roles: ['office'] };
    for (const who of ['V1', 'V2', 'V3']) await add(who, {}, visitor);
    await add('Ann');
    // Half of four are for visitors; the person behind them does not wait.
    expect(await pass(4)).toBe(3);
    expect(mails.map((m) => m.to.split('@')[0])).toEqual(['v1', 'v2', 'ann']);
    expect(await row('thanks')).toMatchObject({ sent: 3, waiting: 1 });
    expect(await pass()).toBe(1);

    mails.length = 0;
    for (let i = 0; i < 7; i++)
      await add(`W${i}`, { email: 'victim@out.test,other@out.test' }, visitor);
    expect(await pass()).toBe(5);
    expect(new Set(mails.map((m) => m.to))).toEqual(new Set(['victim@out.test']));
    expect(await row('thanks')).toMatchObject({ failed: 2, waiting: 0 });
  });

  it('says when emails waited too long', async () => {
    await turn('thanks', true);
    await add('Ann');
    await db.query(sql`UPDATE sd_core.sendings SET created_at = created_at - interval '4 days'`);
    expect(await pass()).toBe(0);
    expect(await notices()).toEqual(['1 emails waited too long and were not sent.']);
  });

  it('counts days from a date and sends once for each date', async () => {
    const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
    const ann = await add('Ann', { day: '2026-07-03' });
    await go(ann.id, 'confirm');
    await add('Bob', { day: '2026-07-03' });
    await sendReminders(db, model, NOW);
    expect(await pass()).toBe(0);
    // Off then, on now: it still goes.
    await turn('soon', true);
    await sendReminders(db, model, NOW);
    await sendReminders(db, model, at(1));
    expect(await pass()).toBe(1);
    const records = createRecordService(db, model);
    await records.update(ctx, 'booking', ann.id, { day: '2026-07-10', version: 2 });
    await sendReminders(db, model, at(7));
    await sendReminders(db, model, at(8));
    expect(await pass()).toBe(1);
    expect(mails.map((m) => m.to)).toEqual(['ann@out.test', 'ann@out.test']);
  });

  it('tells whoever made it go when it did not arrive', async () => {
    await turn('confirmed', true);
    const x = await add('Gone');
    await go(x.id, 'confirm');
    await pass();
    expect(await notices()).toEqual(['The email "confirmed" could not be sent']);
    expect(await row('confirmed')).toMatchObject({ failed: 1, sent: 0 });
  });

  it('one that cannot be written does not hold up the others', async () => {
    await turn('thanks', true);
    await add('Bad');
    await add('Ann');
    const n = await writeDueEmails(db, model, (tx, ...a) =>
      write(tx, ...a).then((m) => {
        if (m?.to[0]?.startsWith('bad')) throw new Error('broken');
        return m;
      }),
    );
    expect(n).toBe(1);
    expect(await row('thanks')).toMatchObject({ failed: 1, waiting: 1 });
  });
});

it('shows an address of a linked record only to who reads all of those', async () => {
  const linked = loadSpec([
    { path: 'app.yaml', text: 'app: shop\nroles: [office, seller]\n' },
    {
      path: 'objects/buyer.yaml',
      text: 'object: buyer\nfields: { email: text, owner: { type: link, to: user } }\npermissions: { office: all, seller: { ops: [read], where: owner=$user } }\n',
    },
    {
      path: 'objects/sale.yaml',
      text: 'object: sale\nfields: { buyer: { type: link, to: buyer } }\npermissions: { office: all, seller: [read] }\nemails: { hello: { on: create, to: buyer.email, subject: S, text: T } }\n',
    },
  ]).model!;
  await applyMigration(db, toPhysical(linked));
  const svc = createRecordService(db, linked);
  const buyer = await svc.insert(ctx, 'buyer', { email: 'ann@out.test' });
  const sale = await svc.insert(ctx, 'sale', { buyer: buyer.id });
  await db.query(sql`INSERT INTO sd_core.sendings (id, tenant_id, app, object, record_id, rule,
      view, recipients, subject, body, file_name, status, written_at)
    VALUES (${sale.id}, ${ctx.tenantId}, 'shop', 'sale', ${sale.id}, 'hello', '',
      ARRAY['ann@out.test'], 'S', 'T', '', 'sent', now())`);
  const to = async (role: string) =>
    (await createTimeline(db, linked).record({ ...ctx, roles: [role] }, 'sale', sale.id)).data.find(
      (e) => e.kind === 'sent',
    )?.sending?.to;
  expect(await to('office')).toEqual(['ann@out.test']);
  expect(await to('seller')).toEqual([]);
});

it('the same over two links, each of which must be read whole (faz-29/03b)', async () => {
  const rights = (buyer: string, visit: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: shop2\nroles: [office, seller]\n' },
      {
        path: 'objects/buyer.yaml',
        text: `object: buyer\nfields: { email: text, owner: { type: link, to: user } }\npermissions: { office: all, seller: ${buyer} }\n`,
      },
      {
        path: 'objects/visit.yaml',
        text: `object: visit\nfields: { buyer: { type: link, to: buyer }, owner: { type: link, to: user } }\npermissions: { office: all, seller: ${visit} }\n`,
      },
      {
        path: 'objects/sale.yaml',
        text: 'object: sale\nfields: { visit: { type: link, to: visit } }\npermissions: { office: all, seller: [read] }\nemails: { hello: { on: create, to: visit.buyer.email, subject: "{visit.buyer.email}", text: T } }\n',
      },
    ]).model!;
  const some = '{ ops: [read], where: owner=$user }';
  const model = rights('[read]', '[read]');
  await applyMigration(db, toPhysical(model));
  const svc = createRecordService(db, model);
  const buyer = await svc.insert(ctx, 'buyer', { email: 'ann@out.test' });
  const visit = await svc.insert(ctx, 'visit', { buyer: buyer.id });
  const sale = await svc.insert(ctx, 'sale', { visit: visit.id });
  await db.query(sql`INSERT INTO sd_core.sendings (id, tenant_id, app, object, record_id, rule,
      view, recipients, subject, body, file_name, status, written_at)
    VALUES (${sale.id}, ${ctx.tenantId}, 'shop2', 'sale', ${sale.id}, 'hello', '',
      ARRAY['ann@out.test'], 'S', 'T', '', 'sent', now())`);
  const to = async (m: typeof model) =>
    (await createTimeline(db, m).record({ ...ctx, roles: ['seller'] }, 'sale', sale.id)).data.find(
      (e) => e.kind === 'sent',
    )?.sending?.to;
  expect(await to(model)).toEqual(['ann@out.test']);
  expect(await to(rights(some, '[read]'))).toEqual([]);
  expect(await to(rights('[read]', some))).toEqual([]);
  expect(await to(rights('[create]', '[read]'))).toEqual([]);
});

it('checks what is written in the spec', () => {
  const codes = (emails: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
      {
        path: 'objects/x.yaml',
        text: `object: x\nfields: { email: text, n: int, day: date, y: { type: link, to: x } }\npermissions: { r: all }\nemails:\n  e: ${emails}\n`,
      },
    ]).diagnostics.map((d) => `${d.code} ${d.message}`);
  const m = 'subject: S, text: T';
  expect(codes(`{ on: create, to: y.email, ${m} }`)).toEqual([]);
  expect(
    codes(`{ on: create, to: [email], subject: "{record_name}", text: "{company.name}" }`),
  ).toEqual([]);
  expect(codes(`{ on: creat, to: email, ${m} }`)).toEqual([
    "SD054 'creat' is not a transition of x",
  ]);
  expect(codes(`{ to: email, ${m} }`)).toEqual(["SD054 email 'e' needs one of on and date"]);
  expect(codes(`{ on: create, date: day, before: 1, to: email, ${m} }`)).toEqual([
    "SD054 email 'e' needs one of on and date",
  ]);
  expect(codes(`{ date: day, to: email, ${m} }`)).toEqual([
    "SD054 email 'e' needs one of before and after",
  ]);
  expect(codes(`{ date: n, after: 1, to: email, ${m} }`)).toEqual([
    "SD054 'n' is not a date field of x",
  ]);
  expect(codes(`{ on: create, to: n, print: p, ${m} }`)).toEqual([
    "VW003 'n' is int; an address comes from a text field",
    "SD054 'p' is not a print view of x",
  ]);
  expect(codes(`{ on: create, to: email, where: "y=$user", ${m} }`)).toEqual([
    'SD054 nobody is signed in when it is sent',
  ]);
  expect(codes(`{ on: create, to: email, subject: "{nam}", text: "{company.x}" }`)).toHaveLength(2);
});
