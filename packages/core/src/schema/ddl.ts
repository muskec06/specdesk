// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  pgName,
  quoteIdent as q,
  tableRef,
  type Column,
  type Index,
  type PhysicalSchema,
  type Table,
} from './physical.js';

export function columnDdl(c: Column): string {
  let s = `${q(c.name)} ${c.type}`;
  if (!c.nullable) s += ' NOT NULL';
  if (c.default !== undefined) s += ` DEFAULT ${c.default}`;
  if (c.check) s += ` CONSTRAINT ${q(c.check.name)} CHECK (${c.check.expr})`;
  return s;
}

/** The primary key of a table; its name is taken in the whole schema, as that of an index. */
export const keyName = (table: string): string => pgName(table, 'pkey');

export const renameKeyDdl = (schema: string, table: string, from: string, to: string): string =>
  `ALTER TABLE ${tableRef(schema, table)} RENAME CONSTRAINT ${q(from)} TO ${q(to)};`;

export function createTableDdl(schema: string, t: Table): string {
  const lines = t.columns.map((c) => `  ${columnDdl(c)}`);
  lines.push(`  CONSTRAINT ${q(keyName(t.name))} PRIMARY KEY (${q(t.primaryKey)})`);
  return `CREATE TABLE ${tableRef(schema, t.name)} (\n${lines.join(',\n')}\n);`;
}

export function foreignKeyDdl(schema: string, t: Table, c: Column): string {
  const r = c.references!;
  return (
    `ALTER TABLE ${tableRef(schema, t.name)} ADD CONSTRAINT ${q(r.name)} ` +
    `FOREIGN KEY (${q(c.name)}) REFERENCES ${tableRef(r.schema ?? schema, r.table)} (${q('id')}) ` +
    `ON DELETE ${r.onDelete.toUpperCase()};`
  );
}

export function createIndexDdl(schema: string, t: Table, i: Index): string {
  const cols = i.columns.map(q).join(', ');
  const where = i.where ? ` WHERE ${i.where}` : '';
  return `CREATE ${i.unique ? 'UNIQUE ' : ''}INDEX ${q(i.name)} ON ${tableRef(schema, t.name)} (${cols})${where};`;
}

/**
 * DDL that creates the whole schema in an empty database: schema, tables,
 * then foreign keys (so tables may reference each other in any order), then indexes.
 */
export function toDdl(p: PhysicalSchema): string[] {
  const out = [`CREATE SCHEMA IF NOT EXISTS ${q(p.schema)};`];
  for (const t of p.tables) out.push(createTableDdl(p.schema, t));
  for (const t of p.tables) {
    for (const c of t.columns) if (c.references) out.push(foreignKeyDdl(p.schema, t, c));
  }
  for (const t of p.tables) for (const i of t.indexes) out.push(createIndexDdl(p.schema, t, i));
  return out;
}
