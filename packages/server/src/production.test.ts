// SPDX-License-Identifier: AGPL-3.0-or-later
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { applyMigration, createPlatform, testDb, toPhysical, type Db } from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';
import { createAppHost } from './host.js';

let db: Db;
let model: SpecModel;

beforeAll(async () => {
  const r = await loadSpecDir(
    fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
  );
  model = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('Alpha');
  const ann = await pf.createUser({ email: 'ann@x.test', password: 'correct horse' });
  await pf.addMember(t.id, ann.id, ['buyer']);
});
afterAll(async () => {
  await db.close();
});

describe('production settings (D-119)', () => {
  it('answers /_health with the app, version and object count', async () => {
    const app = await createServer({ db, model, version: '1.2.3' });
    const r = await app.inject({ url: '/api/v1/_health' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ status: 'ok', app: 'purchasing', version: '1.2.3', objects: 5 });
    await app.close();
  });

  it('reports 503 when the database is unreachable', async () => {
    const broken: Db = { ...db, query: () => Promise.reject(new Error('down')) };
    const app = await createServer({ db: broken, model });
    const r = await app.inject({ url: '/api/v1/_health' });
    expect(r.statusCode).toBe(503);
    expect(r.json()).toMatchObject({ status: 'down', database: 'unreachable' });
    await app.close();
  });

  it('logs requests as JSON without queries, bodies or tokens', async () => {
    const lines: string[] = [];
    const app = await createServer({
      db,
      model,
      logLevel: 'info',
      logStream: { write: (l) => void lines.push(l) },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/_auth/login',
      payload: { email: 'ann@x.test', password: 'correct horse' },
    });
    const token = login.json().data.token as string;
    await app.inject({
      url: '/api/v1/supplier?filter=name:secret',
      headers: { authorization: `Bearer ${token}` },
    });
    await app.close();
    const text = lines.join('');
    expect(text).not.toContain(token);
    expect(text).not.toContain('correct horse');
    expect(text).not.toContain('secret');
    const done = lines.map((l) => JSON.parse(l)).filter((l) => l.msg === 'request completed');
    expect(done.map((l) => [l.res.status, l.req?.path ?? null])).toHaveLength(2);
    const started = lines.map((l) => JSON.parse(l)).filter((l) => l.msg === 'incoming request');
    expect(started.map((l) => l.req)).toEqual([
      { method: 'POST', path: '/api/v1/_auth/login' },
      { method: 'GET', path: '/api/v1/supplier' },
    ]);
  });

  it('marks the session cookie Secure behind an https proxy', async () => {
    const login = { email: 'ann@x.test', password: 'correct horse' };
    const plain = await createServer({ db, model });
    const r1 = await plain.inject({ method: 'POST', url: '/api/v1/_auth/login', payload: login });
    expect(String(r1.headers['set-cookie'])).not.toContain('Secure');
    await plain.close();

    const proxied = await createServer({ db, model, trustProxy: 1 });
    const r2 = await proxied.inject({
      method: 'POST',
      url: '/api/v1/_auth/login',
      payload: login,
      headers: { 'x-forwarded-proto': 'https' },
    });
    expect(String(r2.headers['set-cookie'])).toContain('; Secure');
    await proxied.close();

    const forced = await createServer({ db, model, secureCookies: true });
    const r3 = await forced.inject({ method: 'POST', url: '/api/v1/_auth/login', payload: login });
    expect(String(r3.headers['set-cookie'])).toContain('; Secure');
    await forced.close();
  });
});

describe('graceful shutdown (D-119)', () => {
  it('lets a running request finish, then refuses new connections', async () => {
    const host = await createAppHost(async () => {
      const app = Fastify();
      app.get('/slow', async () => {
        await new Promise((r) => setTimeout(r, 200));
        return { done: true };
      });
      return app;
    });
    const base = await host.listen(0, '127.0.0.1');
    const get = (path: string) =>
      new Promise<{ status: number; body: string }>((done, fail) => {
        const req = request(`${base}${path}`, (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('end', () => done({ status: res.statusCode!, body }));
        });
        req.on('error', fail);
        req.end();
      });
    const slow = get('/slow');
    await new Promise((r) => setTimeout(r, 50));
    const closing = host.close(5_000);
    await expect(slow).resolves.toEqual({ status: 200, body: '{"done":true}' });
    await closing;
    await expect(get('/slow')).rejects.toThrow(/ECONNREFUSED/);
  });

  it('keeps an idle connection longer than a proxy in front does', async () => {
    const host = await createAppHost(async () => Fastify().get('/', () => 'ok'));
    const base = await host.listen(0, '127.0.0.1');
    const kept = await new Promise((done) =>
      request(base, (res) => done(res.resume().headers['keep-alive'])).end(),
    );
    expect(kept).toBe('timeout=125');
    const t0 = Date.now();
    await host.close(5_000);
    expect(Date.now() - t0).toBeLessThan(2_000);
  });

  it('cuts requests still running after the grace period', async () => {
    const host = await createAppHost(async () => {
      const app = Fastify();
      app.get('/hang', () => new Promise(() => undefined));
      return app;
    });
    const base = await host.listen(0, '127.0.0.1');
    const hung = new Promise<string>((done) => {
      const req = request(`${base}/hang`, () => done('answered'));
      req.on('error', (e) => done((e as NodeJS.ErrnoException).code ?? 'error'));
      req.end();
    });
    await new Promise((r) => setTimeout(r, 50));
    const t0 = Date.now();
    await host.close(100);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(await hung).toBe('ECONNRESET');
  });
});
