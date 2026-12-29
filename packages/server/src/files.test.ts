// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createPlatform,
  memoryStore,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

let db: Db;
let app: FastifyInstance;
const store = memoryStore();
const tokens: Record<string, string> = {};
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

beforeAll(async () => {
  const { model } = await loadSpecDir(
    fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
  );
  db = await testDb();
  await applyMigration(db, toPhysical(model!));
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  for (const role of ['buyer', 'requester', 'approver']) {
    const u = await pf.createUser({ email: `${role}@acme.test` });
    await pf.addMember(t.id, u.id, [role]);
    tokens[role] = (await pf.issueToken(t.id, u.id, { kind: 'api_key' })).token;
  }
  const r2 = await pf.createUser({ email: 'requester2@acme.test' });
  await pf.addMember(t.id, r2.id, ['requester']);
  tokens['requester2'] = (await pf.issueToken(t.id, r2.id, { kind: 'api_key' })).token;
  const other = await pf.createTenant('Other');
  const o = await pf.createUser({ email: 'buyer@other.test' });
  await pf.addMember(other.id, o.id, ['buyer']);
  tokens['other'] = (await pf.issueToken(other.id, o.id, { kind: 'api_key' })).token;
  app = await createServer({ db, model: model!, files: store });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

async function call(
  as: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  body?: unknown,
  type?: string,
) {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      authorization: `Bearer ${tokens[as]}`,
      ...(type ? { 'content-type': type } : {}),
    },
    ...(body === undefined ? {} : { payload: body as string }),
  });
  return r;
}
const err = (r: { statusCode: number; json(): unknown }) => {
  const e = (r.json() as { errors: { target: string; code: string; message: string }[] })
    .errors[0]!;
  return `${r.statusCode} ${e.target} ${e.code} ${e.message}`;
};
async function newItem(code: string): Promise<string> {
  const r = await call('buyer', 'POST', '/item', { item_code: code, item_name: code });
  return (r.json() as { data: { id: string } }).data.id;
}

