// SPDX-License-Identifier: AGPL-3.0-or-later
/** A look into a database of someone else's (faz-31/01): it can only read, and not for long. */
import pg from 'pg';
import { createPgDb, pgTypes, type PgPoolLike } from './pg.js';
import type { Db } from './types.js';

/** What kept the database from being read. Never holds the address or its password. */
export class SourceDbError extends Error {
  constructor(
    message: string,
    readonly hint?: string,
  ) {
    super(message);
    this.name = 'SourceDbError';
  }
}

const CONNECT_MS = 10_000;
const STATEMENT_MS = 30_000;

/** Takes the address and the password in it, as written and decoded, out of a text. */
function without(text: string, url: string): string {
  const secrets = [url];
  const password = /^[a-z]+:\/\/[^:/@]*:(.*)@/i.exec(url)?.[1];
  if (password) {
    secrets.push(password);
    try {
      secrets.push(decodeURIComponent(password));
    } catch {
      // Not encoded: the text as written is the password.
    }
  }
  return secrets.reduce((t, s) => (s ? t.split(s).join('***') : t), text);
}

/**
 * Runs `fn` in one read-only transaction that sees one state of the database, over a connection
 * of its own that is closed afterwards.
 */
export async function readSource<T>(url: string, fn: (db: Db) => Promise<T>): Promise<T> {
  if (!/^postgres(ql)?:\/\//i.test(url))
    throw new SourceDbError(
      'only PostgreSQL databases can be read',
      'write postgresql://user:password@host:5432/database',
    );
  let pool: pg.Pool | undefined;
  try {
    pool = new pg.Pool({
      connectionString: url,
      max: 1,
      connectionTimeoutMillis: CONNECT_MS,
      types: pgTypes as pg.CustomTypesConfig,
    });
    // An idle connection that breaks reports here; the next query tells of it.
    pool.on('error', () => undefined);
    return await createPgDb(pool as unknown as PgPoolLike).transaction(async (tx) => {
      await tx.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await tx.exec(`SET LOCAL statement_timeout = ${STATEMENT_MS}`);
      await tx.exec("SET LOCAL lock_timeout = '5s'");
      await tx.exec("SET LOCAL TimeZone = 'UTC'");
      return fn(tx);
    });
  } catch (e) {
    if (e instanceof SourceDbError) throw e;
    const { message, code } = e as Error & { code?: string };
    // Several addresses of one host fail as one error without words of its own.
    throw new SourceDbError(
      `cannot read the database: ${without(message || code || 'no answer', url)}`,
    );
  } finally {
    await pool?.end();
  }
}
