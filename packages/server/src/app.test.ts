// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { applyMigration, createPlatform, testDb, toPhysical, type Db } from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UI_CSP, createServer } from './app.js';

let db: Db;
let app: FastifyInstance;
let model: SpecModel;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  const r = await loadSpecDir(
    fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
  );
  model = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  const other = await pf.createTenant('Other');
  for (const role of ['buyer', 'requester', 'approver']) {
    const u = await pf.createUser({ email: `${role}@acme.test` });
    await pf.addMember(t.id, u.id, [role]);
    tokens[role] = (await pf.issueToken(t.id, u.id, { kind: 'api_key' })).token;
  }
  const o = await pf.createUser({ email: 'buyer@other.test' });
  await pf.addMember(other.id, o.id, ['buyer']);
  tokens['other'] = (await pf.issueToken(other.id, o.id, { kind: 'session' })).token;
  app = await createServer({ db, model });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

type Res = { status: number; body: Record<string, unknown>; headers: Record<string, unknown> };
async function call(
  as: string | undefined,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Res> {
  const h: Record<string, string> = { ...headers };
  if (as) h['authorization'] = `Bearer ${tokens[as] ?? as}`;
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: h,
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
  return { status: r.statusCode, body: r.body ? r.json() : {}, headers: r.headers };
}
const firstError = (r: Res): string => {
  const e = (r.body['errors'] as { target: string; code: string; message: string }[])[0]!;
  return `${r.status} ${e.target} ${e.code} ${e.message}`;
};

describe('REST API', () => {
  it('requires a valid token', async () => {
    expect(firstError(await call(undefined, 'GET', '/item'))).toBe('401 token AU001 no token');
    expect(firstError(await call('sdk_nope', 'GET', '/item'))).toBe(
      '401 token AU001 token is invalid or expired',
    );
    const cookie = await app.inject({
      method: 'GET',
      url: '/api/v1/item',
      headers: { cookie: `x=1; sd_session=${tokens['other']}` },
    });
    expect(cookie.statusCode).toBe(200);
  });

  it('serves the canonical model', async () => {
    const r = await call('buyer', 'GET', '/_spec');
    expect(r.status).toBe(200);
    expect(r.body['app']).toMatchObject({ name: 'purchasing' });
    const o = await call('buyer', 'GET', '/openapi.json');
    expect(o.body).toMatchObject({ openapi: '3.1.0', servers: [{ url: '/api/v1' }] });
  });

  it('runs create, read, update, delete and history', async () => {
    const c = await call('buyer', 'POST', '/item', {
      item_code: 'BOLT-1',
      item_name: 'Bolt',
      unit: 'pcs',
    });
    expect(c.status).toBe(201);
    const item = c.body['data'] as { id: string; version: number };
    expect(c.headers['etag']).toBe('"1"');

    const g = await call('requester', 'GET', `/item/${item.id}`);
    expect(g.status).toBe(200);
    expect(g.body['data']).toMatchObject({ item_code: 'BOLT-1' });

    const p = await call(
      'buyer',
      'PATCH',
      `/item/${item.id}`,
      { item_name: 'Hex bolt' },
      {
        'if-match': '"1"',
      },
    );
    expect(p.status).toBe(200);
    expect(p.body['data']).toMatchObject({ item_name: 'Hex bolt', version: 2 });

    const stale = await call('buyer', 'PATCH', `/item/${item.id}`, { version: 1, unit: 'kg' });
    expect(firstError(stale)).toBe(`409 item DA004 record ${item.id} is at version 2, not 1`);
    const noVersion = await call('buyer', 'PATCH', `/item/${item.id}`, { unit: 'kg' });
    expect(firstError(noVersion)).toBe('428 item.version AP002 PATCH needs the record version');

    const h = await call('buyer', 'GET', `/item/${item.id}/history`);
    expect((h.body['data'] as { action: string }[]).map((e) => e.action)).toEqual([
      'update',
      'insert',
    ]);

    expect(
      (await call('buyer', 'DELETE', `/item/${item.id}`, undefined, { 'if-match': '2' })).status,
    ).toBe(204);
    expect(firstError(await call('buyer', 'GET', `/item/${item.id}`))).toBe(
      `404 item DA003 record ${item.id} not found`,
    );
  });

  it('takes a link as a record name, title or unique value (faz-10/03)', async () => {
    const sup = await call('buyer', 'POST', '/supplier', {
      supplier_name: 'Keyed Co',
      tax_id: 'TX-77',
    });
    await call('buyer', 'POST', '/item', { item_code: 'KEY-1', item_name: 'Key', unit: 'pcs' });
    const supplierId = (sup.body['data'] as { id: string }).id;
    const po = await call('buyer', 'POST', '/purchase_order', {
      supplier: 'tx-77',
      lines: [{ item: 'KEY-1', qty: '2', price: '3' }],
    });
    expect(po.status).toBe(201);
    expect(po.body['data']).toMatchObject({ supplier: supplierId });
    const bad = await call('buyer', 'POST', '/purchase_order', {
      supplier: 'Nobody Ltd',
      lines: [{ item: 'KEY-1', qty: '1', price: '1' }],
    });
    expect(firstError(bad)).toBe("422 purchase_order.supplier DV019 no supplier 'Nobody Ltd'");
  });

  it('lists with the query language', async () => {
    for (const code of ['A-1', 'A-2', 'B-1']) {
      await call('buyer', 'POST', '/item', { item_code: code, item_name: code, unit: 'pcs' });
    }
    const r = await call('buyer', 'GET', '/item?item_code[like]=A-*&sort=-item_code&limit=1');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ total: 2, limit: 1, offset: 0 });
    expect((r.body['data'] as { item_code: string }[]).map((d) => d.item_code)).toEqual(['A-2']);
    const bad = await call('buyer', 'GET', '/item?item_kode=A&limit=0');
    expect(bad.status).toBe(422);
    expect((bad.body['errors'] as { code: string }[]).map((e) => e.code)).toEqual([
      'QL001',
      'QL005',
    ]);
  });

  it('searches with q= (faz-16/01)', async () => {
    for (const [code, name] of [
      ['Q-1', 'Steel bolt M8'],
      ['Q-2', 'Bolt cutter'],
      ['Q-3', 'Steel nut'],
    ]) {
      await call('buyer', 'POST', '/item', { item_code: code, item_name: name, unit: 'pcs' });
    }
    const codes = async (qs: string) =>
      ((await call('buyer', 'GET', `/item?${qs}`)).body['data'] as { item_code: string }[]).map(
        (d) => d.item_code,
      );
    expect(await codes('q=bolt')).toEqual(['Q-2', 'Q-1']);
    expect(await codes('q=STEEL%20bolt')).toEqual(['Q-1']);
    expect(await codes('q=q-3')).toEqual(['Q-3']);
    const agg = await call('buyer', 'GET', '/item/_aggregate?q=steel&count');
    expect(agg.body['data']).toEqual([{ key: null, values: [2] }]);
  });

  it('searches across objects with /_search (faz-16/02)', async () => {
    const groups = async (as: string, qs: string) =>
      (await call(as, 'GET', `/_search?${qs}`)).body['data'] as {
        object: string;
        total: number;
        hits: { title: string; match?: { field: string; text: string } }[];
      }[];
    const steel = await groups('buyer', 'q=steel');
    expect(steel.map((g) => [g.object, g.total, g.hits.map((h) => h.title)])).toEqual([
      ['item', 2, ['Steel nut', 'Steel bolt M8']], // both start with it: newest first
    ]);
    expect((await groups('buyer', 'q=steel&limit=1'))[0]!.hits).toHaveLength(1);
    expect((await groups('buyer', 'q=q-3'))[0]!.hits[0]).toMatchObject({
      title: 'Steel nut',
      match: { field: 'item_code', text: 'Q-3' },
    });
    expect(await groups('other', 'q=steel')).toEqual([]);
    expect(await groups('buyer', 'q=%20')).toEqual([]);
    expect(firstError(await call('buyer', 'GET', '/_search?q=x&limit=99'))).toBe(
      "422 limit QL005 invalid limit '99'",
    );
  });

  it('maps errors to status codes with hints', async () => {
    const v = await call('buyer', 'POST', '/item', { item_name: 'x' });
    expect(v.status).toBe(422);
    expect(v.body['errors']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'DV001',
          target: 'item.item_code',
          hint: expect.any(String),
        }),
      ]),
    );
    expect(firstError(await call('requester', 'POST', '/item', { item_code: 'R' }))).toBe(
      '403 item PE001 role(s) requester cannot create item',
    );
    expect(firstError(await call('buyer', 'GET', '/nothing'))).toBe(
      "404 nothing AP003 object 'nothing' is not in the spec",
    );
    expect(firstError(await call('buyer', 'GET', '/item/123'))).toBe(
      "404 item DA006 '123' is not a valid id",
    );
    const dup = await call('buyer', 'POST', '/item', {
      item_code: 'A-1',
      item_name: 'again',
      unit: 'pcs',
    });
    expect(dup.status).toBe(409);
    const notJson = await app.inject({
      method: 'POST',
      url: '/api/v1/item',
      headers: { authorization: `Bearer ${tokens['buyer']}`, 'content-type': 'application/json' },
      payload: '{bad',
    });
    expect(notJson.statusCode).toBe(400);
    expect(firstError(await call('buyer', 'POST', '/item', [1]))).toBe(
      '400 body AP001 body must be a JSON object',
    );
    expect((await app.inject({ method: 'GET', url: '/nowhere' })).statusCode).toBe(404);
  });

  it('keeps tenants apart', async () => {
    const r = await call('other', 'GET', '/item');
    expect(r.body).toMatchObject({ total: 0, data: [] });
  });
});

