// SPDX-License-Identifier: AGPL-3.0-or-later
import pg from 'pg';
import type { Sql } from './sql.js';
import {
  TYPE_PARSERS,
  checkChannel,
  closeInTx,
  withSavepoint,
  type Db,
  type Row,
} from './types.js';

/** The parts of a pg client the adapter uses (lets tests pass a fake). */
export interface PgClientLike {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}
/** A pooled client; `on` (node-postgres) delivers notifications and connection errors. */
export interface PgPooledClient extends PgClientLike {
  release(err?: Error | boolean): void;
  on?(event: 'notification', fn: (m: { channel: string; payload?: string }) => void): unknown;
  on?(event: 'error', fn: (e: Error) => void): unknown;
}
export interface PgPoolLike extends PgClientLike {
  connect(): Promise<PgPooledClient>;
  end(): Promise<void>;
  totalCount?: number;
  idleCount?: number;
  waitingCount?: number;
}

/** pg type parser lookup with our shared text parsers on top. */
export const pgTypes = {
  getTypeParser(oid: number, format?: 'text' | 'binary'): unknown {
    const custom = TYPE_PARSERS[oid];
    if (custom && format !== 'binary') return custom;
    return format === undefined ? pg.types.getTypeParser(oid) : pg.types.getTypeParser(oid, format);
  },
};

/** PostgreSQL server via node-postgres. Pass a connection URL or an existing pool. */
export function createPgDb(source: string | PgPoolLike): Db {
  const pool: PgPoolLike =
    typeof source === 'string'
      ? (new pg.Pool({
          connectionString: source,
          options: '-c TimeZone=UTC',
          types: pgTypes as pg.CustomTypesConfig,
        }) as unknown as PgPoolLike)
      : source;

  const runner = (client: PgClientLike, depth: number, inTx: boolean): Db => ({
    async query<R extends Row = Row>(q: Sql): Promise<R[]> {
      const res = await client.query(q.text, [...q.values]);
      return res.rows as R[];
    },
    async exec(text: string): Promise<void> {
      await client.query(text);
    },
    async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      if (inTx) {
        return withSavepoint(
          (t) => client.query(t),
          depth + 1,
          () => fn(runner(client, depth + 1, true)),
        );
      }
      const conn = await pool.connect();
      try {
        await conn.query('BEGIN');
        const out = await fn(runner(conn, 0, true));
        await conn.query('COMMIT');
        return out;
      } catch (e) {
        await conn.query('ROLLBACK');
        throw e;
      } finally {
        conn.release();
      }
    },
    close: inTx ? closeInTx : () => pool.end(),
  });

  return {
    ...runner(pool, 0, false),
    listen: (channel, on) => listenOn(pool, checkChannel(channel), on),
    stats: () => ({
      total: pool.totalCount ?? 0,
      idle: pool.idleCount ?? 0,
      waiting: pool.waitingCount ?? 0,
    }),
  };
}

/**
 * LISTEN on one dedicated pooled connection. A lost connection is replaced with backoff
 * (1 s doubling to 30 s); notifications sent while it is down are lost, so listeners that
 * must not miss a change refetch after a gap.
 */
async function listenOn(
  pool: PgPoolLike,
  channel: string,
  on: (payload: string) => void,
): Promise<() => Promise<void>> {
  let client: PgPooledClient | undefined;
  let stopped = false;
  let delay = 1000;
  let timer: NodeJS.Timeout | undefined;
  const connect = async (): Promise<void> => {
    const c = await pool.connect();
    let lost = false;
    c.on?.('notification', (m) => {
      if (m.channel === channel) on(m.payload ?? '');
    });
    c.on?.('error', (e) => {
      if (lost) return;
      lost = true;
      c.release(e);
      if (client === c) client = undefined;
      retry();
    });
    await c.query(`LISTEN ${channel}`);
    client = c;
    delay = 1000;
  };
  const retry = (): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      connect().catch(() => {
        delay = Math.min(delay * 2, 30_000);
        retry();
      });
    }, delay);
    timer.unref?.();
  };
  await connect();
  return async () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    const c = client;
    client = undefined;
    if (!c) return;
    await c.query(`UNLISTEN ${channel}`).catch(() => undefined);
    c.release();
  };
}
