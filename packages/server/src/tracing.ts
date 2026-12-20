// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * OpenTelemetry tracing (faz-13/03b, D-162): one server span per request with a client
 * span per database statement inside, sent as OTLP/HTTP JSON to a collector. Written
 * in-house like the metrics (D-161): the wire format is small and needs no SDK.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import type { Db, Row, Sql } from '@specdesk/core';

export interface TracingOptions {
  /** Full traces URL, e.g. `http://collector:4318/v1/traces`. */
  url: string;
  serviceName: string;
  serviceVersion?: string;
  /** Extra request headers (OTEL_EXPORTER_OTLP_HEADERS), e.g. an API key. */
  headers?: Record<string, string>;
  /** Spans sent at once at most; also the buffer size that triggers a send. */
  batch?: number;
  /** How often buffered spans are sent. */
  intervalMs?: number;
  fetch?: typeof fetch;
  onError?: (e: unknown) => void;
}

type Attr = string | number | boolean;

export interface Span {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  /** 1 internal, 2 server, 3 client (OTLP SpanKind). */
  kind: 1 | 2 | 3;
  start: bigint;
  attributes: Record<string, Attr>;
  error?: string;
}

const KIND = { internal: 1, server: 2, client: 3 } as const;
const hex = (n: number) => randomBytes(n).toString('hex');
const nowNs = () => BigInt(Math.round((performance.timeOrigin + performance.now()) * 1e6));

/** The caller's W3C `traceparent` (version 00), or undefined when it is not valid. */
export function parseTraceparent(h: unknown): { traceId: string; spanId: string } | undefined {
  if (typeof h !== 'string') return undefined;
  const m = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/.exec(h.trim());
  if (!m || /^0+$/.test(m[1]!) || /^0+$/.test(m[2]!)) return undefined;
  return { traceId: m[1]!, spanId: m[2]! };
}

const attrValue = (v: Attr) =>
  typeof v === 'string'
    ? { stringValue: v }
    : typeof v === 'boolean'
      ? { boolValue: v }
      : Number.isInteger(v)
        ? { intValue: String(v) }
        : { doubleValue: v };

const attrs = (a: Record<string, Attr>) =>
  Object.entries(a).map(([key, v]) => ({ key, value: attrValue(v) }));

export class Tracer {
  private readonly als = new AsyncLocalStorage<Span>();
  private buffer: Record<string, unknown>[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private sending: Promise<void> = Promise.resolve();
  /** Spans dropped because the collector failed or the buffer was full. */
  dropped = 0;

  constructor(readonly o: TracingOptions) {
    this.timer = setInterval(() => void this.flush(), o.intervalMs ?? 2000);
    this.timer.unref?.();
  }

  /** The span of the running request, if any. */
  current(): Span | undefined {
    return this.als.getStore();
  }

  start(
    name: string,
    kind: keyof typeof KIND,
    parent?: { traceId: string; spanId: string },
    attributes: Record<string, Attr> = {},
  ): Span {
    const p = parent ?? this.current();
    return {
      traceId: p?.traceId ?? hex(16),
      spanId: hex(8),
      ...(p ? { parentSpanId: p.spanId } : {}),
      name,
      kind: KIND[kind],
      start: nowNs(),
      attributes,
    };
  }

  /** Runs `fn` with `span` as the current span (callback style, for Fastify hooks). */
  enter<T>(span: Span, fn: () => T): T {
    return this.als.run(span, fn);
  }

  end(span: Span): void {
    const max = (this.o.batch ?? 512) * 4;
    if (this.buffer.length >= max) {
      this.dropped++;
      return;
    }
    this.buffer.push({
      traceId: span.traceId,
      spanId: span.spanId,
      ...(span.parentSpanId ? { parentSpanId: span.parentSpanId } : {}),
      name: span.name,
      kind: span.kind,
      startTimeUnixNano: String(span.start),
      endTimeUnixNano: String(nowNs()),
      attributes: attrs(span.attributes),
      status: span.error ? { code: 2, message: span.error } : { code: 0 },
    });
    if (this.buffer.length >= (this.o.batch ?? 512)) void this.flush();
  }

  /** Sends what is buffered; resolves when the collector answered (or failed). */
  flush(): Promise<void> {
    this.sending = this.sending.then(async () => {
      while (this.buffer.length) {
        const spans = this.buffer.splice(0, this.o.batch ?? 512);
        const body = {
          resourceSpans: [
            {
              resource: {
                attributes: attrs({
                  'service.name': this.o.serviceName,
                  ...(this.o.serviceVersion ? { 'service.version': this.o.serviceVersion } : {}),
                }),
              },
              scopeSpans: [{ scope: { name: 'specdesk' }, spans }],
            },
          ],
        };
        try {
          const res = await (this.o.fetch ?? fetch)(this.o.url, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...this.o.headers },
            body: JSON.stringify(body),
          });
          if (!res.ok) throw new Error(`collector answered HTTP ${res.status}`);
        } catch (e) {
          this.dropped += spans.length;
          this.o.onError?.(e);
        }
      }
    });
    return this.sending;
  }

  /** Stops the timer and sends the rest (graceful shutdown). */
  async close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.flush();
  }

  /**
   * Runs background work (a job run, an outbox send) in a span, a root span outside a
   * request; `error` names a
   * failure the work returned. The core `Trace` hook (faz-14/04b).
   */
  trace = async <T>(
    name: string,
    attributes: Record<string, Attr>,
    run: () => Promise<T>,
    error?: (result: T) => string | undefined,
  ): Promise<T> => {
    const span = this.start(name, 'internal', undefined, attributes);
    try {
      const result = await this.enter(span, run);
      const failed = error?.(result);
      if (failed) span.error = failed.split('\n')[0]!;
      return result;
    } catch (e) {
      span.error = (e instanceof Error ? e.message : String(e)).split('\n')[0]!;
      throw e;
    } finally {
      this.end(span);
    }
  };

  /** The W3C `traceparent` of the current span, for an outgoing request. */
  traceparent(): string | undefined {
    const s = this.current();
    return s ? `00-${s.traceId}-${s.spanId}-01` : undefined;
  }

  /** Wraps a database so each statement inside a request becomes a client span. */
  wrapDb(db: Db): Db {
    const statement = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 1000);
    const spanned = async <T>(name: string, text: string, run: () => Promise<T>): Promise<T> => {
      if (!this.current()) return run();
      const span = this.start(name, 'client', undefined, {
        'db.system': 'postgresql',
        ...(text ? { 'db.statement': statement(text) } : {}),
      });
      try {
        return await this.enter(span, run);
      } catch (e) {
        span.error = (e instanceof Error ? e.message : String(e)).split('\n')[0]!;
        throw e;
      } finally {
        this.end(span);
      }
    };
    const wrap = (d: Db): Db => ({
      query: <R extends Row = Row>(q: Sql) => spanned('db.query', q.text, () => d.query<R>(q)),
      exec: (text: string) => spanned('db.exec', text, () => d.exec(text)),
      transaction: <T>(fn: (tx: Db) => Promise<T>) =>
        spanned('db.transaction', '', () => d.transaction((tx) => fn(wrap(tx)))),
      close: () => d.close(),
      ...(d.stats ? { stats: () => d.stats!() } : {}),
      ...(d.listen ? { listen: d.listen.bind(d) } : {}),
    });
    return wrap(db);
  }
}