describe('attachment files', () => {
  it('uploads, downloads, replaces and removes a single file', async () => {
    const id = await newItem('F-1');
    const up = await call(
      'buyer',
      'POST',
      `/item/${id}/files/image?name=a.png`,
      Buffer.from(PNG),
      'image/png',
    );
    expect(up.statusCode).toBe(201);
    const ref = (up.json() as { data: { image: Record<string, unknown> } }).data.image;
    expect(ref).toMatchObject({ name: 'a.png', size: 7, type: 'image/png' });
    expect(store.keys()).toHaveLength(1);

    const down = await call('approver', 'GET', `/item/${id}/files/image`);
    expect(down.statusCode).toBe(200);
    expect(down.headers['content-type']).toBe('image/png');
    expect(down.headers['content-disposition']).toBe("inline; filename*=UTF-8''a.png");
    expect(new Uint8Array(down.rawPayload)).toEqual(PNG);

    await call(
      'buyer',
      'POST',
      `/item/${id}/files/image?name=b.jpg`,
      Buffer.from('jpg!'),
      'image/jpeg',
    );
    expect(store.keys()).toHaveLength(1);
    expect((await call('buyer', 'GET', `/item/${id}/files/image`)).body).toBe('jpg!');

    const rm = await call('buyer', 'DELETE', `/item/${id}/files/image`);
    expect((rm.json() as { data: { image: unknown } }).data.image).toBeNull();
    expect(store.keys()).toHaveLength(0);
    expect(err(await call('buyer', 'GET', `/item/${id}/files/image`))).toBe(
      '404 item.image DA003 no file',
    );
  });

  it('refuses wrong types, large files and written attachment values', async () => {
    const id = await newItem('F-2');
    expect(
      err(
        await call(
          'buyer',
          'POST',
          `/item/${id}/files/image?name=x.pdf`,
          Buffer.from('%PDF'),
          'application/pdf',
        ),
      ),
    ).toBe("422 item.image DA013 'x.pdf' (application/pdf) is not accepted");
    const big = Buffer.alloc(2 * 1024 * 1024 + 1);
    expect(
      err(await call('buyer', 'POST', `/item/${id}/files/image?name=big.png`, big, 'image/png')),
    ).toBe('422 item.image DA013 file is 2 MB, the limit is 2 MB');
    expect(
      err(
        await call(
          'buyer',
          'POST',
          `/item/${id}/files/description?name=a.png`,
          Buffer.from(PNG),
          'image/png',
        ),
      ),
    ).toMatch(/^422 item.description DA002 'description' is not an attachment field/);
    expect(
      err(await call('buyer', 'POST', `/item/${id}/files/image`, Buffer.from(PNG), 'image/png')),
    ).toBe('400 name AP001 name the file with ?name=<file name>');
    const fake = {
      id: '0190f0f0-0000-7000-8000-000000000000',
      name: 'x.png',
      size: 1,
      type: 'image/png',
    };
    expect(err(await call('buyer', 'PATCH', `/item/${id}`, { image: fake, version: 1 }))).toBe(
      "422 item.image DV018 'image' is an attachment; upload files instead of writing the value",
    );
    expect(store.keys()).toHaveLength(0);
  });

  it('keeps tenants and permissions apart', async () => {
    const id = await newItem('F-3');
    await call(
      'buyer',
      'POST',
      `/item/${id}/files/image?name=a.png`,
      Buffer.from(PNG),
      'image/png',
    );
    expect(err(await call('other', 'GET', `/item/${id}/files/image`))).toBe(
      `404 item DA003 record ${id} not found`,
    );
    expect(
      err(
        await call(
          'approver',
          'POST',
          `/item/${id}/files/image?name=a.png`,
          Buffer.from(PNG),
          'image/png',
        ),
      ),
    ).toMatch(/^403 item PE001/);
  });

  it('gives a small version of a picture to who may see it, takes one from who may change it', async () => {
    const id = await newItem('F-S');
    const at = `/item/${id}/files/image`;
    await call('buyer', 'POST', `${at}?name=a.png`, Buffer.from(PNG), 'image/png');
    const doc = (await call('buyer', 'GET', `/item/${id}`)).json() as {
      data: { image: { id: string }; version: number };
    };
    const small = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    const put = (as: string, body: Buffer) =>
      call(as, 'PUT', `${at}/${doc.data.image.id}/small`, body, 'image/jpeg');
    const whole = await call('approver', 'GET', `${at}?small=1`);
    expect(new Uint8Array(whole.rawPayload)).toEqual(PNG);
    expect(err(await put('approver', small))).toMatch(/^403 item PE001/);
    expect(err(await put('other', small))).toMatch(/^404 item DA003/);
    expect(err(await put('buyer', Buffer.from('<html>')))).toMatch(/^422 item.image DA013/);
    expect((await put('buyer', small)).statusCode).toBe(204);
    const got = await call('approver', 'GET', `${at}?small=1`);
    expect([got.headers['content-type'], got.rawPayload.length]).toEqual(['image/jpeg', 4]);
    expect(got.headers['etag']).not.toBe(whole.headers['etag']);
    expect((await call('approver', 'GET', at)).headers['content-type']).toBe('image/png');
    const same = (as: string) =>
      app.inject({
        url: `/api/v1${at}?small=1`,
        headers: {
          authorization: `Bearer ${tokens[as]}`,
          'if-none-match': String(got.headers['etag']),
        },
      });
    expect((await same('approver')).statusCode).toBe(304);
    expect((await same('other')).statusCode).toBe(404);
    // The record itself did not change.
    const now = (await call('buyer', 'GET', `/item/${id}`)).json() as typeof doc;
    expect(now).toEqual(doc);
    await call('buyer', 'DELETE', at);
    expect(store.keys().filter((k) => k.includes(doc.data.image.id))).toEqual([]);
  });

  it('appends to multiple fields; deleting a record keeps its files for a restore', async () => {
    const it0 = await newItem('F-4');
    const pr = await call('requester', 'POST', '/purchase_request', {
      subject: 'Files',
      lines: [{ item: it0, qty: '1' }],
    });
    const id = (pr.json() as { data: { id: string } }).data.id;
    const before = store.keys().length;
    for (const n of ['q1.pdf', 'q2.txt'])
      expect(
        (
          await call(
            'requester',
            'POST',
            `/purchase_request/${id}/files/attachments?name=${n}`,
            Buffer.from(n),
            'text/plain',
          )
        ).statusCode,
      ).toBe(201);
    const doc = (await call('requester', 'GET', `/purchase_request/${id}`)).json() as {
      data: { attachments: { id: string; name: string }[]; version: number };
    };
    expect(doc.data.attachments.map((a) => a.name)).toEqual(['q1.pdf', 'q2.txt']);
    const second = doc.data.attachments[1]!.id;
    const d = await call('requester', 'GET', `/purchase_request/${id}/files/attachments/${second}`);
    expect(d.body).toBe('q2.txt');
    expect(d.headers['content-disposition']).toBe("attachment; filename*=UTF-8''q2.txt");
    expect(err(await call('requester', 'GET', `/purchase_request/${id}/files/attachments`))).toBe(
      '404 purchase_request.attachments DA003 no file',
    );
    expect(
      err(await call('requester2', 'GET', `/purchase_request/${id}/files/attachments/${second}`)),
    ).toBe(`404 purchase_request DA003 record ${id} not found`);
    expect(store.keys().length).toBe(before + 2);
    const gone = await newItem('F-5');
    await call(
      'buyer',
      'POST',
      `/item/${gone}/files/image?name=a.png`,
      Buffer.from(PNG),
      'image/png',
    );
    expect(store.keys().length).toBe(before + 3);
    expect((await call('buyer', 'DELETE', `/item/${gone}`)).statusCode).toBe(204);
    expect(store.keys().length).toBe(before + 3);
  });
});

