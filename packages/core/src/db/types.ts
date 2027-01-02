// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Sql } from './sql.js';

export type Row = Record<string, unknown>;

/**
 * Minimal database interface used by the whole platform (D-017).
 * Value types returned: int8 → number, numeric → string (exact), date → 'YYYY-MM-DD',
 * timestamptz → ISO 8601 UTC string, jsonb → parsed JSON, bool → boolean.
 */
export interface Db {
  /** Runs one parameterized statement and returns its rows. */
  query<R extends Row = Row>(q: Sql): Promise<R[]>;
  /** Runs trusted SQL text that may hold several statements (DDL). No parameters. */
  exec(text: string): Promise<void>;
  /** Runs `fn` in a transaction; nested calls use savepoints. Rolls back on throw. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  /** Connection pool counts (PostgreSQL); unset for in-process databases. */
  stats?(): PoolStats;
  /**
   * Calls `on` with the payload of each NOTIFY on `channel` (sent on commit); resolves to a
   * function that stops listening (faz-15/04a). Unset where notifications are not available.
   */
  listen?(
    channel: string,
    on: (payload: string) => void,
    /** Called when it listens again after a gap: what was sent meanwhile is lost. */
    back?: () => void,
  ): Promise<() => Promise<void>>;
}

/** Channel names LISTEN accepts without quoting. */
export function checkChannel(channel: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(channel)) throw new Error(`bad channel name '${channel}'`);
  return channel;
}

export interface PoolStats {
  total: number;
  idle: number;
  waiting: number;
}

/** PostgreSQL type OIDs whose text form every adapter parses the same way. */
export const OID = {
  int8: 20,
  numeric: 1700,
  date: 1082,
  timestamp: 1114,
  timestamptz: 1184,
} as const;

function parseTimestamptz(text: string): string {
  // PostgreSQL text form in UTC: "2026-12-12 10:00:00.123+00"
  const iso = text.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00');
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? text : d.toISOString();
}

function parseInt8(text: string): number {
  const n = Number(text);
  if (!Number.isSafeInteger(n)) {
    throw new Error(`int8 value ${text} exceeds the safe integer range`);
  }
  return n;
}

/** Shared text parsers by OID (the session time zone is always UTC). */
export const TYPE_PARSERS: Record<number, (text: string) => unknown> = {
  [OID.int8]: parseInt8,
  [OID.numeric]: (t) => t,
  [OID.date]: (t) => t,
  [OID.timestamp]: (t) => t.replace(' ', 'T'),
  [OID.timestamptz]: parseTimestamptz,
};

/** Statements for nested transactions, shared by the adapters. */
export async function withSavepoint<T>(
  run: (text: string) => Promise<unknown>,
  depth: number,
  body: () => Promise<T>,
): Promise<T> {
  const name = `sd_sp_${depth}`;
  await run(`SAVEPOINT ${name}`);
  try {
    const out = await body();
    await run(`RELEASE SAVEPOINT ${name}`);
    return out;
  } catch (e) {
    // On a connection that is gone this fails too; what went wrong first is what is told.
    await run(`ROLLBACK TO SAVEPOINT ${name}`).catch(() => undefined);
    throw e;
  }
}

/**
 * Ends a transaction for those who still hold it: work that was given up (the time limit of a route,
 * D-422) may go on, and must not reach the connection, which somebody else has by then.
 */
export function endable(): { open<T>(fn: () => Promise<T>): Promise<T>; end(): void } {
  let over = false;
  return {
    open: (fn) => (over ? Promise.reject(new Error('the transaction is over')) : fn()),
    end: () => void (over = true),
  };
}

export const closeInTx = (): Promise<void> =>
  Promise.reject(new Error('cannot close the database inside a transaction'));