describe('serving the UI', () => {
  it('serves files and falls back to index.html for app routes', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'specdesk-ui-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
    const ui = await createServer({ db, model, uiDir: dir });
    try {
      const home = await ui.inject({ method: 'GET', url: '/' });
      expect(home.statusCode).toBe(200);
      expect(home.body).toContain('id="root"');
      const route = await ui.inject({ method: 'GET', url: '/purchase_order/123?x=1' });
      expect(route.headers['content-type']).toContain('text/html');
      expect(route.body).toContain('id="root"');
      const js = await ui.inject({ method: 'GET', url: '/assets/app.js' });
      expect(js.headers['content-type']).toContain('javascript');
      const api = await ui.inject({ method: 'GET', url: '/api/v1/item' });
      expect(api.statusCode).toBe(401);
      const missing = await ui.inject({ method: 'GET', url: '/api/v1/_auth/nope' });
      expect(missing.headers['content-type']).toContain('application/json');
      // faz-14/03b: pages get the UI policy; every answer gets nosniff and a referrer policy.
      for (const page of [home, route]) {
        expect(page.headers['content-security-policy']).toBe(UI_CSP);
        expect(page.headers['x-frame-options']).toBe('DENY');
      }
      expect(UI_CSP).toContain("script-src 'self';");
      expect(UI_CSP).toContain("frame-ancestors 'none'");
      for (const r of [home, js, api, missing]) {
        expect(r.headers['x-content-type-options']).toBe('nosniff');
        expect(r.headers['referrer-policy']).toBe('same-origin');
      }
      expect(js.headers['content-security-policy']).toBeUndefined();
      expect(api.headers['content-security-policy']).toBeUndefined();
    } finally {
      await ui.close();
    }
  });
});

