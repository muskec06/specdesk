// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A training centre: confirming a booking writes to the attendee by itself, once, with the PDF
 * (faz-28/01). Over the API, an SMTP server and the real writer.
 */
import type { AddressInfo } from 'node:net';
import { applyMigration, createPlatform, testDb, toPhysical, writeDueEmails } from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpec } from '@specdesk/spec';
import { createPdfRenderer } from '@specdesk/ui/node';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { emailWriter } from './emails.js';
import { smtpSender, startMailer } from './mail.js';

const { model, diagnostics } = loadSpec([
  {
    path: 'app.yaml',
    text: `app: training
roles: [office, trainer]
languages: [tr, en]
currency: EUR
timezone: Europe/Istanbul
company: { name: Training Centre, address: Main Street 1 }
`,
  },
  {
    path: 'objects/session.yaml',
    text: `object: session
title_field: title
fields: { title: text, starts_at: datetime }
permissions: { office: all, trainer: [read] }
`,
  },
  {
    path: 'objects/booking.yaml',
    text: `object: booking
naming: B-{YYYY}-{####}
fields:
  session: { type: link, to: session, required: true }
  attendee_name: { type: text, required: true, personal: true }
  attendee_email: { type: text, format: email, required: true, personal: true }
  tongue: { type: select, options: [{ value: en, label: English }, { value: tr, label: Türkçe }, { value: de, label: { en: German, de: Deutsch } }] }
  price: { type: money, read: [office] }
  status: { type: select, options: [requested, confirmed], default: requested, readonly: true }
permissions: { office: all, trainer: [read] }
workflow:
  field: status
  transitions: { confirm: { from: requested, to: confirmed, roles: [office] } }
emails:
  confirmed:
    on: confirm
    to: attendee_email
    subject: "{session.title}: {record_name}"
    text: |
      Sayın {attendee_name},

      {session.starts_at} günü sizi bekliyoruz. Ücret: {price}.
      {company.name}
    print: confirmation
  greeting:
    on: create
    to: attendee_email
    lang: tongue
    subject: { tr: "Merhaba {attendee_name}", en: "Hello {attendee_name}", de: "Guten Tag {attendee_name}" }
    text: { tr: "{price}", en: "{price}", de: "{price} am {session.starts_at}, {tongue}" }
`,
  },
  {
    path: 'views/booking.yaml',
    text: `object: booking
views:
  confirmation: { type: print, sections: [{ fields: [session, attendee_name, price] }] }
`,
  },
]);

let app: Awaited<ReturnType<typeof createServer>>;
let smtp: SMTPServer;
let db: Awaited<ReturnType<typeof testDb>>;
const received: { to: string[]; data: string }[] = [];
const tokens: Record<string, string> = {};

