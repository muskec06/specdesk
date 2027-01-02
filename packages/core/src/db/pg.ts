// SPDX-License-Identifier: AGPL-3.0-or-later
import pg from 'pg';
import { ConnectionFault, TimeLimitFault, lostConnection } from './faults.js';
import type { Sql } from './sql.js';
import { timeLimit } from './time-limit.js';
import {
  TYPE_PARSERS,
  checkChannel,
  closeInTx,
  endable,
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
  off?(event: 'notification', fn: (m: { channel: string; payload?: string }) => void): unknown;
  off?(event: 'error', fn: (e: Error) => void): unknown;
}
export interface PgPoolLike extends PgClientLike {
  connect(): Promise<PgPooledClient>;
  end(): Promise<void>;
  on?(event: 'error', fn: (e: Error) => void): unknown;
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

/** An error of the client: a lost connection in words, anything else as it is. */
const told = (e: unknown) => {
  if (e instanceof ConnectionFault) return e;
  if (lostConnection(e)) return new ConnectionFault(e);
  const ms = timeLimit();
  return ms && (e as { code?: unknown })?.code === '57014' ? new TimeLimitFault(ms, e) : e;
};
const tell = (e: unknown) => Promise.reject(told(e));
const nothing = (): void => undefined;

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
  // Without a listener, a connection that breaks while nobody uses it would end the process. The
  // pool drops it by itself; the next query gets a new one or tells that there is none.
  pool.on?.('error', nothing);

  /** Limits of the connections that have one; the others keep that of the server. */
  const limits = new WeakMap<PgPooledClient, number>();
  let limited = false;
  /** A connection with the limit of the work that asks for it. */
  const take = async (): Promise<PgPooledClient> => {
    const ms = timeLimit();
    if (ms) limited = true;
    const conn = await pool.connect().catch(tell);
    // In our hands the pool does not listen; the query that is under way tells of it.
    conn.on?.('error', nothing);
    if ((limits.get(conn) ?? 0) === ms) return conn;
    try {
      // Before a transaction, never in one: a ROLLBACK would take it back.
      await conn.query(ms ? `SET statement_timeout = ${ms}` : 'RESET statement_timeout');
      limits.set(conn, ms);
      return conn;
    } catch (e) {
      conn.release(e as Error);
      throw told(e);
    }
  };
  const give = (conn: PgPooledClient, broken?: Error) => {
    // A broken connection does not go back to the others; it may still say so once more.
    if (!broken) conn.off?.('error', nothing);
    conn.release(broken);
  };
  /** One statement on any connection. */
  const alone: PgClientLike = {
    async query(text, values) {
      // Who never sets a limit, as the command line, pays nothing for it.
      if (!limited && !timeLimit()) return pool.query(text, values);
      const conn = await take();
      let broken: Error | undefined;
      try {
        return await conn.query(text, values);
      } catch (e) {
        if (lostConnection(e)) broken = e as Error;
        throw e;
      } finally {
        give(conn, broken);
      }
    },
  };

  /** Gives a client to `fn` until that ends. */
  const lent = async <T>(client: PgClientLike, fn: (c: PgClientLike) => Promise<T>): Promise<T> => {
    const held = endable();
    try {
      return await fn({ query: (text, values) => held.open(() => client.query(text, values)) });
    } finally {
      held.end();
    }
  };

  const runner = (client: PgClientLike, depth: number, inTx: boolean): Db => ({
    async query<R extends Row = Row>(q: Sql): Promise<R[]> {
      const res = await client.query(q.text, [...q.values]).catch(tell);
      return res.rows as R[];
    },
    async exec(text: string): Promise<void> {
      await client.query(text).catch(tell);
    },
    async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      if (inTx) {
        return withSavepoint(
          (t) => client.query(t).catch(tell),
          depth + 1,
          () => lent(client, (c) => fn(runner(c, depth + 1, true))),
        );
      }
      const conn = await take();
      let broken: Error | undefined;
      try {
        await conn.query('BEGIN').catch(tell);
        const out = await lent(conn, (c) => fn(runner(c, 0, true)));
        await conn.query('COMMIT').catch((e: unknown) => {
          throw lostConnection(e) ? new ConnectionFault(e, true) : e;
        });
        return out;
      } catch (e) {
        // What went wrong first is what is told, also when there is nobody left to roll back.
        await conn.query('ROLLBACK').catch((lost: Error) => (broken = lost));
        throw e;
      } finally {
        give(conn, broken);
      }
    },
    close: inTx ? closeInTx : () => pool.end(),
  });

  return {
    ...runner(alone, 0, false),
    listen: (channel, on, back) => listenOn(pool, checkChannel(channel), on, back),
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
  back: () => void = nothing,
): Promise<() => Promise<void>> {
  let client: PgPooledClient | undefined;
  let letGo = nothing;
  let stopped = false;
  let delay = 1000;
  let timer: NodeJS.Timeout | undefined;
  const connect = async (): Promise<void> => {
    const c = await pool.connect();
    let lost = false;
    const heard = (m: { channel: string; payload?: string }) => {
      if (m.channel === channel) on(m.payload ?? '');
    };
    c.on?.('notification', heard);
    c.on?.('error', (e) => {
      if (lost) return;
      lost = true;
      c.release(e);
      if (client === c) client = undefined;
      retry();
    });
    // Once given back it belongs to others, and is not given back again.
    const leave = () => {
      if (lost) return;
      lost = true;
      c.off?.('notification', heard);
      c.release();
    };
    try {
      await c.query(`LISTEN ${channel}`);
    } catch (e) {
      // Let go of it once: its own 'error' may have done so.
      if (!lost) {
        lost = true;
        c.release(e as Error);
      }
      throw e;
    }
    if (stopped) {
      await c.query(`UNLISTEN ${channel}`).catch(() => undefined);
      return leave();
    }
    client = c;
    letGo = leave;
    delay = 1000;
  };
  const retry = (): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      connect().then(
        () => stopped || back(),
        () => {
          delay = Math.min(delay * 2, 30_000);
          retry();
        },
      );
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
    letGo();
  };
}