describe('saved filters API', () => {
  it('keeps filters per user, shares within the tenant and checks sharing', async () => {
    const own = await call('buyer', 'POST', '/_views/filters', {
      object: 'purchase_order',
      name: 'Drafts',
      query: 'status=draft',
    });
    expect(own.status).toBe(201);
    const shared = await call('buyer', 'POST', '/_views/filters', {
      object: 'purchase_order',
      name: 'Sent',
      query: 'status=sent&sort=-order_date',
      shared: true,
    });
    expect(shared.body['data']).toMatchObject({ shared: true, mine: true });
    const names = async (as: string) =>
      (
        (await call(as, 'GET', '/_views/filters?object=purchase_order')).body['data'] as {
          name: string;
        }[]
      ).map((f) => f.name);
    expect(await names('buyer')).toEqual(['Drafts', 'Sent']);
    expect(await names('requester')).toEqual(['Sent']);
    expect(await names('other')).toEqual([]);

    expect(
      firstError(
        await call('requester', 'POST', '/_views/filters', {
          object: 'purchase_order',
          name: 'Mine',
          query: '',
          shared: true,
        }),
      ),
    ).toBe('403 filter.shared PL007 sharing needs a role that may create purchase_order');
    expect(
      firstError(
        await call('buyer', 'POST', '/_views/filters', {
          object: 'purchase_order',
          name: 'drafts',
          query: '',
        }),
      ),
    ).toBe("409 filter.name PL002 a filter named 'drafts' exists");
    const id = (shared.body['data'] as { id: string }).id;
    expect((await call('requester', 'DELETE', `/_views/filters/${id}`)).status).toBe(404);
    const renamed = await call('buyer', 'PATCH', `/_views/filters/${id}`, { name: 'Sent POs' });
    expect(renamed.body['data']).toMatchObject({ name: 'Sent POs', shared: true });
    expect((await call('buyer', 'DELETE', `/_views/filters/${id}`)).status).toBe(204);
    expect(await names('requester')).toEqual([]);
  });

  it('saves list views with columns and a default per user (faz-16/03a)', async () => {
    const v = await call('buyer', 'POST', '/_views/filters', {
      object: 'item',
      name: 'Codes',
      query: 'sort=item_code',
      columns: ['item_code', { field: 'item_name', width: 240 }],
      density: 'compact',
      shared: true,
    });
    expect(v.status).toBe(201);
    const id = (v.body['data'] as { id: string }).id;
    expect(
      firstError(
        await call('buyer', 'PATCH', `/_views/filters/${id}`, { columns: ['lines', 'nope'] }),
      ),
    ).toBe("422 filter.columns PL008 'lines' is not a column of item");
    const d = await call('requester', 'POST', `/_views/filters/${id}/default`);
    expect(d.body['data']).toMatchObject({ default: true, mine: false, density: 'compact' });
    const list = async (as: string) =>
      (await call(as, 'GET', '/_views/filters?object=item')).body['data'] as {
        name: string;
        default: boolean;
      }[];
    expect((await list('requester')).find((f) => f.name === 'Codes')?.default).toBe(true);
    expect((await list('buyer')).find((f) => f.name === 'Codes')?.default).toBe(false);
    expect((await call('requester', 'DELETE', '/_views/default?object=item')).status).toBe(204);
    expect((await list('requester')).find((f) => f.name === 'Codes')?.default).toBe(false);
  });
});