const call = async (method: 'GET' | 'POST' | 'PUT', url: string, body?: object, who = 'olga') => {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${tokens[who]!}` },
    ...(body ? { payload: body } : {}),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return r.json<any>();
};

beforeAll(async () => {
  smtp = new SMTPServer({
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    logger: false,
    onData(stream, session, cb) {
      let data = '';
      stream.on('data', (c: Buffer) => (data += c.toString()));
      stream.on('end', () => {
        received.push({ to: session.envelope.rcptTo.map((r) => r.address), data });
        cb();
      });
    },
  });
  await new Promise<void>((ok) => smtp.listen(0, '127.0.0.1', ok));
  expect(diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model!));
  const pf = createPlatform(db);
  const tenant = (await pf.createTenant('Centre')).id;
  for (const [name, roles] of [
    ['olga', ['admin', 'office']],
    ['tom', ['trainer']],
  ] as const) {
    const u = await pf.createUser({ email: `${name}@centre.test` });
    await pf.addMember(tenant, u.id, [...roles]);
    tokens[name] = (await pf.issueToken(tenant, u.id, { kind: 'session' })).token;
  }
  app = await createServer({
    db,
    model: model!,
    emailOutbox: true,
    pdf: createPdfRenderer(model!, process.cwd()),
  });
});
afterAll(async () => {
  await app.close();
  await new Promise<void>((ok) => smtp.close(() => ok()));
  await db.close();
});

it('a confirmed booking writes to the attendee, once', async () => {
  const [rule] = (await call('GET', '/_admin/emails')).data.rules;
  expect(rule).toMatchObject({ object: 'booking', on: false, hidden: ['price'] });
  await call('PUT', '/_admin/emails/booking/confirmed', { on: true, key: rule.key });

  const session = (
    await call('POST', '/session', { title: 'Safety', starts_at: '2027-03-01T09:00:00Z' })
  ).data;
  const booking = (
    await call('POST', '/booking', {
      session: session.id,
      attendee_name: 'Ayşe',
      attendee_email: 'Ayse@out.test',
      price: '1250.5',
    })
  ).data;
  await call('POST', `/booking/${booking.id}/_transition/confirm`, { version: 1 });

  const port = (smtp.server.address() as AddressInfo).port;
  const sender = smtpSender({ url: `smtp://127.0.0.1:${port}`, from: 'centre@centre.test' });
  const errors: unknown[] = [];
  const mailer = startMailer(db, sender, {
    intervalMs: 3_600_000,
    before: () => writeDueEmails(db, model!, emailWriter(model!, process.cwd())),
    onError: (e) => errors.push(e),
  });
  await mailer.drain();
  await mailer.drain();
  await mailer.stop();
  sender.close();
  expect(errors).toEqual([]);
  expect(received).toHaveLength(1);
  expect(received[0]!.to).toEqual(['ayse@out.test']);
  const { data } = received[0]!;
  expect(data).toMatch(/Subject: Safety: B-\d{4}-0001/);
  expect(data).toMatch(/filename=B-\d{4}-0001\.pdf/);
  const [stored] = await db.query<{ body: string }>({
    text: 'SELECT body FROM sd_core.sendings',
    values: [],
  });
  expect(stored!.body).toBe(
    'Sayın Ayşe,\n\n1 Mar 2027 12:00 günü sizi bekliyoruz. Ücret: €1.250,50.\nTraining Centre',
  );

  const log = (await call('GET', `/booking/${booking.id}/_timeline`, undefined, 'tom')).data;
  expect(log.find((e: { kind: string }) => e.kind === 'sent').sending).toEqual({
    to: ['ayse@out.test'],
    file: expect.stringMatching(/^B-/) as string,
    status: 'sent',
    rule: 'confirmed',
  });
});

it('writes in the language a field of the record says, unless a member chose one (faz-43/03a)', async () => {
  const write = emailWriter(model!, process.cwd());
  const def = model!.objects.find((o) => o.name === 'booking')!;
  const rule = def.emails!.find((e) => e.name === 'greeting')!;
  const [session] = (await call('GET', '/session')).data;
  const [t] = await db.query<{ id: string }>({
    text: 'SELECT id FROM sd_core.tenants',
    values: [],
  });
  const said = async (more: object) => {
    const made = await call('POST', '/booking', {
      session: session.id,
      attendee_name: 'Bo',
      attendee_email: 'bo@out.test',
      price: '1250.5',
      ...more,
    });
    const m = await write(db, t!.id, 'booking', made.data.id, rule);
    return [m!.subject, m!.text, m!.lang];
  };
  expect(await said({ tongue: 'en' })).toEqual(['Hello Bo', '€1,250.50', 'en']);
  expect(await said({ tongue: 'tr' })).toEqual(['Merhaba Bo', '€1.250,50', 'tr']);
  expect(await said({})).toEqual(['Merhaba Bo', '€1.250,50', 'tr']);
  // A language no screen is in: words, date, number and option are German (faz-45/04).
  const [words, text, lang] = await said({ tongue: 'de' });
  expect([words, lang]).toEqual(['Guten Tag Bo', 'de']);
  expect(text).toMatch(/^1\.250,50 € am \d\d?\. \p{L}+\.? \d{4}, \d\d:\d\d, Deutsch$/u);
  await db.query({
    text: "UPDATE sd_core.users SET lang = 'tr' WHERE email = 'tom@centre.test'",
    values: [],
  });
  expect((await said({ tongue: 'en', attendee_email: 'tom@centre.test' }))[2]).toBe('tr');
});
