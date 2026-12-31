// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { SourceError } from './source.js';
import { createHttpSource } from './http-source.js';

type Seen = { url: string; method: string; headers: Record<string, string>; body?: string };

function fakeFetch(responses: [number, unknown][]): { fetch: typeof fetch; seen: Seen[] } {
  const seen: Seen[] = [];
  const fn = async (url: string | URL | Request, init: RequestInit = {}) => {
    seen.push({
      url: String(url),
      method: init.method ?? 'GET',
      headers: init.headers as Record<string, string>,
      ...(init.body ? { body: String(init.body) } : {}),
    });
    const [status, body] = responses.shift() ?? [500, {}];
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  };
  return { fetch: fn as typeof fetch, seen };
}

describe('createHttpSource', () => {
  it('calls the REST API with the token and maps bodies', async () => {
    const { fetch, seen } = fakeFetch([
      [200, { data: [{ id: 'a' }], total: 1, limit: 50, offset: 0 }],
      [201, { data: { id: 'b', version: 1 } }],
      [204, null],
      [200, { data: [{ id: 'u', email: 'u@x', full_name: null }] }],
    ]);
    const s = createHttpSource({ baseUrl: 'http://h/api/v1/', token: 'sdk_x', fetch });
    expect(await s.list('item', '?item_code[like]=A*')).toEqual({
      rows: [{ id: 'a' }],
      total: 1,
      limit: 50,
      offset: 0,
    });
    expect(await s.insert('item', { item_code: 'A' })).toEqual({ id: 'b', version: 1 });
    await s.remove('item', 'b', 1);
    await s.members();
    expect(seen.map((x) => `${x.method} ${x.url}`)).toEqual([
      'GET http://h/api/v1/item?item_code[like]=A*',
      'POST http://h/api/v1/item',
      'DELETE http://h/api/v1/item/b',
      'GET http://h/api/v1/_auth/members',
    ]);
    expect(seen[0]!.headers['authorization']).toBe('Bearer sdk_x');
    expect(seen[1]!.body).toBe('{"item_code":"A"}');
    expect(seen[2]!.headers['if-match']).toBe('"1"');
  });

  it('turns error bodies into SourceError and 404 on get into undefined', async () => {
    const { fetch } = fakeFetch([
      [
        422,
        {
          errors: [{ target: 'item.item_code', code: 'DV001', message: "'item_code' is required" }],
        },
      ],
      [404, { errors: [{ target: 'item', code: 'DA003', message: 'record x not found' }] }],
      [500, 'not json'],
    ]);
    const s = createHttpSource({ fetch });
    const e = await s.insert('item', {}).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(SourceError);
    expect((e as SourceError).status).toBe(422);
    expect((e as SourceError).lines()).toEqual(["item.item_code DV001 'item_code' is required"]);
    expect(await s.get('item', 'x')).toBeUndefined();
    await expect(s.me()).rejects.toThrow('status 500');
  });

  it('builds export and file addresses', () => {
    const s = createHttpSource({ baseUrl: '/api/v1' });
    expect(
      s.exportUrl!('item', 'unit=kg&limit=50&offset=100', {
        format: 'csv',
        columns: ['item_code', 'unit'],
        lang: 'tr',
      }),
    ).toBe('/api/v1/item?unit=kg&format=csv&columns=item_code%2Cunit&lang=tr');
    expect(s.fileUrl!('item', 'i1', 'image')).toBe('/api/v1/item/i1/files/image');
    expect(s.fileUrl!('item', 'i1', 'image', undefined, 'f1')).toBe(
      '/api/v1/item/i1/files/image?small=f1',
    );
    expect(s.fileUrl!('pr', 'r1', 'attachments', 'f1')).toBe('/api/v1/pr/r1/files/attachments/f1');
    expect(s.assetUrl!('assets/logo.svg')).toBe('/_app-assets/logo.svg');
    expect(s.pdfUrl!('po', 'p1', { view: 'order_print', lang: 'tr', paper: 'A4' })).toBe(
      '/api/v1/po/p1/pdf/order_print?lang=tr&paper=A4',
    );
    expect(createHttpSource({ baseUrl: 'http://h:1/api/v1/' }).assetUrl!('assets/a b.png')).toBe(
      'http://h:1/_app-assets/a%20b.png',
    );
  });

  it('looks up records by id with the in operator', async () => {
    const { fetch, seen } = fakeFetch([[200, { data: [], total: 0, limit: 500, offset: 0 }]]);
    const s = createHttpSource({ fetch });
    expect(await s.lookup('supplier', [])).toEqual([]);
    await s.lookup('supplier', ['a', 'b']);
    expect(seen.map((x) => x.url)).toEqual(['/api/v1/supplier?id[in]=a,b&limit=500']);
  });
  it('posts CSV text to the import endpoint', async () => {
    const result = {
      ok: true,
      dryRun: true,
      rows: 1,
      inserted: 1,
      updated: 0,
      columns: [],
      issues: [],
      text: 'x',
    };
    const { fetch, seen } = fakeFetch([
      [200, { data: result }],
      [
        422,
        { errors: [{ target: 'line 2', code: 'IM006', message: 'a quoted cell is not closed' }] },
      ],
    ]);
    const s = createHttpSource({ fetch, token: 't' });
    expect(
      await s.importFile!('item', 'a\n1', { dryRun: true, upsert: 'item_code', file: 'x.csv' }),
    ).toEqual(result);
    expect(seen[0]).toMatchObject({
      url: '/api/v1/item/_import?dry_run=true&upsert=item_code&file=x.csv',
      method: 'POST',
      body: 'a\n1',
      headers: { 'content-type': 'text/csv; charset=utf-8', authorization: 'Bearer t' },
    });
    await expect(s.importFile!('item', '"', { dryRun: false })).rejects.toBeInstanceOf(SourceError);
  });

  it('sends a request again once the person confirmed (faz-26/05b)', async () => {
    const no = { errors: [{ target: 'session', code: 'AU018', message: 'confirm' }] };
    const { fetch, seen } = fakeFetch([
      [403, no],
      [200, { data: { roles: [] } }],
      [403, no],
    ]);
    const s = createHttpSource({ baseUrl: 'http://h/api/v1', fetch });
    s.confirm!.ask = () => Promise.resolve(true);
    await s.secondStep!.setPolicy([]);
    expect(seen).toHaveLength(2);
    s.confirm!.ask = () => Promise.resolve(false);
    await expect(s.secondStep!.setPolicy([])).rejects.toThrow('confirm');
    expect(seen).toHaveLength(3);
  });
});