describe('aggregate API', () => {
  it('groups permitted rows and reports bad parameters', async () => {
    const item = await call('buyer', 'POST', '/item', { item_code: 'AGG-1', item_name: 'Agg' });
    const itemId = (item.body['data'] as { id: string }).id;
    for (const subject of ['Gloves', 'Boots']) {
      const r = await call('requester', 'POST', '/purchase_request', {
        subject,
        lines: [{ item: itemId, qty: 2, estimated_price: '5.00' }],
      });
      expect(r.status).toBe(201);
    }
    const groups = await call(
      'requester',
      'GET',
      '/purchase_request/_aggregate?group=status&count&sum=estimated_total',
    );
    // Computed totals are stored (2 x 5.00 per request).
    expect(groups.body['data']).toEqual([{ key: 'draft', values: [2, '20.0000'] }]);
    expect(
      (await call('other', 'GET', '/purchase_request/_aggregate?group=status')).body['data'],
    ).toEqual([]);
    expect(
      (await call('buyer', 'GET', '/purchase_order/_aggregate?group=order_date&by=month&count'))
        .status,
    ).toBe(200);
    expect(firstError(await call('buyer', 'GET', '/purchase_request/_aggregate?sum=subject'))).toBe(
      "422 sum QL006 'subject' is not a number field",
    );
    expect(firstError(await call('buyer', 'GET', '/ghost/_aggregate'))).toMatch(/^404 ghost AP003/);
  });
});

describe('report API', () => {
  it('runs a report view with runtime filters and refuses other views', async () => {
    const r = await call('buyer', 'GET', '/_reports/purchase_order/spend?status=draft');
    expect(r.status).toBe(200);
    expect(r.body['data']).toMatchObject({
      object: 'purchase_order',
      view: 'spend',
      filter: 'status=draft',
      truncated: false,
    });
    const data = r.body['data'] as { rows: unknown[]; totals: unknown[] };
    expect(data.totals).toHaveLength(2);
    expect(firstError(await call('buyer', 'GET', '/_reports/purchase_order/list'))).toBe(
      "404 purchase_order.list AP003 no report 'list' on purchase_order",
    );
    expect(firstError(await call('buyer', 'GET', '/_reports/purchase_order/spend?sort=x'))).toBe(
      "422 sort QL006 'sort' does not apply to a report",
    );
    expect((await call(undefined, 'GET', '/_reports/purchase_order/spend')).status).toBe(401);
  });
});
