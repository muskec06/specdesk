// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { PGlite, type Extensions, type Transaction } from '@electric-sql/pglite';
import { lockFolder } from './pglite-lock.js';
import type { Sql } from './sql.js';
import {
  TYPE_PARSERS,
  checkChannel,
  closeInTx,
  withSavepoint,
  type Db,
  type Row,
} from './types.js';

type Runner = Pick<PGlite, 'query' | 'exec'> | Transaction;

/**
 * In-process PostgreSQL (PGlite). Without `dataDir` the database lives in memory.
 * Used by tests and by local development without a server. `extensions` (tests of the search index)
 * are PGlite's bundled ones; without them search reads every row (D-202).
 */
export async function createPgliteDb(dataDir?: string, extensions?: Extensions): Promise<Db> {
  // PGlite creates the data dir but not its parents (`--pglite .data/app`, first-app tutorial).
  const folder = dataDir?.replace(/^file:\/\//, '');
  let release = (): void => undefined;
  if (folder !== undefined && !folder.includes('://')) {
    mkdirSync(dirname(folder), { recursive: true });
    release = lockFolder(folder);
  }
  const pg = new PGlite({
    ...(dataDir === undefined ? {} : { dataDir }),
    ...(extensions ? { extensions } : {}),
    parsers: TYPE_PARSERS,
  });
  try {
    await pg.exec("SET TIME ZONE 'UTC'");
  } catch (e) {
    release();
    throw e;
  }
  return wrap(pg, {
    transaction: (fn) => pg.transaction((tx) => fn(wrapTx(tx, 0))),
    async close() {
      try {
        await pg.close();
      } finally {
        release();
      }
    },
    async listen(channel, on) {
      const stop = await pg.listen(checkChannel(channel), on);
      return async () => {
        await stop();
      };
    },
  });
}

function wrap(runner: Runner, rest: Pick<Db, 'transaction' | 'close' | 'listen'>): Db {
  return {
    async query<R extends Row = Row>(q: Sql): Promise<R[]> {
      const res = await runner.query<R>(q.text, [...q.values]);
      return res.rows;
    },
    async exec(text: string): Promise<void> {
      await runner.exec(text);
    },
    ...rest,
  };
}

function wrapTx(tx: Transaction, depth: number): Db {
  return wrap(tx, {
    transaction: (fn) =>
      withSavepoint(
        (t) => tx.exec(t),
        depth + 1,
        () => fn(wrapTx(tx, depth + 1)),
      ),
    close: closeInTx,
  });
}
