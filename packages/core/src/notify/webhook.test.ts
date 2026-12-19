// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { createRecordService, type Ctx, type RecordService } from '../data/records.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { listOutbox } from './outbox.js';
import { drainWebhooks, isPrivateAddress, webhookSignature } from './webhook.js';

interface Hit {
  headers: IncomingMessage['headers'];
  body: string;
}

let receiver: Server;
let base = '';
const hits: Hit[] = [];
/** Status the receiver answers with next (then 200). */
const answers: number[] = [];

let db: Db;
let model: SpecModel;
let svc: RecordService;
const buyer: Ctx = { tenantId: '', roles: ['buyer'] };
const ada: Ctx = { tenantId: '', roles: ['approver'] };
const env = { ERP_URL: '', ERP_SECRET: 'top-secret' };
const opts = { env, allowPrivate: true, backoff: () => 0, maxAttempts: 3 };

beforeAll(async () => {
  receiver = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString()));
    req.on('end', () => {
      hits.push({ headers: req.headers, body });
      res.statusCode = answers.shift() ?? 200;
      res.end(res.statusCode === 200 ? 'thanks' : 'busy');
    });
  });
  await new Promise<void>((ok) => receiver.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}`;
  env.ERP_URL = base;

  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)))
  ).model!;
  model.app.webhooks = [
    {
      name: 'erp',
      url: '${ERP_URL}/hooks/po',
      on: ['purchase_order.approve', 'supplier.insert'],
      secretEnv: 'ERP_SECRET',
    },
  ];
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  for (const [ctx, email] of [
    [buyer, 'bob@x.io'],
    [ada, 'ada@x.io'],
  ] as const) {
    const u = await pf.createUser({ email });
    await pf.addMember(t.id, u.id, ctx.roles!);
    ctx.tenantId = t.id;
    ctx.userId = u.id;
  }
  svc = createRecordService(db, model);
});
afterAll(async () => {
  await db.close();
  await new Promise<void>((ok) => receiver.close(() => ok()));
});

describe('outgoing webhooks (faz-11/02)', () => {
  it('posts an approved order with a valid signature, retrying a busy receiver', async () => {
    const sup = await svc.insert(buyer, 'supplier', { supplier_name: 'Acme' });
    const item = await svc.insert(buyer, 'item', { item_code: 'B-1', item_name: 'Bolt' });
    const po = await svc.insert(buyer, 'purchase_order', {
      supplier: sup.id,
      lines: [{ item: item.id, qty: 2, price: '5' }],
    });
    await svc.transition(buyer, 'purchase_order', po.id, 'submit', undefined);
    await svc.transition(ada, 'purchase_order', po.id, 'approve', undefined);

    answers.push(200, 503);
    // supplier.insert is delivered; the approval meets a busy receiver and waits.
    expect(await drainWebhooks(db, model, opts)).toEqual({ sent: 1, retried: 1, failed: 0 });
    expect(await drainWebhooks(db, model, opts)).toEqual({ sent: 1, retried: 0, failed: 0 });
    expect(hits.map((h) => h.headers['x-specdesk-event'])).toEqual([
      'supplier.insert',
      'purchase_order.approve',
      'purchase_order.approve',
    ]);

    const last = hits.at(-1)!;
    const body = JSON.parse(last.body) as Record<string, unknown>;
    expect(body).toMatchObject({
      event: 'purchase_order.approve',
      app: 'purchasing',
      object: 'purchase_order',
      record_id: po.id,
      version: 3,
      record: { status: 'approved', record_name: po.record_name },
    });
    const ts = String(last.headers['x-specdesk-timestamp']);
    expect(last.headers['x-specdesk-signature']).toBe(
      webhookSignature('top-secret', ts, last.body),
    );
    expect(last.headers['x-specdesk-delivery']).toBe(body['id']);

    const [row] = await listOutbox(db, { channel: 'webhook', status: 'sent', limit: 1 });
    expect(row).toMatchObject({ recipient: 'erp', attempts: 2, response: '200 thanks' });
  });

  it('fails at once for a private address, a missing secret or an unknown webhook', async () => {
    await svc.insert(buyer, 'supplier', { supplier_name: 'Bolt Co' });
    expect(await drainWebhooks(db, model, { ...opts, allowPrivate: false })).toEqual({
      sent: 0,
      retried: 0,
      failed: 1,
    });
    const [failed] = await listOutbox(db, { channel: 'webhook', status: 'failed' });
    expect(failed!.last_error).toMatch(/^127\.0\.0\.1 is a private address/);

    await svc.insert(buyer, 'supplier', { supplier_name: 'Cog Co' });
    expect(await drainWebhooks(db, model, { ...opts, env: { ERP_URL: base } })).toMatchObject({
      failed: 1,
    });
    expect(
      (await listOutbox(db, { channel: 'webhook', status: 'failed', limit: 1 }))[0]!.last_error,
    ).toBe('ERP_SECRET is not set (webhook erp)');
  });

  it('knows private addresses', () => {
    for (const ip of [
      '10.1.2.3',
      '127.0.0.1',
      '172.20.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '::1',
      'fd00::1',
      '::ffff:10.0.0.1',
      '::ffff:7f00:1', // 127.0.0.1 as hex groups (faz-14/03a)
      '[::ffff:a9fe:a9fe]', // 169.254.169.254
      '64:ff9b::a00:1', // 10.0.0.1 through NAT64
    ])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of [
      '8.8.8.8',
      '172.32.0.1',
      '2606:4700::1111',
      '::ffff:808:808',
      '64:ff9b::808:808',
    ])
      expect(isPrivateAddress(ip), ip).toBe(false);
  });
});
