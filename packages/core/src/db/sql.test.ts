// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { ident, join, sql, unsafeRaw } from './sql.js';

describe('sql builder', () => {
  it('turns values into numbered parameters', () => {
    const q = sql`select * from ${ident('app_x', 'item')} where code = ${'A"1'} and qty > ${2}`;
    expect(q.text).toBe('select * from "app_x"."item" where code = $1 and qty > $2');
    expect(q.values).toEqual(['A"1', 2]);
  });

  it('numbers parameters across nested fragments', () => {
    const where = sql`a = ${1} and b = ${2}`;
    const q = sql`update t set c = ${3} where ${where}`;
    expect(q.text).toBe('update t set c = $1 where a = $2 and b = $3');
    expect(q.values).toEqual([3, 1, 2]);
  });

  it('joins identifiers and values', () => {
    const cols = join([ident('a'), ident('b')]);
    const vals = join([1, null]);
    const q = sql`insert into t (${cols}) values (${vals})`;
    expect(q.text).toBe('insert into t ("a", "b") values ($1, $2)');
    expect(join([]).text).toBe('');
  });

  it('inlines trusted raw text', () => {
    expect(sql`select 1 ${unsafeRaw('order by 1 desc')}`.text).toBe('select 1 order by 1 desc');
  });

  it('escapes and limits identifiers', () => {
    expect(sql`${ident('we"ird')}`.text).toBe('"we""ird"');
    expect(() => ident('')).toThrow(/invalid SQL identifier/);
    expect(() => ident('x'.repeat(64))).toThrow(/longer than 63 bytes/);
  });
});
