// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { createPgDb, pgTypes, type PgClientLike, type PgPoolLike } from './pg.js';
import { sql } from './sql.js';
import { OID } from './types.js';

function fakePool(fail?: string): { pool: PgPoolLike; log: string[] } {
  const log: string[] = [];
  const client = (who: string): PgClientLike => ({
    query(text: string, values?: unknown[]) {
      log.push(`${who}: ${text}${values?.length ? ` ${JSON.stringify(values)}` : ''}`);
      if (fail && text.includes(fail)) return Promise.reject(new Error('fail'));
      return Promise.resolve({ rows: [{ n: 1 }] });
    },
  });
  const pool: PgPoolLike = {
    ...client('pool'),
    connect: () => Promise.resolve({ ...client('conn'), release: () => log.push('release') }),
    end: () => Promise.resolve(),
  };
  return { pool, log };
}

describe('pg adapter (fake pool)', () => {
  it('passes parameterized queries to the pool', async () => {
    const { pool, log } = fakePool();
    const db = createPgDb(pool);
    expect(await db.query(sql`select ${1} as n`)).toEqual([{ n: 1 }]);
    expect(log).toEqual(['pool: select $1 as n [1]']);
  });

  it('wraps transactions in BEGIN/COMMIT on one connection with savepoints inside', async () => {
    const { pool, log } = fakePool();
    await createPgDb(pool).transaction(async (tx) => {
      await tx.exec('create table x ()');
      await tx.transaction((inner) => inner.exec('select 1'));
    });
    expect(log).toEqual([
      'conn: BEGIN',
      'conn: create table x ()',
      'conn: SAVEPOINT sd_sp_1',
      'conn: select 1',
      'conn: RELEASE SAVEPOINT sd_sp_1',
      'conn: COMMIT',
      'release',
    ]);
  });

  it('rolls back and releases on error', async () => {
    const { pool, log } = fakePool('bad');
    await expect(createPgDb(pool).transaction((tx) => tx.exec('bad'))).rejects.toThrow('fail');
    expect(log.slice(-2)).toEqual(['conn: ROLLBACK', 'release']);
  });

  it('uses the shared text parsers', () => {
    const parse = pgTypes.getTypeParser(OID.timestamptz) as (t: string) => unknown;
    expect(parse('2026-12-12 10:00:00.5+00')).toBe('2026-12-12T10:00:00.500Z');
    const int8 = pgTypes.getTypeParser(OID.int8) as (t: string) => unknown;
    expect(int8('42')).toBe(42);
    expect(() => int8('9007199254740993')).toThrow(/safe integer/);
  });
});
