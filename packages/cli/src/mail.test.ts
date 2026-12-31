// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createNotifier,
  createPlatform,
  createRecordService,
  drainOutbox,
  emailOutboxChannel,
  inAppChannel,
  listOutbox,
  testDb,
  toPhysical,
  type Ctx,
} from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configText, serveConfig } from './config.js';
import { smtpSender, startMailer } from './mail.js';
import { serveCommand } from './serve.js';

const EXAMPLE = relative(
  process.cwd(),
  fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
);

interface Received {
  from: string;
  to: string[];
  data: string;
}

/** Quoted-printable soft breaks joined, 'ç' decoded. */
const plain = (data: string) => data.replace(/=\r?\n/g, '').replace(/=C3=A7/g, 'ç');

let server: SMTPServer;
let port = 0;
const received: Received[] = [];
/** Recipients the in-process server refuses (a full mailbox). */
const refuse = new Set<string>();

beforeAll(async () => {
  server = new SMTPServer({
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    logger: false,
    onRcptTo(addr, _s, cb) {
      if (refuse.has(addr.address)) {
        const e = Object.assign(new Error('mailbox full'), { responseCode: 452 });
        return cb(e);
      }
      cb();
    },
    onData(stream, session, cb) {
      let data = '';
      stream.on('data', (c: Buffer) => (data += c.toString()));
      stream.on('end', () => {
        received.push({
          from: session.envelope.mailFrom ? session.envelope.mailFrom.address : '',
          to: session.envelope.rcptTo.map((r) => r.address),
          data,
        });
        cb();
      });
    },
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  port = (server.server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

describe('email sender (faz-11/01)', () => {
  it('reads SMTP_URL and MAIL_FROM, hiding the password', () => {
    const env = { SMTP_URL: 'smtp://u:secret@mail.example.com:587', MAIL_FROM: 'erp@example.com' };
    const c = serveConfig({}, env);
    expect('error' in c).toBe(false);
    const text = configText(c as Exclude<typeof c, { error: string }>);
    expect(text).toContain('SMTP_URL     smtp://u:***@mail.example.com:587');
    expect(text).toContain('MAIL_FROM    erp@example.com');
    expect(serveConfig({}, { SMTP_URL: 'mail.example.com' })).toEqual({
      error: 'invalid SMTP_URL (like smtp://user:pass@mail.example.com:587 or file:./mails)',
    });
    expect(serveConfig({}, { SMTP_URL: 'smtp://mail.example.com' })).toEqual({
      error: 'MAIL_FROM is required with SMTP_URL (like specdesk@example.com)',
    });
  });

  it('mails a workflow notification to the approvers and retries a refused one', async () => {
    const model = (await loadSpecDir(EXAMPLE)).model!;
    const db = await testDb();
    try {
      await applyMigration(db, toPhysical(model));
      const pf = createPlatform(db);
      const t = await pf.createTenant('T');
      const buyer: Ctx = { tenantId: t.id, roles: ['buyer'] };
      for (const [email, roles, lang] of [
        ['bob@x.io', ['buyer'], null],
        ['ada@x.io', ['approver'], 'tr'],
        ['abe@x.io', ['approver'], null],
      ] as const) {
        const u = await pf.createUser({ email });
        await pf.addMember(t.id, u.id, [...roles]);
        if (lang) await pf.setUserLang(u.id, lang);
        if (email === 'bob@x.io') buyer.userId = u.id;
      }
      const svc = createRecordService(db, model, {
        notifier: createNotifier([inAppChannel, emailOutboxChannel]),
      });
      const sup = await svc.insert(buyer, 'supplier', { supplier_name: 'Acme' });
      const item = await svc.insert(buyer, 'item', { item_code: 'B-1', item_name: 'Bolt' });
      const po = await svc.insert(buyer, 'purchase_order', {
        supplier: sup.id,
        lines: [{ item: item.id, qty: 2, price: '5' }],
      });
      await svc.transition(buyer, 'purchase_order', po.id, 'submit', undefined);

      refuse.add('abe@x.io');
      const send = smtpSender({ url: `smtp://127.0.0.1:${port}`, from: 'erp@example.com' });
      const mailer = startMailer(db, send, {
        publicUrl: 'https://erp.example.com',
        backoff: () => 0,
        maxAttempts: 2,
        intervalMs: 60_000,
      });
      try {
        await mailer.drain();
        expect(received.map((r) => [r.from, r.to])).toEqual([['erp@example.com', ['ada@x.io']]]);
        const body = plain(received[0]!.data);
        expect(body).toContain(`Subject: ${po.record_name} (12.00) needs approval`);
        expect(body).toContain(`Aç: https://erp.example.com/purchase_order/${po.id}`);
        const [abe] = await listOutbox(db, { status: 'queued' });
        expect(abe).toMatchObject({ recipient: 'abe@x.io', attempts: 1 });
        expect(abe!.last_error).toMatch(/452/);

        refuse.clear();
        await mailer.drain();
        expect(received.map((r) => r.to[0])).toEqual(['ada@x.io', 'abe@x.io']);
        expect(plain(received[1]!.data)).toContain('Open: https://erp.example.com/purchase_order/');
        expect(await drainOutbox(db, send)).toEqual({ sent: 0, retried: 0, failed: 0 });
      } finally {
        await mailer.stop();
        send.close();
      }
    } finally {
      await db.close();
    }
  }, 30_000);

  it('sends a report as text and HTML in one message (faz-21/03)', async () => {
    received.length = 0;
    const send = smtpSender({ url: `smtp://127.0.0.1:${port}`, from: 'erp@example.com' });
    await send({ to: 'ann@x.io', subject: 'Spend', text: '| Acme |', html: '<td>Acme</td>' });
    send.close();
    expect(received.map((r) => r.to)).toEqual([['ann@x.io']]);
    const { data } = received[0]!;
    expect(data).toContain('multipart/alternative');
    expect(data).toMatch(/text\/plain[\s\S]*\| Acme \|[\s\S]*text\/html[\s\S]*<td>Acme<\/td>/);
  });

  it('serve reports the mail sender', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-mail-')), 'pg');
    const env = { SMTP_URL: `smtp://u:pw@127.0.0.1:${port}`, MAIL_FROM: 'erp@example.com' };
    const s = await serveCommand([EXAMPLE, '--pglite', data, '--port', '0', '--migrate'], env);
    try {
      expect(s.result.code).toBe(0);
      expect(s.result.stdout).toContain(
        `mail: smtp://u:***@127.0.0.1:${port} from erp@example.com`,
      );
    } finally {
      await s.close?.();
    }
  }, 30_000);
});
