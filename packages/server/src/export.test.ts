// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createPlatform,
  createRecordService,
  exportRows,
  sql,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

let db: Db;
let app: FastifyInstance;
let model: SpecModel;
const tokens: Record<string, string> = {};
const ctxs: Record<string, Ctx> = {};

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  for (const who of ['buyer', 'requester', 'requester2']) {
    const role = who.replace(/\d$/, '');
    const u = await pf.createUser({ email: `${who}@acme.test` });
    await pf.addMember(t.id, u.id, [role]);
    tokens[who] = (await pf.issueToken(t.id, u.id, { kind: 'api_key' })).token;
    ctxs[who] = { tenantId: t.id, userId: u.id, roles: [role] };
  }
  app = await createServer({ db, model });
  const post = (as: string, object: string, payload: Record<string, unknown>) =>
    app
      .inject({
        method: 'POST',
        url: `/api/v1/${object}`,
        headers: { authorization: `Bearer ${tokens[as]}` },
        payload,
      })
      .then((r) => (r.json() as { data: { id: string } }).data.id);
  const sup = await post('buyer', 'supplier', { supplier_name: 'Bolt & Co, "Ltd"' });
  await post('buyer', 'item', {
    item_code: 'B-10',
    item_name: '=cmd|calc',
    unit: 'pcs',
    default_supplier: sup,
  });
  await post('buyer', 'item', { item_code: 'N-8', item_name: 'Nut\nM8', unit: 'kg' });
  const item = await post('buyer', 'item', { item_code: 'X-1', item_name: 'X', unit: 'pcs' });
  for (const who of ['requester', 'requester2'])
    await post(who, 'purchase_request', {
      subject: `Need of ${who}`,
      lines: [{ item, qty: '1' }],
    });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const get = (as: string, url: string) =>
  app.inject({
    method: 'GET',
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${tokens[as]}` },
  });

describe('export', () => {
  it('writes CSV with labels, link titles, quoting and formula guards', async () => {
    const r = await get(
      'buyer',
      '/item?format=csv&sort=item_code&columns=item_code,item_name,unit,default_supplier,active',
    );
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(r.headers['content-disposition']).toMatch(
      /^attachment; filename="item-\d{4}-\d\d-\d\d\.csv"$/,
    );
    const lines = r.body.replace(/^\ufeff/, '').split('\r\n');
    expect(lines[0]).toBe('Record,Code,Name,Unit,Default supplier,Active');
    expect(lines.slice(1, 4).map((l) => l.replace(/^[^,]+,/, ''))).toEqual([
      `B-10,'=cmd|calc,pcs,"Bolt & Co, ""Ltd""",true`,
      'N-8,"Nut\nM8",kg,,true',
      'X-1,X,pcs,,true',
    ]);
    const tr = await get('buyer', '/item?format=csv&lang=tr&columns=item_code&item_code=X-1');
    expect(tr.body.split('\r\n')[0]).toBe('\ufeffKayıt,Kod');
    const names = await get('buyer', '/item?format=csv&headers=names&columns=item_code');
    expect(names.body.split('\r\n')[0]).toBe('\ufeffrecord_name,item_code');
  });

  it('writes JSON with stored values and follows filters', async () => {
    const r = await get('buyer', '/item?format=json&unit=pcs&sort=item_code');
    const rows = JSON.parse(r.body) as Record<string, unknown>[];
    expect(rows.map((x) => x['item_code'])).toEqual(['B-10', 'X-1']);
    expect(typeof rows[0]!['default_supplier']).toBe('string');
    expect(Object.keys(rows[0]!).slice(0, 3)).toEqual(['id', 'record_name', 'item_code']);
    expect(JSON.parse((await get('buyer', '/item?format=json&unit=h')).body)).toEqual([]);
  });

  it('brings the rows of a table, of records the caller may read only', async () => {
    const csv = await get(
      'requester',
      '/purchase_request?format=csv&_lines=lines&headers=names&columns=subject,lines.item,lines.qty',
    );
    const [head, ...rows] = csv.body.trim().split('\r\n');
    expect(head).toBe('record_name,subject,lines.item,lines.qty');
    expect(rows).toEqual([expect.stringMatching(/^[^,]+,Need of requester,X,1\.?0*$/)]);
    const json = await get('requester', '/purchase_request?format=json&_lines=lines');
    expect((JSON.parse(json.body) as { lines: unknown }[])[0]!.lines).toEqual([
      expect.objectContaining({ qty: expect.stringMatching(/^1/) as string }),
    ]);
    const bad = await get('requester', '/purchase_request?format=csv&_lines=subject');
    expect([bad.statusCode, bad.body]).toEqual([422, expect.stringContaining('tables: lines')]);
    // Asked for by id, too.
    const all = (await get('buyer', '/purchase_request')).json() as { data: { id: string }[] };
    const records = createRecordService(db, model);
    const ids = all.data.map((r) => r.id);
    expect((await records.lines(ctxs['buyer']!, 'purchase_request', 'lines', ids)).size).toBe(2);
    expect((await records.lines(ctxs['requester']!, 'purchase_request', 'lines', ids)).size).toBe(
      1,
    );
  });

  it('applies permissions and own-row rules and reports bad requests', async () => {
    const mine = JSON.parse((await get('requester', '/purchase_request?format=json')).body) as {
      subject: string;
      lines?: unknown;
    }[];
    expect(mine.map((x) => x.subject)).toEqual(['Need of requester']);
    expect(mine[0]!.lines).toBeUndefined();
    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/item?format=csv' });
    expect(anonymous.statusCode).toBe(401);
    expect((await get('buyer', '/item?format=ods')).statusCode).toBe(400);
    const bad = await get('buyer', '/item?format=csv&columns=nope');
    expect(bad.statusCode).toBe(422);
    expect(bad.body).toContain('DA002');
  });

  it('imports CSV through the API, dry run first', async () => {
    const send = (q: string, body: string) =>
      app.inject({
        method: 'POST',
        url: `/api/v1/item/_import${q}`,
        headers: {
          authorization: `Bearer ${tokens['buyer']}`,
          'content-type': 'text/csv; charset=utf-8',
        },
        payload: body,
      });
    const csv = 'Code,Name,Unit\nI-1,Imported,kg\n';
    const dry = (await send('?dry_run=true&file=a.csv', csv)).json() as {
      data: { ok: boolean; inserted: number; text: string };
    };
    expect(dry.data).toMatchObject({ ok: true, inserted: 1 });
    expect(dry.data.text).toBe('dry run ok: 1 row(s), 1 to insert, 0 to update; nothing written');
    expect(JSON.parse((await get('buyer', '/item?format=json&item_code=I-1')).body)).toEqual([]);
    const real = (await send('', csv)).json() as { data: { text: string } };
    expect(real.data.text).toBe('ok: 1 row(s), 1 inserted, 0 updated');
    const up = (await send('?upsert=item_code', 'item_code,item_name\nI-1,Renamed\n')).json() as {
      data: { updated: number };
    };
    expect(up.data.updated).toBe(1);
    // The last one is taken back (faz-25/02b).
    const call = (method: 'GET' | 'POST', url: string, who = 'buyer') =>
      app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who]}` } });
    const list = (await call('GET', '/api/v1/item/_imports')).json() as {
      data: { id: string; updated: number }[];
    };
    expect(list.data).toMatchObject([{ updated: 1 }, { file: 'import.csv', inserted: 1 }]);
    const undo = `/api/v1/item/_imports/${list.data[0]!.id}/_undo`;
    expect((await call('POST', undo, 'requester')).statusCode).toBe(403);
    expect((await call('POST', undo)).json()).toMatchObject({ data: { ok: true, reset: 1 } });
    expect((await call('POST', undo)).statusCode).toBe(409);
    // With chosen columns and values (faz-25/02a).
    const chosen = async (payload: object) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/item/_import?dry_run=true',
        headers: { authorization: `Bearer ${tokens['buyer']}` },
        payload,
      });
    const foreign = 'No;What;Unit;Shelf\nI-2;Foreign;boxes;A\n';
    const columns = { No: 'item_code', What: 'item_name', Shelf: null };
    const fits = await chosen({ csv: foreign, columns, values: { unit: { boxes: 'pcs' } } });
    expect(fits.json()).toMatchObject({ data: { ok: true, inserted: 1 } });
    expect((await chosen({ csv: foreign, columns })).json()).toMatchObject({
      data: { ok: false, unmatched: [{ field: 'unit', value: 'boxes' }] },
    });
    for (const bad of [{}, { csv: '', columns: { a: 1 } }, { csv: '', values: { unit: 'x' } }])
      expect((await chosen(bad)).statusCode).toBe(400);
    const denied = await app.inject({
      method: 'POST',
      url: '/api/v1/item/_import',
      headers: { authorization: `Bearer ${tokens['requester']}`, 'content-type': 'text/csv' },
      payload: csv,
    });
    expect((denied.json() as { data: { text: string } }).data.text).toMatch(
      /^import\.csv:2 item PE001/,
    );
  });

  it('sends an Excel file and takes it back, with chosen columns too', async () => {
    const res = await app.inject({
      url: '/api/v1/item?format=xlsx&columns=item_code,item_name,unit&headers=names',
      headers: { authorization: `Bearer ${tokens['buyer']}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/item-.*\.xlsx"$/);
    const type = String(res.headers['content-type']);
    expect(type).toContain('spreadsheetml.sheet');
    const send = (contentType: string, payload: Buffer | string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/item/_import?dry_run=true&upsert=item_code&file=a.xlsx',
        headers: { authorization: `Bearer ${tokens['buyer']}`, 'content-type': contentType },
        payload,
      });
    const raw = await send(type, res.rawPayload);
    expect(raw.json()).toMatchObject({ data: { ok: true, inserted: 0 } });
    const chosen = await send(
      'application/json',
      JSON.stringify({ xlsx: res.rawPayload.toString('base64'), columns: { item_name: null } }),
    );
    expect(chosen.json()).toMatchObject({
      data: { ok: true, columns: [{}, {}, { left: true }, {}] },
    });
    expect((await send(type, Buffer.from('PKxx'))).json()).toMatchObject({
      data: { ok: false, issues: [{ target: 'file', code: 'IM008' }] },
    });
    const denied = await get('requester', '/purchase_order?format=xlsx&columns=nope');
    expect(denied.statusCode).toBe(422);
  });

  it('streams 10 000 rows page by page', async () => {
    await db.query(sql`
      INSERT INTO app_purchasing.item (id, tenant_id, record_name, created_by, item_code, item_name, unit, active)
      SELECT gen_random_uuid(), tenant_id, 'BULK-' || g, created_by, 'BULK-' || g, 'Bulk ' || g, 'pcs', true
      FROM app_purchasing.item, generate_series(1, 10000) g WHERE item_code = 'X-1'`);
    const records = createRecordService(db, model);
    let reads = 0;
    const counting = {
      ...records,
      list: (...a: Parameters<typeof records.list>) => (reads++, records.list(...a)),
    };
    let chunks = 0;
    let lines = 0;
    let biggest = 0;
    for await (const c of exportRows(
      counting,
      model,
      ctxs['buyer']!,
      'item',
      { filter: { unit: 'pcs' } },
      { format: 'csv', columns: ['item_code'] },
    )) {
      chunks++;
      biggest = Math.max(biggest, c.length);
      lines += c.split('\r\n').length - 1;
    }
    expect(lines).toBe(1 + 10002);
    // The head goes with the first rows (D-343).
    expect(chunks).toBe(21);
    expect(reads).toBe(21);
    expect(biggest).toBeLessThan(500 * 40);
    const r = await get('buyer', '/item?format=csv&columns=item_code');
    expect(r.body.split('\r\n').length - 2).toBe(10004); // + the imported item
  });
});
