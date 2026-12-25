// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { uuidv7 } from '../data/uuid.js';
import { createPlatform, ensurePlatformSchema } from '../platform/index.js';
import {
  drainOutbox,
  listOutbox,
  mailText,
  queuedEmails,
  retryOutbox,
  type MailMessage,
} from './outbox.js';

let db: Db;
let tenant: string;

beforeAll(async () => {
  db = await testDb();
  await ensurePlatformSchema(db);
  tenant = (await createPlatform(db).createTenant('T')).id;
});
afterAll(() => db.close());

async function queue(recipient: string, lang: string | null = null) {
  await db.query(sql`INSERT INTO sd_core.outbox
    (id, tenant_id, channel, recipient, subject, body, link, lang)
    VALUES (${uuidv7()}, ${tenant}, 'email', ${recipient}, 'PO-1 needs approval',
      'PO-1 needs approval', '/purchase_order/1', ${lang})`);
}

describe('outbox sender (faz-11/01)', () => {
  it('writes the body with a link in the recipient language', () => {
    const row = { body: 'PO-1 was approved', link: '/po/1', lang: 'tr' };
    expect(mailText(row, 'https://erp.example.com')).toBe(
      'PO-1 was approved\n\nAç: https://erp.example.com/po/1\n',
    );
    expect(mailText({ ...row, lang: null })).toBe('PO-1 was approved\n\nOpen: /po/1\n');
    expect(mailText({ ...row, link: null })).toBe('PO-1 was approved');
  });

  it('sends due rows once, retries failures with backoff and ends them as failed', async () => {
    await queue('ok@x.io', 'tr');
    await queue('bad@x.io');
    expect(await queuedEmails(db)).toBe(2);
    const sent: MailMessage[] = [];
    const send = async (m: MailMessage) => {
      if (m.to.startsWith('bad')) throw new Error('550 mailbox unavailable');
      sent.push(m);
    };
    const opts = { publicUrl: 'https://erp.example.com', maxAttempts: 2, backoff: () => 0 };
    expect(await drainOutbox(db, send, opts)).toEqual({ sent: 1, retried: 1, failed: 0 });
    expect(sent).toEqual([
      {
        to: 'ok@x.io',
        subject: 'PO-1 needs approval',
        text: 'PO-1 needs approval\n\nAç: https://erp.example.com/purchase_order/1\n',
      },
    ]);
    // Nothing is sent twice; the failed row comes back once its wait is over.
    expect(await drainOutbox(db, send, opts)).toEqual({ sent: 0, retried: 0, failed: 1 });
    expect(await drainOutbox(db, send, opts)).toEqual({ sent: 0, retried: 0, failed: 0 });
    const [failed] = await listOutbox(db, { status: 'failed' });
    expect(failed).toMatchObject({
      recipient: 'bad@x.io',
      attempts: 2,
      last_error: '550 mailbox unavailable',
    });
    expect((await listOutbox(db, { status: 'sent' })).map((r) => r.recipient)).toEqual(['ok@x.io']);

    expect(await retryOutbox(db)).toBe(1);
    expect(await drainOutbox(db, async () => {}, opts)).toEqual({ sent: 1, retried: 0, failed: 0 });
    expect(await queuedEmails(db)).toBe(0);
  });

  it('keeps a file that did not go for a week', async () => {
    await queue('late@x.io');
    await db.query(sql`UPDATE sd_core.outbox SET status = 'failed', file = ${new Uint8Array([1])},
      next_attempt_at = now() - interval '6 days' WHERE recipient = 'late@x.io'`);
    const left = () => db.query(sql`SELECT 1 FROM sd_core.outbox WHERE recipient = 'late@x.io'`);
    await drainOutbox(db, async () => {});
    expect(await left()).toHaveLength(1);
    await db.query(sql`UPDATE sd_core.outbox SET next_attempt_at = now() - interval '8 days'
      WHERE recipient = 'late@x.io'`);
    await drainOutbox(db, async () => {});
    expect(await left()).toEqual([]);
  });

  it('waits for the backoff before the next attempt', async () => {
    await queue('later@x.io');
    const fail = async () => {
      throw new Error('timeout');
    };
    expect(await drainOutbox(db, fail, { backoff: () => 3600 })).toEqual({
      sent: 0,
      retried: 1,
      failed: 0,
    });
    expect(await drainOutbox(db, async () => {})).toEqual({ sent: 0, retried: 0, failed: 0 });
    expect(await queuedEmails(db)).toBe(1);
  });
});
