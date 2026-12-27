// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { SourceColumn, SourceTable } from './catalogue.js';
import { limitsOf, listOf, objectsOf } from './from-tables.js';

const col = (name: string, type = 'integer', more: Partial<SourceColumn> = {}): SourceColumn => ({
  name,
  type,
  notNull: true,
  identity: false,
  generated: false,
  ...more,
});
const table = (name: string, more: Partial<SourceTable>): SourceTable => ({
  name,
  columns: [],
  uniques: [],
  foreign: [],
  checks: [],
  primary: { columns: ['id'] },
  ...more,
});
const fk = (column: string, to: string, cascade = false) => ({
  columns: [column],
  table: to,
  to: ['id'],
  cascade,
});

describe('checks as PostgreSQL writes them', () => {
  it('are options when they list texts', () => {
    const list = (s: string, c = 'kind') => listOf(`CHECK (${s})`, c);
    expect(list(`(kind = ANY (ARRAY['a'::text, 'it''s'::text]))`)).toEqual(['a', "it's"]);
    expect(
      list(
        `((kind)::text = ANY ((ARRAY['a'::character varying, 'b'::character varying])::text[]))`,
      ),
    ).toEqual(['a', 'b']);
    expect(list(`((kind = 'a'::text) OR (kind = 'b'::text))`)).toEqual(['a', 'b']);
    expect(list(`((kind IS NULL) OR (kind = 'a'::bpchar))`)).toEqual(['a']);
    expect(list(`(("Kind No" = 'a'::text))`, 'Kind No')).toEqual(['a']);
    expect(list(`((VALUE)::text = 'a'::text)`)).toEqual(['a']);
    for (const other of [
      `(kind <> 'a'::text)`,
      `(kind <> ALL (ARRAY['a'::text]))`,
      `((kind = 'a'::text) AND (size > 1))`,
      `((kind = 'a'::text) OR (size = 'b'::text))`,
      `(kind ~ '^a'::text)`,
      `(lower(kind) = 'a'::text)`,
      `(length(kind) > 2)`,
    ])
      expect(list(other), other).toBeUndefined();
  });

  it('are limits when they compare with numbers', () => {
    const limits = (s: string) => limitsOf(`CHECK (${s})`, 'qty');
    expect(limits('((qty > (0)::numeric))')).toEqual({ gt: 0 });
    expect(limits(`((qty >= '-5'::integer) AND (qty <= 10))`)).toEqual({ min: -5, max: 10 });
    expect(limits('((qty >= 0.5) AND (qty < (9)::double precision))')).toEqual({ min: 0.5, lt: 9 });
    for (const other of ['(qty > min_qty)', '((qty > 1) OR (qty < 0))', '(qty <> 0)', '(-qty > 1)'])
      expect(limits(other), other).toBeUndefined();
  });
});

describe('tables', () => {
  const orders = table('orders', { columns: [col('id'), col('no', 'text')] });
  const part = (name: string, more: Partial<SourceTable>) =>
    objectsOf([
      orders,
      table(name, {
        columns: [col('id'), col('order_id'), col('qty')],
        foreign: [fk('order_id', 'orders')],
        ...more,
      }),
    ]).objects.map((o) => [o.name, ...o.fields.map((f) => f.name)].join(' '));

  it('are rows of a record only when they are part of it', () => {
    expect(part('order_lines', {})).toEqual(['orders no lines']);
    expect(part('lines', { foreign: [fk('order_id', 'orders', true)] })).toEqual([
      'orders no lines',
    ]);
    // A line without its order would have nowhere to go.
    const loose = [col('id'), col('order_id', 'integer', { notNull: false }), col('qty')];
    expect(part('order_lines', { columns: loose })).toHaveLength(2);
    expect(part('payments', { foreign: [fk('order_id', 'orders', true)] })).toEqual([
      'orders no',
      'payments order qty',
    ]);
    // By its key: order and number.
    const key = { primary: { columns: ['order_id', 'qty'] } };
    expect(part('order_steps', key)).toEqual(['orders no steps']);
  });

  it('stay objects when something points to their rows, or two could own them', () => {
    const line = table('order_lines', {
      columns: [col('id'), col('order_id'), col('qty')],
      foreign: [fk('order_id', 'orders')],
    });
    const serial = table('serials', {
      columns: [col('id'), col('order_line_id'), col('code', 'text')],
      foreign: [fk('order_line_id', 'order_lines', true)],
    });
    expect(objectsOf([orders, line, serial]).objects.map((o) => o.name)).toEqual([
      ...['orders', 'order_lines', 'serials'],
    ]);
    const both = table('items', {
      columns: [col('id'), col('order_id'), col('bill_id')],
      foreign: [fk('order_id', 'orders', true), fk('bill_id', 'bills', true)],
    });
    const bills = table('bills', { columns: [col('id'), col('no', 'text')] });
    expect(objectsOf([orders, bills, both]).objects).toHaveLength(3);
  });

  it('get names the platform takes', () => {
    const { objects } = objectsOf([
      table('user', { columns: [col('id'), col('Şehir Adı', 'text'), col('idx'), col('1st')] }),
      table('sd_app', { columns: [col('id'), col('q'), col('!!'), col('a b'), col('a_b')] }),
    ]);
    expect(objects.map((o) => [o.name, ...o.fields.map((f) => f.name)])).toEqual([
      ['user_list', 'sehir_adi', 'user_idx', 'f_1st'],
      ['sd_app_list', 'sd_app_q', 'column_2', 'a_b', 'a_b_2'],
    ]);
  });

  it('keep a key that says something', () => {
    const { objects } = objectsOf([
      table('a', { columns: [col('code', 'text')], primary: { columns: ['code'] } }),
      table('b', { columns: [col('customer_no')], primary: { columns: ['customer_no'] } }),
      table('c', {
        columns: [col('n', 'integer', { identity: true }), col('t', 'text')],
        primary: { columns: ['n'] },
      }),
    ]);
    expect(objects.map((o) => o.fields.map((f) => f.def))).toEqual([
      [{ type: 'text', required: true, unique: true }],
      [{ type: 'int', required: true, unique: true }],
      [{ type: 'text', required: true }],
    ]);
  });
});
