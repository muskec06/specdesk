// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ident, sql } from './sql.js';
import { testDb } from './testing.js';
import type { Db } from './types.js';

let db: Db;
const t = ident('smoke');

beforeAll(async () => {
  db = await testDb();
  await db.exec(`
    create table smoke (
      id int8 primary key, amount numeric(18,4), day date, at timestamptz, meta jsonb, ok boolean
    );`);
});
afterAll(() => db.close());

describe('PGlite adapter', () => {
  it('inserts and reads values with normalized types', async () => {
    await db.query(
      sql`insert into ${t} values (${1}, ${'12.5000'}, ${'2026-12-12'}, ${'2026-12-12T10:00:00Z'}, ${{ a: 1 }}, ${true})`,
    );
    const [row] = await db.query(sql`select * from ${t} where id = ${1}`);
    expect(row).toEqual({
      id: 1,
      amount: '12.5000',
      day: '2026-12-12',
      at: '2026-12-12T10:00:00.000Z',
      meta: { a: 1 },
      ok: true,
    });
  });

  it('rolls back a failed transaction', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.query(sql`insert into ${t} (id) values (${2})`);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.query(sql`select id from ${t} where id = ${2}`)).toEqual([]);
  });

  it('rolls back only the inner savepoint of a nested transaction', async () => {
    await db.transaction(async (tx) => {
      await tx.query(sql`insert into ${t} (id) values (${3})`);
      await expect(
        tx.transaction(async (inner) => {
          await inner.query(sql`insert into ${t} (id) values (${4})`);
          throw new Error('inner');
        }),
      ).rejects.toThrow('inner');
    });
    const rows = await db.query<{ id: number }>(sql`select id from ${t} where id in (${3}, ${4})`);
    expect(rows.map((r) => r.id)).toEqual([3]);
  });

  it('a transaction that is over writes no more (D-422)', async () => {
    let held!: typeof db;
    const gone = db.transaction((tx) => {
      held = tx as typeof db;
      return Promise.reject(new Error('given up'));
    });
    await expect(gone).rejects.toThrow('given up');
    await expect(held.query(sql`insert into ${t} (id) values (${9})`)).rejects.toThrow('is over');
    expect(await db.query(sql`select id from ${t} where id = ${9}`)).toEqual([]);
  });

  it('commits a successful transaction and returns its value', async () => {
    const n = await db.transaction(async (tx) => {
      await tx.query(sql`insert into ${t} (id) values (${5})`);
      return 5;
    });
    expect(n).toBe(5);
    expect(await db.query(sql`select id from ${t} where id = ${5}`)).toEqual([{ id: 5 }]);
  });
});