describe('app assets', () => {
  it('serves images of the app and package assets folders only', async () => {
    const dir = fileURLToPath(new URL('../../../examples/purchasing/assets', import.meta.url));
    const loaded = await loadSpecDir(
      fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
    );
    const db2 = await testDb();
    const contacts = fileURLToPath(
      new URL('../../../packages-apps/contacts/assets', import.meta.url),
    );
    const server = await createServer({
      db: db2,
      model: loaded.model!,
      assetsDir: dir,
      packageAssets: [{ name: 'contacts', dir: contacts }],
    });
    // A package's assets under its name (faz-10/05).
    const icon = await server.inject({ method: 'GET', url: '/_pkg-assets/contacts/contact.svg' });
    expect(icon.statusCode).toBe(200);
    expect(icon.headers['content-type']).toMatch(/^image\/svg\+xml/);
    expect(
      (await server.inject({ method: 'GET', url: '/_pkg-assets/contacts/../specdesk.yaml' }))
        .statusCode,
    ).toBe(404);
    expect(
      (await server.inject({ method: 'GET', url: '/_pkg-assets/other/contact.svg' })).statusCode,
    ).toBe(404);
    const logo = await server.inject({ method: 'GET', url: '/_app-assets/logo.svg' });
    expect(logo.statusCode).toBe(200);
    expect(logo.headers['content-type']).toMatch(/^image\/svg\+xml/);
    expect(logo.headers['x-content-type-options']).toBe('nosniff');
    expect(
      (await server.inject({ method: 'GET', url: '/_app-assets/missing.png' })).statusCode,
    ).toBe(404);
    expect(
      (await server.inject({ method: 'GET', url: '/_app-assets/../app.yaml' })).statusCode,
    ).toBe(404);
    await server.close();
    await db2.close();
  });
});

describe('app components', () => {
  it('serves the built bundle and nothing else from its folder (faz-12/04c)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'specdesk-cserve-'));
    writeFileSync(join(dir, 'components.js'), 'export {};');
    writeFileSync(join(dir, 'entry.js'), 'export {};');
    const loaded = await loadSpecDir(
      fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
    );
    const db2 = await testDb();
    const server = await createServer({ db: db2, model: loaded.model!, componentsDir: dir });
    const js = await server.inject({ method: 'GET', url: '/_app-components/components.js' });
    expect(js.statusCode).toBe(200);
    expect(js.headers['content-type']).toMatch(/javascript/);
    for (const url of ['/_app-components/entry.js', '/_app-components/components.css'])
      expect((await server.inject({ method: 'GET', url })).statusCode).toBe(404);
    await server.close();
    await db2.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
