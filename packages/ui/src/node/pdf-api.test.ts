// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import { resolve } from 'node:path';
import {
  applyMigration,
  createPlatform,
  memoryStore,
  testDb,
  toPhysical,
  type Db,
  type Hooks,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpecDir } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPdfRenderer, pdfPageCount } from './pdf.js';

const EXAMPLE = resolve(import.meta.dirname, '../../../../examples/purchasing');
let db: Db;
let app: Awaited<ReturnType<typeof createServer>>;
let item = '';
const tokens: Record<string, string> = {};

beforeAll(async () => {
  const model = (await loadSpecDir(EXAMPLE)).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  for (const who of ['requester', 'requester2', 'buyer']) {
    const u = await pf.createUser({ email: `${who}@acme.test` });
    await pf.addMember(t.id, u.id, [who === 'requester2' ? 'requester' : who]);
    tokens[who] = (await pf.issueToken(t.id, u.id, { kind: 'api_key' })).token;
  }
  // A hook that files every new request as a PDF in its attachments (D-114).
  const hooks: Hooks = new Map([
    [
      'purchase_request',
      {
        after_save: [
          {
            name: 'file_pdf',
            fn: async (ctx, doc, prev) => {
              if (prev) return;
              await ctx.attachPdf!('attachments', { lang: 'tr' });
              expect(doc['id']).toBeTypeOf('string');
            },
          },
        ],
      },
    ],
  ]);
  app = await createServer({
    db,
    model,
    hooks,
    files: memoryStore(),
    pdf: createPdfRenderer(model, EXAMPLE),
  });
  const i = await call('buyer', 'POST', '/item', { item_code: 'PEN', item_name: 'Kalem' });
  item = (i.json() as { data: { id: string } }).data.id;
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = (as: string, method: 'GET' | 'POST', url: string, body?: unknown) =>
  app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${tokens[as]}` },
    ...(body === undefined ? {} : { payload: body as object }),
  });

async function newRequest(subject: string): Promise<string> {
  const r = await call('requester', 'POST', '/purchase_request', {
    subject,
    lines: [{ item, qty: '2' }],
  });
  expect(r.statusCode).toBe(201);
  return (r.json() as { data: { id: string } }).data.id;
}

describe('PDF over the API', () => {
  it('serves a record as PDF with the read permission of the record', async () => {
    const id = await newRequest('Şirket kalemleri');
    const r = await call('requester', 'GET', `/purchase_request/${id}/pdf?paper=Letter`);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['content-disposition']).toMatch(
      /^inline; filename\*=UTF-8''PR-\d{4}-\d{5}\.pdf$/,
    );
    expect(r.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdfPageCount(r.rawPayload)).toBe(1);
    expect(r.rawPayload.toString('latin1')).toContain('/MediaBox [0 0 612 792]');
    // `only: own`: another requester does not see it.
    expect((await call('requester2', 'GET', `/purchase_request/${id}/pdf`)).statusCode).toBe(404);
    expect((await call('buyer', 'GET', `/purchase_request/${id}/pdf`)).statusCode).toBe(200);
  });

  it('refuses unknown views, languages and papers', async () => {
    const id = await newRequest('Pens');
    const err = async (url: string) => {
      const r = await call('requester', 'GET', url);
      const e = (r.json() as { errors: { target: string; code: string }[] }).errors[0]!;
      return `${r.statusCode} ${e.target} ${e.code}`;
    };
    expect(await err(`/purchase_request/${id}/pdf/nope`)).toBe('404 purchase_request.nope AP003');
    expect(await err(`/purchase_request/${id}/pdf?lang=de`)).toBe('400 lang AP001');
    expect(await err(`/purchase_request/${id}/pdf?paper=A3`)).toBe('400 paper AP001');
    expect((await call('requester', 'GET', `/purchase_order/${id}/pdf`)).statusCode).toBe(404);
  });

  it('prints several records as one PDF, all of them or none (D-319)', async () => {
    const [a, b] = [await newRequest('Pens'), await newRequest('Paper')];
    const many = (as: string, body: unknown) => call(as, 'POST', '/purchase_request/_pdf', body);
    const r = await many('buyer', { ids: [a, b], lang: 'tr', paper: 'Letter' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(pdfPageCount(r.rawPayload)).toBe(2);
    // `only: own` holds for each of them.
    const other = await many('requester2', { ids: [a, b] });
    expect(other.statusCode).toBe(404);
    for (const [body, target] of [
      [{}, 'ids'],
      [{ ids: [] }, 'ids'],
      [{ ids: Array.from({ length: 501 }, () => a) }, 'ids'],
      [{ ids: [a], first: 2 }, 'first'],
      [{ ids: [a], view: 'nope' }, 'purchase_request.nope'],
    ] as const) {
      const bad = await many('buyer', body);
      expect(bad.statusCode).toBeLessThan(500);
      expect((bad.json() as { errors: { target: string }[] }).errors[0]!.target).toBe(target);
    }
  });

  it('lets a hook attach the PDF to the record', async () => {
    const id = await newRequest('Paper');
    const r = await call('requester', 'GET', `/purchase_request/${id}`);
    const doc = (r.json() as { data: Record<string, unknown> }).data;
    const files = doc['attachments'] as { id: string; name: string; type: string }[];
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({
      name: `${String(doc['record_name'])}.pdf`,
      type: 'application/pdf',
    });
    const f = await call(
      'requester',
      'GET',
      `/purchase_request/${id}/files/attachments/${files[0]!.id}`,
    );
    expect(f.statusCode).toBe(200);
    expect(f.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
