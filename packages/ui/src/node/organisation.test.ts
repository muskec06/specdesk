// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** Two organisations in one app, each with its own letterhead (faz-25/04). */
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import {
  applyMigration,
  createPlatform,
  drainOutbox,
  sql,
  testDb,
  toPhysical,
  uuidv7,
  type Db,
  type MailMessage,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadPrintView } from '../model/print.js';
import { renderPrint } from '../text/render.js';
import { createPdfRenderer } from './pdf.js';
import { createRecordSource } from './record-source.js';

const EXAMPLE = resolve(import.meta.dirname, '../../../../examples/purchasing');

/** A PNG of one color; `claim` writes another size into its header. */
function png(width: number, height: number, claim = [width, height]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(claim[0]!, 0);
  head.writeUInt32BE(claim[1]!, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.alloc((width * 3 + 1) * height, 80))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

let db: Db;
let model: SpecModel;
let app: Awaited<ReturnType<typeof createServer>>;
const tokens: Record<string, string> = {};
const tenants: Record<string, string> = {};
const users: Record<string, string> = {};

beforeAll(async () => {
  model = (await loadSpecDir(EXAMPLE)).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  for (const org of ['acme', 'beta']) {
    const t = await pf.createTenant(org);
    tenants[org] = t.id;
    for (const role of ['admin', 'buyer']) {
      const u = await pf.createUser({ email: `${role}@${org}.test` });
      await pf.addMember(t.id, u.id, role === 'admin' ? ['admin', 'buyer'] : ['buyer']);
      users[`${org} ${role}`] = u.id;
      tokens[`${org} ${role}`] = (await pf.issueToken(t.id, u.id, { kind: 'session' })).token;
      tokens[`${org} ${role} key`] = (await pf.issueToken(t.id, u.id, { kind: 'api_key' })).token;
    }
  }
  app = await createServer({ db, model, pdf: createPdfRenderer(model, EXAMPLE) });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
const send = (as: string, method: Method, url: string, body?: object | Buffer) =>
  app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      authorization: `Bearer ${tokens[as]}`,
      ...(Buffer.isBuffer(body) ? { 'content-type': 'image/svg+xml' } : {}),
    },
    ...(body === undefined ? {} : { payload: body }),
  });
const problem = async (...a: Parameters<typeof send>) => {
  const r = await send(...a);
  const e = r.json<{ errors: { target: string; code: string }[] }>().errors[0]!;
  return `${r.statusCode} ${e.target} ${e.code}`;
};

let made = 0;
async function letterhead(org: string): Promise<{ lines: string[]; pdf: Buffer }> {
  const r = await send(`${org} buyer`, 'POST', '/supplier', {
    supplier_name: `Bolt ${++made}`,
  });
  const id = r.json<{ data: { id: string } }>().data.id;
  const ctx = { tenantId: tenants[org]!, userId: users[`${org} buyer`]!, roles: ['buyer'] };
  const vm = await loadPrintView(
    createRecordSource(db, model, ctx),
    model,
    'supplier',
    id,
    undefined,
    {
      lang: 'tr',
      roles: ['buyer'],
      userId: ctx.userId,
    },
  );
  const pdf = await send(`${org} buyer`, 'GET', `/supplier/${id}/pdf`);
  expect(pdf.statusCode).toBe(200);
  return { lines: renderPrint(vm!).split('\n'), pdf: pdf.rawPayload };
}

