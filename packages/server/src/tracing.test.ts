// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer as httpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { applyMigration, createPlatform, sql, testDb, toPhysical, type Db } from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';
import { Tracer, parseTraceparent } from './tracing.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OtlpSpan = Record<string, any>;

/** An OTLP/HTTP JSON collector in this process. */
let collector: Server;
let url = '';
const received: { headers: Record<string, unknown>; body: OtlpSpan }[] = [];
const spans = () =>
  received.flatMap((r) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    r.body.resourceSpans.flatMap((rs: any) => rs.scopeSpans.flatMap((ss: any) => ss.spans)),
  ) as OtlpSpan[];
const attr = (s: OtlpSpan, key: string) => {
  const v = s.attributes.find((a: OtlpSpan) => a.key === key)?.value;
  return v?.stringValue ?? v?.intValue;
};

let db: Db;
let model: SpecModel;
let token = '';
let tracer: Tracer;
let app: FastifyInstance;

beforeAll(async () => {
  collector = httpServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      received.push({ headers: req.headers, body: JSON.parse(data) });
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    });
  });
  await new Promise<void>((r) => collector.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(collector.address() as AddressInfo).port}/v1/traces`;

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
  tracer = new Tracer({
    url,
    serviceName: 'purchasing',
    serviceVersion: '0.0.0-test',
    headers: { 'api-key': 'k1' },
  });
  app = await createServer({ db, model, tracer });
});
afterAll(async () => {
  await app.close();
  await tracer.close();
  await db.close();
  await new Promise((r) => collector.close(r));
});

describe('tracing (faz-13/03b)', () => {
  it('sends a request span with its database statements inside', async () => {
    received.length = 0;
    const parent = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01';
    const res = await app.inject({
      url: '/api/v1/supplier',
      headers: { authorization: `Bearer ${token}`, traceparent: parent },
    });
    expect(res.statusCode).toBe(200);
    await tracer.flush();
    expect(received[0]!.headers['api-key']).toBe('k1');
    const resource = received[0]!.body.resourceSpans[0].resource.attributes;
    expect(resource).toContainEqual({ key: 'service.name', value: { stringValue: 'purchasing' } });
    const all = spans();
    const server = all.find((s) => s.kind === 2)!;
    expect(server.name).toBe('GET /api/v1/:object');
    expect(server.traceId).toBe('0af7651916cd43dd8448eb211c80319c');
    expect(server.parentSpanId).toBe('b7ad6b7169203331');
    expect(attr(server, 'http.response.status_code')).toBe('200');
    expect(attr(server, 'specdesk.request_id')).toBe(res.headers['x-request-id']);
    const queries = all.filter((s) => s.kind === 3);
    expect(queries.length).toBeGreaterThan(0);
    for (const q of queries) expect(q.traceId).toBe(server.traceId);
    // Statements hang under the request span, or under a transaction span inside it.
    const ids = new Set([server.spanId, ...queries.map((q) => q.spanId)]);
    for (const q of queries) expect(ids.has(q.parentSpanId)).toBe(true);
    expect(queries.some((q) => /supplier/.test(attr(q, 'db.statement') ?? ''))).toBe(true);
    expect(queries.every((q) => !/ann@x\.test|pw-ann/.test(JSON.stringify(q)))).toBe(true);
    expect(BigInt(server.endTimeUnixNano)).toBeGreaterThanOrEqual(BigInt(server.startTimeUnixNano));
  });

  it('starts a new trace without traceparent and marks failed statements', async () => {
    received.length = 0;
    await app.inject({ url: '/api/v1/_health', headers: { traceparent: 'garbage' } });
    await tracer.enter(tracer.start('job', 'internal'), async () => {
      const traced = tracer.wrapDb(db);
      await expect(traced.query(sql`SELECT * FROM no_such_table`)).rejects.toThrow();
    });
    await tracer.flush();
    const all = spans();
    const health = all.find((s) => s.name === 'GET /api/v1/_health')!;
    expect(health.parentSpanId).toBeUndefined();
    expect(health.traceId).toMatch(/^[0-9a-f]{32}$/);
    const failed = all.find((s) => s.status.code === 2)!;
    expect(failed.name).toBe('db.query');
    expect(failed.status.message).toMatch(/no_such_table/);
  });

  it('makes no spans for statements outside a request', async () => {
    received.length = 0;
    await tracer.wrapDb(db).query(sql`SELECT 1`);
    await tracer.flush();
    expect(spans()).toEqual([]);
  });

  it('drops spans and reports once the collector fails, without failing requests', async () => {
    const errors: unknown[] = [];
    const t = new Tracer({
      url: 'http://127.0.0.1:1/v1/traces',
      serviceName: 'x',
      onError: (e) => errors.push(e),
    });
    t.end(t.start('a', 'internal'));
    await t.close();
    expect(t.dropped).toBe(1);
    expect(errors).toHaveLength(1);
  });

  it('reads W3C traceparent', () => {
    expect(parseTraceparent('00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01')).toEqual({
      traceId: '0af7651916cd43dd8448eb211c80319c',
      spanId: 'b7ad6b7169203331',
    });
    expect(parseTraceparent('00-00000000000000000000000000000000-b7ad6b7169203331-01')).toBe(
      undefined,
    );
    expect(parseTraceparent('01-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331')).toBe(
      undefined,
    );
  });
});
