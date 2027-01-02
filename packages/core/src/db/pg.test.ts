// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { createPgDb, pgTypes, type PgClientLike, type PgPoolLike } from './pg.js';
import { sql } from './sql.js';
import { faultOf } from './faults.js';
import { limitedRows, timeLimit, withTimeLimit } from './time-limit.js';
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

  it('a transaction that is over reaches its connection no more (D-422)', async () => {
    const { pool, log } = fakePool();
    const db = createPgDb(pool);
    const held: { query(q: unknown): Promise<unknown>; exec(t: string): Promise<void> }[] = [];
    await db
      .transaction(async (tx) => {
        held.push(tx as never);
        await tx.transaction((inner) => Promise.resolve(held.push(inner as never)));
        throw new Error('given up');
      })
      .catch(() => undefined);
    const before = log.length;
    for (const tx of held) await expect(tx.exec('select 1')).rejects.toThrow('transaction is over');
    await expect(
      (held[0] as unknown as typeof db).transaction((t) => t.exec('select 1')),
    ).rejects.toThrow('transaction is over');
    expect(log).toHaveLength(before);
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

describe('a limit of time (D-342)', () => {
  it('is set on a connection before its work, once, and taken off again', async () => {
    const log: string[] = [];
    const conn = {
      query: (text: string) => {
        log.push(text);
        if (text === 'slow')
          return Promise.reject(Object.assign(new Error('canceling'), { code: '57014' }));
        return Promise.resolve({ rows: [] });
      },
      release: (e?: Error | boolean) => void log.push(e ? 'drop' : 'release'),
    };
    const db = createPgDb({
      connect: () => Promise.resolve(conn),
      query: (text: string) => {
        log.push(`pool ${text}`);
        return Promise.resolve({ rows: [] });
      },
      end: () => Promise.resolve(),
    });
    const took = () => log.splice(0).join(' | ');
    await db.exec('a');
    expect(took()).toBe('pool a');
    await withTimeLimit(2000, async () => {
      await db.exec('b');
      await db.transaction((tx) => tx.exec('c'));
      expect(took()).toBe(
        'SET statement_timeout = 2000 | b | release | BEGIN | c | COMMIT | release',
      );
      const e = await db.exec('slow').catch((x: unknown) => x);
      expect([faultOf(e), (e as Error).message]).toEqual([
        'time',
        'the database needed more than 2 s',
      ]);
      // The connection is well, only the statement was stopped.
      expect(took()).toBe('slow | release');
    });
    await db.exec('d');
    expect(took()).toBe('RESET statement_timeout | d | release');
    // Without a limit it was somebody else who stopped it.
    expect(faultOf(await db.exec('slow').catch((x: unknown) => x))).toBeUndefined();
  });

  it('holds for rows that are asked for later', async () => {
    const seen: number[] = [];
    async function* rows() {
      for (let i = 0; i < 2; i++) {
        await Promise.resolve();
        seen.push(timeLimit());
        yield i;
      }
    }
    for await (const row of limitedRows(7, rows()))
      expect([row >= 0, timeLimit()]).toEqual([true, 0]);
    expect(seen).toEqual([7, 7]);
  });
});