describe('details of the organisation', () => {
  it('prints the company of the app until an admin fills them in', async () => {
    const r = await send('beta buyer', 'GET', '/_organisation');
    expect(r.json()).toMatchObject({ data: { name: 'beta', filled: false, logo: null } });
    expect((await letterhead('beta')).lines[1]).toContain(model.app.company!.name);
  });

  it('gives each organisation its own letterhead, foot and logo', async () => {
    const details = {
      name: 'Acme Makina A.Ş.',
      address: 'Sanayi Cad. 5\r\nAnkara',
      tax_no: 'Ostim 1234567890',
      phone: '+90 312 000 00 00',
      website: 'acme.example',
    };
    const saved = await send('acme admin', 'PATCH', '/_organisation', details);
    expect(saved.json()).toMatchObject({
      data: { filled: true, address: 'Sanayi Cad. 5\nAnkara' },
    });
    const before = await letterhead('acme');
    expect(before.lines[1]).toBe('Acme Makina A.Ş. · Sanayi Cad. 5, Ankara');
    expect(before.lines.at(-1)).toBe(
      'foot: Vergi no: Ostim 1234567890 · +90 312 000 00 00 · acme.example',
    );

    const logo = png(40, 20);
    expect((await send('acme admin', 'PUT', '/_organisation/logo', logo)).statusCode).toBe(200);
    const after = await letterhead('acme');
    expect(after.lines[1]).toContain('logo of the organisation');
    expect(after.pdf.toString('latin1')).toContain('/Subtype /Image');
    expect(before.pdf.toString('latin1')).not.toContain('/Subtype /Image');
    const shown = await send('acme buyer', 'GET', '/_organisation/logo');
    expect([shown.headers['content-type'], shown.headers['x-content-type-options']]).toEqual([
      'image/png',
      'nosniff',
    ]);
    expect(shown.rawPayload.equals(logo)).toBe(true);
    const me = await send('acme buyer', 'GET', '/_auth/me');
    expect(me.json()).toMatchObject({ data: { tenant: { name: 'Acme Makina A.Ş.' } } });
    expect(me.json<{ data: { tenant: { logo: string } } }>().data.tenant.logo).toMatch(/^\w{16}$/);

    // The other organisation sees nothing of it.
    expect((await letterhead('beta')).lines[1]).toContain(model.app.company!.name);
    expect(await problem('beta buyer', 'GET', '/_organisation/logo')).toBe(
      '404 organisation.logo AP003',
    );
    const log = await db.query<{ tenant_id: string; changes: Record<string, unknown> }>(
      sql`SELECT tenant_id, changes FROM sd_core.audit WHERE object = '_organisation' ORDER BY id`,
    );
    expect(log.map((x) => x.tenant_id)).toEqual([tenants['acme'], tenants['acme']]);
    expect(log[0]!.changes['name']).toEqual(['acme', 'Acme Makina A.Ş.']);
  });

  it('puts the details into the footer of a print view', async () => {
    const text = 'Invoices to {company.name}, {company.tax_no}{company.email}.';
    const views = model.views!.map((v) =>
      v.name === 'order_print' ? { ...v, object: 'supplier', footer: { en: text } } : v,
    );
    const view = views.find((v) => v.name === 'order_print')!;
    Object.assign(view, { header: [], sections: [], tables: [], totals: [] });
    const list = (await send('acme buyer', 'GET', '/supplier')).json<{ data: { id: string }[] }>();
    const ctx = { tenantId: tenants['acme']!, userId: users['acme buyer']!, roles: ['buyer'] };
    const vm = await loadPrintView(
      createRecordSource(db, model, ctx),
      { ...model, views } as SpecModel,
      'supplier',
      list.data[0]!.id,
      'order_print',
      { lang: 'en', roles: ['buyer'], userId: ctx.userId },
    );
    expect(vm!.footer).toBe('Invoices to Acme Makina A.Ş., Ostim 1234567890.');
  });

  it('lets only a signed-in admin write, and checks what comes', async () => {
    const as = 'acme admin';
    const patch = (body: object, who = as) => problem(who, 'PATCH', '/_organisation', body);
    expect(await patch({ name: 'x' }, 'acme buyer')).toBe('403 organisation AU006');
    expect(await patch({ name: 'x' }, 'acme admin key')).toMatch(/^403 organisation/);
    expect(await problem('acme buyer', 'PUT', '/_organisation/logo', png(2, 2))).toMatch(/^403/);
    expect(await problem('acme buyer', 'DELETE', '/_organisation/logo')).toMatch(/^403/);
    expect(await patch({ name: ' ' })).toBe('422 name PL041');
    expect(await patch({ tax_no: 'a\nb' })).toBe('422 tax_no PL041');
    expect(await patch({ address: 'x'.repeat(501) })).toBe('422 address PL041');
    expect(await patch({ email: 'a@b.co, c@d.co' })).toBe('422 email PL041');
    expect(await patch({ website: 'javascript:alert(1)' })).toBe('422 website PL041');
    expect(await patch({ filled: 'x' })).toBe('400 filled AP001');
    const logo = (data: Buffer) => problem(as, 'PUT', '/_organisation/logo', data);
    expect(await logo(Buffer.from('<svg onload="x"/>'))).toBe('422 logo PL041');
    // A small file that says it is huge.
    expect(await logo(png(2, 2, [60_000, 60_000]))).toBe('422 logo PL041');
    expect(await logo(Buffer.alloc(600 * 1024, 1))).toMatch(/^413/);
  });

  it('prints without a logo that cannot be drawn', async () => {
    const broken = png(8, 8);
    broken.fill(0xff, 45, broken.length - 16);
    expect((await send('beta admin', 'PUT', '/_organisation/logo', broken)).statusCode).toBe(200);
    expect((await letterhead('beta')).pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const gone = await send('beta admin', 'DELETE', '/_organisation/logo');
    expect(gone.json()).toMatchObject({ data: { logo: null } });
  });

  it('signs the emails of the organisation', async () => {
    const queue = (org: string, html: string | null) =>
      db.query(sql`INSERT INTO sd_core.outbox
        (id, tenant_id, channel, recipient, subject, body, html)
        VALUES (${uuidv7()}, ${tenants[org]!}, 'email', ${`x@${org}.test`}, 's', 'Text', ${html})`);
    await queue('acme', null);
    await queue('acme', '<p>Report</p>');
    await db.query(sql`UPDATE sd_core.outbox SET status = 'sent' WHERE recipient NOT LIKE 'x@%'`);
    const sent: MailMessage[] = [];
    await drainOutbox(db, async (m) => void sent.push(m));
    expect(sent[0]).toEqual({
      to: 'x@acme.test',
      subject: 's',
      text: 'Text\n\nAcme Makina A.Ş.\n+90 312 000 00 00 · acme.example\n',
    });
    expect(sent[1]!.html).toMatch(/^<p><img src="cid:organisation-logo".*<p>Report<\/p>.*Acme/);
    expect(sent[1]!.attachments).toMatchObject([
      { filename: 'logo.png', cid: 'organisation-logo' },
    ]);
  });
});
