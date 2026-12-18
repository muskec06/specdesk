// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createPgDb,
  createPlatform,
  sql,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, requestId } from './app.js';
import { RequestMetrics, databaseMetrics } from './metrics.js';

let db: Db;
let model: SpecModel;
let token = '';
const servers: FastifyInstance[] = [];

async function server(metrics?: { token?: string }, logs?: string[]) {
  const app = await createServer({
    db,
    model,
    ...(metrics ? { metrics } : {}),
    ...(logs
      ? { logLevel: 'info' as const, logStream: { write: (l: string) => logs.push(l) } }
      : {}),
  });
  servers.push(app);
  return app;
}

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  const u = await pf.createUser({ email: 'ann@x.test', password: 'pw-ann-123' });
  await pf.addMember(t.id, u.id, ['buyer']);
  token = (await pf.issueToken(t.id, u.id, { kind: 'session' })).token;
  await db.query(sql`INSERT INTO sd_core.outbox
    (id, tenant_id, channel, recipient, subject, body, status, attempts)
    VALUES ('01a27e6d-ac49-7000-814c-1b4b3eea7c45', ${t.id}, 'webhook', 'https://x.test',
      'po', '{}', 'failed', 5)`);
  await db.query(sql`INSERT INTO sd_core.job_runs
    (id, app, name, tenant_id, started_at, duration_ms, status, attempts)
    VALUES ('01a27e6d-ac49-7000-814c-1b4b3eea7c46', 'purchasing', 'sd:backup', NULL, now(), 12,
      'ok', 1)`);
});
afterAll(async () => {
  for (const s of servers) await s.close();
  await db.close();
});

const auth = () => ({ authorization: `Bearer ${token}` });

describe('metrics (faz-13/03a)', () => {
  it('counts requests by route template and status', async () => {
    const app = await server({});
    await app.inject({ url: '/api/v1/supplier', headers: auth() });
    await app.inject({ url: '/api/v1/supplier', headers: auth() });
    await app.inject({ url: '/api/v1/supplier' });
    await app.inject({
      url: '/api/v1/supplier/00000000-0000-0000-0000-000000000000',
      headers: auth(),
    });
    const res = await app.inject({ url: '/metrics' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/plain; version=0\.0\.4/);
    const text = res.body;
    expect(text).toContain(
      'specdesk_http_requests_total{method="GET",route="/api/v1/:object",status="200"} 2',
    );
    expect(text).toContain(
      'specdesk_http_requests_total{method="GET",route="/api/v1/:object",status="401"} 1',
    );
    expect(text).toMatch(/route="\/api\/v1\/:object\/:id",status="404"\} 1/);
    expect(text).toContain(
      'specdesk_http_request_duration_seconds_count{method="GET",route="/api/v1/:object",status="200"} 2',
    );
    expect(text).toMatch(
      /_bucket\{method="GET",route="\/api\/v1\/:object",status="200",le="\+Inf"\} 2/,
    );
    expect(text).toContain('specdesk_outbox_messages{channel="webhook",status="failed"} 1');
    expect(text).toContain('specdesk_outbox_messages{channel="email",status="queued"} 0');
    expect(text).toContain('specdesk_job_runs_total{job="sd:backup",status="ok"} 1');
    expect(text).toMatch(/^specdesk_process_uptime_seconds \d+$/m);
    // Every sample line is `name{labels} number`.
    for (const line of text
      .trim()
      .split('\n')
      .filter((l) => !l.startsWith('#')))
      expect(line).toMatch(/^[a-z_]+(\{[^}]*\})? -?[\d.e+]+$/);
  });

  it('asks for the bearer token when one is set', async () => {
    const app = await server({ token: 'scrape-me' });
    expect((await app.inject({ url: '/metrics' })).statusCode).toBe(401);
    const wrong = await app.inject({ url: '/metrics', headers: { authorization: 'Bearer nope' } });
    expect(wrong.statusCode).toBe(401);
    const ok = await app.inject({
      url: '/metrics',
      headers: { authorization: 'Bearer scrape-me' },
    });
    expect(ok.statusCode).toBe(200);
  });

  it('is off unless asked for', async () => {
    const app = await server();
    expect((await app.inject({ url: '/metrics' })).statusCode).toBe(404);
  });

  it('reports pool connections of a PostgreSQL database', async () => {
    const fake = createPgDb({
      query: async () => ({ rows: [] }),
      connect: async () => ({ query: async () => ({ rows: [] }), release: () => undefined }),
      end: async () => undefined,
      totalCount: 4,
      idleCount: 3,
      waitingCount: 1,
    });
    const lines = await databaseMetrics(fake);
    expect(lines).toContain('specdesk_db_pool_connections{state="idle"} 3');
    expect(lines).toContain('specdesk_db_pool_connections{state="waiting"} 1');
  });

  it('escapes label values', () => {
    const m = new RequestMetrics();
    m.observe('GET', 'a"b\\c', 200, 0.003);
    expect(m.text().join('\n')).toContain('route="a\\"b\\\\c"');
    expect(m.text().join('\n')).toContain('le="0.005"} 1');
  });
});

describe('request id (faz-13/03a)', () => {
  it('answers with x-request-id and logs it', async () => {
    const logs: string[] = [];
    const app = await server(undefined, logs);
    const res = await app.inject({ url: '/api/v1/_health' });
    const id = res.headers['x-request-id'] as string;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(logs.some((l) => JSON.parse(l).reqId === id)).toBe(true);
    const kept = await app.inject({
      url: '/api/v1/_health',
      headers: { 'x-request-id': 'lb-1234.abc' },
    });
    expect(kept.headers['x-request-id']).toBe('lb-1234.abc');
  });

  it('replaces an unsafe incoming id', () => {
    expect(requestId('ok_id-1')).toBe('ok_id-1');
    expect(requestId('has space')).toMatch(/^[0-9a-f-]{36}$/);
    expect(requestId('x'.repeat(65))).toMatch(/^[0-9a-f-]{36}$/);
    expect(requestId(undefined)).toMatch(/^[0-9a-f-]{36}$/);
  });
});
