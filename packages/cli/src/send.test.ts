// SPDX-License-Identifier: AGPL-3.0-or-later
/** An order goes to its supplier by email, with its PDF, through an SMTP server (faz-25/05). */
import type { AddressInfo } from 'node:net';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createPlatform,
  createSendings,
  createTimeline,
  drainOutbox,
  createInbox,
  sql,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { createPdfRenderer } from '@specdesk/ui/node';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { smtpSender } from './mail.js';

const EXAMPLE = relative(
  process.cwd(),
  fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
);

let smtp: SMTPServer;
let port = 0;
const received: { to: string[]; data: string }[] = [];
let db: Db;
let model: SpecModel;
let app: Awaited<ReturnType<typeof createServer>>;
let tenant = '';
let supplierId = '';
let order = { id: '', name: '', version: 0 };
const users: Record<string, string> = {};
const tokens: Record<string, string> = {};

beforeAll(async () => {
  smtp = new SMTPServer({
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    logger: false,
    onRcptTo: (a, _s, cb) =>
      cb(a.address.startsWith('gone@') ? new Error('no such mailbox') : null),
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
  port = (smtp.server.address() as AddressInfo).port;

  model = (await loadSpecDir(EXAMPLE)).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  tenant = (await pf.createTenant('Acme')).id;
  for (const who of ['buyer', 'approver', 'viewer']) {
    const u = await pf.createUser({ email: `${who}@acme.test` });
    await pf.addMember(tenant, u.id, [who === 'viewer' ? 'requester' : who]);
    users[who] = u.id;
    tokens[who] = (await pf.issueToken(tenant, u.id, { kind: 'session' })).token;
    tokens[`${who} key`] = (await pf.issueToken(tenant, u.id, { kind: 'api_key' })).token;
  }
  app = await createServer({
    db,
    model,
    emailOutbox: true,
    pdf: createPdfRenderer(model, join(process.cwd(), EXAMPLE)),
  });
  const made = async (object: string, payload: object) => {
    const r = await post('buyer', `/${object}`, payload);
    expect(r.statusCode).toBe(201);
    return r.json<{ data: { id: string; record_name: string; version: number } }>().data;
  };
  const supplier = await made('supplier', { supplier_name: 'Bolt', email: 'sales@bolt.test' });
  supplierId = supplier.id;
  const item = await made('item', { item_code: 'B-1', item_name: 'Bolt' });
  const po = await made('purchase_order', {
    supplier: supplier.id,
    lines: [{ item: item.id, qty: '2', price: '5' }],
  });
  order = { id: po.id, name: po.record_name, version: po.version };
});
afterAll(async () => {
  await app.close();
  await db.close();
  await new Promise<void>((ok) => smtp.close(() => ok()));
});

const post = (as: string, url: string, payload: object) =>
  app.inject({
    method: 'POST',
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${tokens[as]}` },
    payload,
  });
const message = (over: object = {}) => ({
  to: ['sales@bolt.test'],
  subject: 'Order',
  text: 'Dear <Bolt>,\nplease find it attached.',
  version: order.version,
  ...over,
});
const send = (as: string, over: object = {}) =>
  post(as, `/purchase_order/${order.id}/_send`, message(over));
const refused = async (as: string, over: object = {}) => {
  const r = await send(as, over);
  const e = r.json<{ errors: { target: string; code: string }[] }>().errors[0]!;
  return `${r.statusCode} ${e.target} ${e.code}`;
};
const drain = () => {
  const out = smtpSender({ url: `smtp://127.0.0.1:${port}`, from: 'erp@acme.test' });
  return drainOutbox(db, out, { maxAttempts: 1 }).finally(() => out.close());
};
const sent = async (as: string) => {
  const ctx: Ctx = {
    tenantId: tenant,
    userId: users[as]!,
    roles: [as === 'viewer' ? 'requester' : as],
  };
  const page = await createTimeline(db, model).record(ctx, 'purchase_order', order.id);
  return page.data.filter((e) => e.kind === 'sent');
};

describe('sending a record by email', () => {
  it('delivers the message and the PDF; answers go to the person', async () => {
    const r = await send('buyer', {
      to: ['Sales@bolt.test ', 'sales@bolt.test', 'boss@bolt.test'],
    });
    expect(r.statusCode).toBe(202);
    expect((await sent('buyer'))[0]).toMatchObject({
      user: { email: 'buyer@acme.test' },
      sending: { file: `${order.name}.pdf`, status: 'queued' },
    });
    await drain();
    expect(received).toHaveLength(1);
    const { to, data } = received[0]!;
    expect(to).toEqual(['sales@bolt.test', 'boss@bolt.test']);
    expect(data).toMatch(/^Reply-To: buyer@acme\.test/m);
    expect(data).toMatch(/^Subject: Order/m);
    expect(data).toContain('Dear &lt;Bolt&gt;,');
    expect(data).toContain(`filename=${order.name}.pdf`);
    // The start of a PDF file, in base64.
    expect(data).toContain(Buffer.from('%PDF-1').toString('base64'));
    expect((await sent('buyer'))[0]!.sending).toEqual({
      to: ['sales@bolt.test', 'boss@bolt.test'],
      file: `${order.name}.pdf`,
      status: 'sent',
    });
    const [left] = await db.query<{ file: unknown; body: string }>(
      sql`SELECT file, body FROM sd_core.outbox WHERE channel = 'email'`,
    );
    expect(left).toEqual({ file: null, body: '' });
  });

  it('tells its person when it could not be delivered', async () => {
    expect((await send('buyer', { to: ['gone@bolt.test'] })).statusCode).toBe(202);
    await drain();
    expect((await sent('buyer'))[0]!.sending!.status).toBe('failed');
    const inbox = await createInbox(db).list({ tenantId: tenant, userId: users['buyer']! });
    expect(JSON.stringify(inbox)).toContain(
      `${order.name}.pdf could not be sent to gone@bolt.test`,
    );
  });

  it('is only for a signed-in person who may change the record', async () => {
    expect(await refused('buyer key')).toBe('403 send AU014');
    expect((await send('viewer')).statusCode).toBeGreaterThanOrEqual(403);
    expect((await post('buyer', `/supplier/${supplierId}/_send`, message())).json()).toMatchObject({
      errors: [{ target: 'view', code: 'PL042' }],
    });
  });

  it('checks what goes out', async () => {
    const to = (...list: string[]) => refused('buyer', { to: list });
    expect(await to()).toBe('422 to PL042');
    expect(await to('bolt')).toBe('422 to PL042');
    expect(await to('a@b.co\r\nBcc: x@y.co')).toBe('422 to PL042');
    expect(await to('"a, b@c.co" <d@e.co>')).toBe('422 to PL042');
    expect(await to(...[1, 2, 3, 4, 5, 6].map((n) => `a${n}@b.co`))).toBe('422 to PL042');
    expect(await refused('buyer', { subject: 'a\nBcc: x@y.co' })).toBe('422 subject PL042');
    expect(await refused('buyer', { subject: ' ' })).toBe('422 subject PL042');
    expect(await refused('buyer', { text: 'x'.repeat(5001) })).toBe('422 text PL042');
    expect(await refused('buyer', { view: 'nope' })).toBe('422 view PL042');
    expect(await refused('buyer', { version: 99 })).toBe('409 purchase_order DA004');
    expect(await refused('buyer', { to: 'sales@bolt.test' })).toBe('400 to AP001');
  });

  it('lets one person send so many a day, also at once', async () => {
    const small = createSendings(db, model, () => Promise.resolve(new Uint8Array([1])), 4);
    const ctx: Ctx = { tenantId: tenant, userId: users['buyer']!, roles: ['buyer'] };
    const one = () =>
      small.send(ctx, 'purchase_order', order.id, { ...message(), lang: 'en' } as never);
    // Two went out above.
    const all = await Promise.allSettled([one(), one(), one(), one()]);
    expect(all.filter((x) => x.status === 'fulfilled')).toHaveLength(2);
    expect(
      all.flatMap((x) => (x.status === 'rejected' ? [(x.reason as Error).message] : []))[0],
    ).toBe('send PL043 4 in 24 hours at most');
  });
});

describe('a message an agent proposes (faz-25/05b)', () => {
  const values = { to: ['sales@bolt.test'], subject: 'Reminder', text: 'Is it on its way?' };
  const propose = (as: string, over: object = {}) =>
    post(as, '/_proposals', {
      object: 'purchase_order',
      operation: 'send',
      id: order.id,
      reason: 'the delivery is late',
      values: { ...values, ...over },
    });
  // The people who may decide hear of the proposal by email too.
  const outside = () => received.filter((m) => m.to.includes('sales@bolt.test'));
  const idOf = (r: Awaited<ReturnType<typeof post>>) => r.json<{ data: { id: string } }>().data.id;

  it('goes out only after a person approved it, as that person', async () => {
    const pf = createPlatform(db);
    tokens['agent'] = (
      await pf.issueToken(tenant, users['buyer']!, { kind: 'api_key', agent: true })
    ).token;
    await drain();
    received.length = 0;
    const direct = await send('agent');
    expect(direct.statusCode).toBe(403);
    const r = await propose('agent');
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({
      data: { operation: 'send', values: { ...values, view: 'order_print', lang: 'en' } },
    });
    await drain();
    expect(outside()).toHaveLength(0);
    const decide = async (as: string) =>
      (await post(as, `/_proposals/${idOf(r)}/approve`, {})).statusCode;
    expect(await decide('agent')).toBe(403);
    expect(await decide('buyer key')).toBe(403);
    expect(await decide('viewer')).toBeGreaterThanOrEqual(403);
    await drain();
    expect(outside()).toHaveLength(0);
    expect(await decide('buyer')).toBe(200);
    await drain();
    expect(outside()).toHaveLength(1);
    expect(outside()[0]!.data).toMatch(/^Subject: Reminder/m);
    expect(outside()[0]!.data).toMatch(/^Reply-To: buyer@acme\.test/m);
    // Once only.
    expect(await decide('buyer')).toBe(409);
  });

  it('is checked when it is proposed and when the record changed since', async () => {
    const code = async (over: object) =>
      (await propose('buyer', over)).json<{ errors: { target: string; code: string }[] }>()
        .errors[0];
    expect(await code({ to: ['nobody'] })).toMatchObject({ target: 'to', code: 'PL042' });
    expect(await code({ bcc: 'x@y.co' })).toMatchObject({ target: 'bcc', code: 'PL042' });
    const id = idOf(await propose('buyer'));
    const r = await app.inject({
      method: 'PATCH',
      url: `/api/v1/purchase_order/${order.id}`,
      headers: { authorization: `Bearer ${tokens['buyer']}` },
      payload: { delivery_date: '2027-03-01', version: order.version },
    });
    expect(r.statusCode).toBe(200);
    expect((await post('buyer', `/_proposals/${id}/approve`, {})).json()).toMatchObject({
      errors: [{ code: 'PL026' }],
    });
  });
});
