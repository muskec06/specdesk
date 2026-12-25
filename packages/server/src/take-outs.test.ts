// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  applyMigration,
  backupDb,
  createPlatform,
  createSecondStep,
  createTakeOuts,
  memoryStore,
  sql,
  takeOutsJob,
  testDb,
  toPhysical,
  type Db,
  type FileStore,
} from '@specdesk/core';
import { loadSpec, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { codeAt } from '../../core/src/platform/second-step.js';
import { createServer } from './app.js';

const PASSWORD = 'a long password';
const KEY = 'a key for this test only, 32 characters';
const model: SpecModel = loadSpec([
  { path: 'app.yaml', text: 'app: outs\nroles: [clerk]\n' },
  {
    path: 'objects/note.yaml',
    text: 'object: note\nfields:\n  name: { type: text }\npermissions: { clerk: all }\n',
  },
]).model!;

describe('everything of the organisation as a file (faz-26/05b)', () => {
  let db: Db & { close(): Promise<void> };
  let app: FastifyInstance;
  let tenant: string;
  const store = memoryStore();
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const call = async (
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    as: string,
    body?: object,
  ) => {
    const r = await app.inject({
      method,
      url: `/api/v1/_admin/take-out${path}`,
      headers: { authorization: `Bearer ${tokens[as]}` },
      ...(body ? { payload: body } : {}),
    });
    const json = r.headers['content-type']?.toString().includes('json')
      ? (r.json() as { data?: any; errors?: { code: string; target: string }[] }) // eslint-disable-line @typescript-eslint/no-explicit-any
      : undefined;
    const e = json?.errors?.[0];
    return {
      status: r.statusCode,
      data: json?.data,
      error: e ? `${r.statusCode} ${e.code} ${e.target}` : '',
      raw: r.rawPayload,
      headers: r.headers,
    };
  };
  const ready = async (as: string) => {
    for (let i = 0; i < 200; i++) {
      const { data } = await call('GET', '', as);
      if (data.file?.status !== 'running') return data.file as { id: string; status: string };
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('never ready');
  };

  beforeAll(async () => {
    db = await testDb();
    await applyMigration(db, toPhysical(model), { model });
    const pf = createPlatform(db);
    tenant = (await pf.createTenant('T')).id;
    const other = (await pf.createTenant('Other')).id;
    for (const [name, roles, where, lang] of [
      ['olga', ['admin'], tenant, 'en'],
      ['omer', ['admin'], tenant, 'tr'],
      ['ann', ['clerk'], tenant, 'en'],
      ['eve', ['admin'], other, 'en'],
    ] as const) {
      const u = await pf.createUser({
        email: `${name}@example.com`,
        full_name: name,
        password: PASSWORD,
      });
      ids[name] = u.id;
      await pf.setUserLang(u.id, lang);
      await pf.addMember(where, u.id, [...roles]);
      tokens[name] = (await pf.issueToken(where, u.id, { kind: 'session' })).token;
    }
    tokens['key'] = (await pf.issueToken(tenant, ids['olga']!, { kind: 'api_key' })).token;
    app = await createServer({
      db,
      model,
      files: store,
      secretKey: KEY,
      takeOut: { app: () => [{ path: 'app.yaml', data: Buffer.from('app: outs\n') }] },
    });
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    await db?.close();
  });

  it('is for signed-in admins', async () => {
    expect((await call('GET', '', 'ann')).error).toBe('403 AU006 take_out');
    expect((await call('POST', '', 'key')).error).toBe('403 AU014 take_out');
    expect((await call('GET', '', 'olga')).data).toEqual({
      asks: { password: true, code: false },
      file: null,
    });
  });

  it('gives the file once, for the password, to the admin who asked', async () => {
    const asked = await call('POST', '', 'olga');
    expect(asked.status, asked.error).toBe(202);
    const file = await ready('olga');
    expect(file).toMatchObject({
      status: 'ready',
      bytes: expect.any(Number),
      files: 0,
      missing: 0,
    });
    expect((await call('GET', '', 'omer')).data.file).toBeNull();

    const ticket = (as: string, password?: string) =>
      call('POST', `/${file.id}/ticket`, as, password === undefined ? {} : { password });
    expect((await ticket('olga')).error).toBe('400 AP001 password');
    expect((await ticket('olga', 'wrong')).error).toBe('400 AP001 password');
    for (const as of ['omer', 'eve'])
      expect((await ticket(as, PASSWORD)).error).toBe('404 PL048 take_out');
    const t = (await ticket('olga', PASSWORD)).data.ticket as string;
    const get = (as: string, x = t) => call('GET', `/${file.id}/file?ticket=${x}`, as);
    // The address alone opens nothing.
    expect((await get('omer')).status).toBe(404);
    expect((await get('olga', 'x')).status).toBe(404);
    const zip = await get('olga');
    expect(zip.status).toBe(200);
    expect(zip.raw.subarray(0, 2).toString()).toBe('PK');
    expect(zip.headers).toMatchObject({
      'content-length': String(zip.raw.length),
      'cache-control': 'no-store',
      'content-type': 'application/zip',
    });
    expect((await get('olga')).status).toBe(404);
    const late = (await ticket('olga', PASSWORD)).data.ticket as string;
    await db.query(sql`UPDATE sd_core.take_outs SET ticket_until = now() - interval '1 second'`);
    expect((await get('olga', late)).status).toBe(404);
  });

  it('tells the other admins and notes what happened', async () => {
    const told = await db.query(sql`SELECT user_id, title FROM sd_core.notifications
      ORDER BY created_at, id`);
    expect(told).toEqual([
      { user_id: ids['omer'], title: 'olga kuruluşun bütün verilerini bir dosyada istedi' },
      { user_id: ids['olga'], title: 'The file with everything of the organisation is ready' },
    ]);
    const audit = await db.query<{ changes: unknown }>(
      sql`SELECT changes FROM sd_core.audit WHERE object = '_take_out' ORDER BY at, id`,
    );
    expect(audit.map((a) => a.changes)).toEqual([
      { take_out: [null, 'asked'] },
      { take_out: [null, 'fetched'] },
    ]);
  });

  it('is in no backup, and goes after two days', async () => {
    expect(store.keys()).toHaveLength(1);
    expect(await store.list()).toEqual([]);
    const dir = mkdtempSync(join(tmpdir(), 'specdesk-outs-'));
    await backupDb(db, model, join(dir, 'b'), { files: store });
    expect(gunzipSync(readFileSync(join(dir, 'b'))).toString()).not.toContain('sd_core.take_outs');
    rmSync(dir, { recursive: true });
    const job = takeOutsJob(db, 'outs', store);
    await job.run(new Date());
    expect(store.keys()).toHaveLength(1);
    await db.query(sql`UPDATE sd_core.take_outs SET expires_at = now() - interval '1 minute'`);
    expect((await call('GET', '', 'olga')).data.file).toBeNull();
    await job.run(new Date());
    expect(store.keys()).toEqual([]);
  });

  it('asks for the code of a second step too', async () => {
    const step = createSecondStep(db, { key: KEY, issuer: 'x', app: 'outs' });
    const { secret } = await step.begin({ id: ids['omer']!, email: 'omer@example.com' });
    const raw = [...secret]
      .map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'))
      .join('');
    const bytes = Buffer.from(raw.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
    const code = (shift: number) => codeAt(bytes, Math.floor(Date.now() / 30_000) + shift);
    const [token] = await db.query<{ id: string }>(
      sql`SELECT id FROM sd_core.tokens WHERE user_id = ${ids['omer']!} AND kind = 'session'`,
    );
    await step.confirm({ tenantId: tenant, userId: ids['omer']! }, code(-1), token!.id);
    await call('POST', '', 'omer');
    const file = await ready('omer');
    expect((await call('GET', '', 'omer')).data.asks).toEqual({ password: true, code: true });
    const ticket = (more: object) =>
      call('POST', `/${file.id}/ticket`, 'omer', { password: PASSWORD, ...more });
    expect((await ticket({})).error).toBe('400 AP001 code');
    expect((await ticket({ code: '000000' })).error).toBe('400 AP001 code');
    expect((await ticket({ code: code(0) })).status).toBe(200);
  });

  it('wants a fresh sign-in from somebody without a password', async () => {
    await call('POST', '', 'olga');
    const file = await ready('olga');
    await db.query(sql`UPDATE sd_core.users SET password_hash = NULL WHERE id = ${ids['olga']!}`);
    const ticket = () => call('POST', `/${file.id}/ticket`, 'olga', {});
    expect((await ticket()).status).toBe(200);
    await db.query(sql`UPDATE sd_core.tokens SET created_at = now() - interval '11 minutes'
      WHERE user_id = ${ids['olga']!}`);
    expect((await ticket()).error).toBe('400 AP001 session');
    expect((await call('DELETE', `/${file.id}`, 'olga')).status).toBe(204);
    expect((await call('GET', '', 'olga')).data.file).toBeNull();
  });

  it('makes one at a time, can be stopped, and says when it failed', async () => {
    let go = () => {};
    const slow: FileStore = {
      ...store,
      putStream: async (key, data) => {
        await new Promise<void>((r) => (go = r));
        return store.putStream(key, data);
      },
    };
    const errors: unknown[] = [];
    const outs = createTakeOuts(db, model, {
      files: slow,
      app: () => [],
      onError: (e) => errors.push(e),
    });
    const olga = { tenantId: tenant, userId: ids['olga']! };
    const omer = { tenantId: tenant, userId: ids['omer']! };
    const first = await outs.ask(olga);
    expect(first.status).toBe('running');
    await expect(outs.ask(omer)).rejects.toThrow('PL047');
    const removed = outs.remove(olga, first.id);
    go();
    await removed;
    expect(await outs.mine(olga)).toBeNull();
    expect(errors).toEqual([]);
    // A server that ended in the middle does not block the next one.
    await outs.ask(olga);
    await db.query(sql`UPDATE sd_core.take_outs SET alive_at = now() - interval '5 minutes'
      WHERE status = 'running'`);
    expect((await outs.mine(olga))!.status).toBe('failed');
    go();
    await outs.settled();
    const broken = createTakeOuts(db, model, {
      files: store,
      app: () => {
        throw new Error('no app folder');
      },
      onError: (e) => errors.push(e),
    });
    await broken.ask(omer);
    await broken.settled();
    expect((await broken.mine(omer))!.status).toBe('failed');
    expect(String(errors.at(-1))).toContain('no app folder');
  });
});
