// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Prometheus metrics (faz-13/03a, D-161): request counts and durations by route, plus
 * gauges read at scrape time (database pool, job runs, outbox). No client library: the
 * text format is small and this keeps the dependency list short.
 */
import { timingSafeEqual } from 'node:crypto';
import { sql, type Db } from '@specdesk/core';
import type { FastifyInstance } from 'fastify';

export interface MetricsOptions {
  /** Bearer token the scraper sends; open to anyone who reaches the port when unset. */
  token?: string;
}

/** Upper bounds of the duration histogram, in seconds. */
export const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

type Labels = Record<string, string>;

const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
const fmt = (l: Labels) => {
  const parts = Object.entries(l).map(([k, v]) => `${k}="${esc(v)}"`);
  return parts.length ? `{${parts.join(',')}}` : '';
};

interface Series {
  count: number;
  sum: number;
  buckets: number[];
}

/** Request counters of one server process. */
export class RequestMetrics {
  private readonly series = new Map<string, { labels: Labels; s: Series }>();

  observe(method: string, route: string, status: number, seconds: number): void {
    const labels = { method, route, status: String(status) };
    const key = JSON.stringify(labels);
    let e = this.series.get(key);
    if (!e) {
      e = { labels, s: { count: 0, sum: 0, buckets: BUCKETS.map(() => 0) } };
      this.series.set(key, e);
    }
    e.s.count++;
    e.s.sum += seconds;
    BUCKETS.forEach((b, i) => {
      if (seconds <= b) e.s.buckets[i]!++;
    });
  }

  text(): string[] {
    const out = [
      '# HELP specdesk_http_requests_total HTTP requests by route template and status.',
      '# TYPE specdesk_http_requests_total counter',
    ];
    const rows = [...this.series.values()];
    for (const { labels, s } of rows)
      out.push(`specdesk_http_requests_total${fmt(labels)} ${s.count}`);
    out.push(
      '# HELP specdesk_http_request_duration_seconds Time to answer a request.',
      '# TYPE specdesk_http_request_duration_seconds histogram',
    );
    for (const { labels, s } of rows) {
      const name = 'specdesk_http_request_duration_seconds';
      BUCKETS.forEach((b, i) =>
        out.push(`${name}_bucket${fmt({ ...labels, le: String(b) })} ${s.buckets[i]}`),
      );
      out.push(`${name}_bucket${fmt({ ...labels, le: '+Inf' })} ${s.count}`);
      out.push(`${name}_sum${fmt(labels)} ${+s.sum.toFixed(6)}`);
      out.push(`${name}_count${fmt(labels)} ${s.count}`);
    }
    return out;
  }
}

/** Gauges from the database, read at each scrape. */
export async function databaseMetrics(db: Db): Promise<string[]> {
  const out: string[] = [];
  const pool = db.stats?.();
  if (pool) {
    out.push(
      '# HELP specdesk_db_pool_connections Database pool connections by state.',
      '# TYPE specdesk_db_pool_connections gauge',
      `specdesk_db_pool_connections{state="total"} ${pool.total}`,
      `specdesk_db_pool_connections{state="idle"} ${pool.idle}`,
      `specdesk_db_pool_connections{state="waiting"} ${pool.waiting}`,
    );
  }
  const jobs = await db.query<{ name: string; status: string; n: number }>(sql`
    SELECT name, status, count(*)::int AS n FROM sd_core.job_runs
    GROUP BY name, status ORDER BY name, status`);
  out.push(
    '# HELP specdesk_job_runs_total Logged runs of scheduled jobs (per tenant) and system jobs.',
    '# TYPE specdesk_job_runs_total counter',
    ...jobs.map((r) => `specdesk_job_runs_total${fmt({ job: r.name, status: r.status })} ${r.n}`),
  );
  const box = await db.query<{ channel: string; status: string; n: number }>(sql`
    SELECT channel, status, count(*)::int AS n FROM sd_core.outbox
    GROUP BY channel, status ORDER BY channel, status`);
  out.push(
    '# HELP specdesk_outbox_messages Emails and webhook deliveries in the outbox by status.',
    '# TYPE specdesk_outbox_messages gauge',
  );
  for (const channel of ['email', 'webhook'])
    for (const status of ['queued', 'sent', 'failed']) {
      const n = box.find((r) => r.channel === channel && r.status === status)?.n ?? 0;
      out.push(`specdesk_outbox_messages${fmt({ channel, status })} ${n}`);
    }
  return out;
}

function tokenOk(header: string | undefined, token: string): boolean {
  const got = Buffer.from(header?.startsWith('Bearer ') ? header.slice(7).trim() : '');
  const want = Buffer.from(token);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** GET /metrics on the server root (not under /api/v1). */
export function metricsRoute(
  app: FastifyInstance,
  db: Db,
  requests: RequestMetrics,
  o: MetricsOptions,
): void {
  app.get('/metrics', async (req, reply) => {
    if (o.token !== undefined && !tokenOk(req.headers.authorization, o.token))
      return reply.code(401).header('www-authenticate', 'Bearer').send('unauthorized\n');
    const mem = process.memoryUsage();
    const lines = [
      ...requests.text(),
      ...(await databaseMetrics(db)),
      '# HELP specdesk_process_resident_memory_bytes Resident memory of this process.',
      '# TYPE specdesk_process_resident_memory_bytes gauge',
      `specdesk_process_resident_memory_bytes ${mem.rss}`,
      '# HELP specdesk_process_uptime_seconds Seconds since this process started.',
      '# TYPE specdesk_process_uptime_seconds gauge',
      `specdesk_process_uptime_seconds ${Math.round(process.uptime())}`,
    ];
    return reply
      .header('content-type', 'text/plain; version=0.0.4; charset=utf-8')
      .header('cache-control', 'no-store')
      .send(lines.join('\n') + '\n');
  });
}
