// SPDX-License-Identifier: AGPL-3.0-or-later
/** The tables of a PostgreSQL database as its catalogue tells them (faz-31/01); no rows. */
import { sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';

export interface SourceColumn {
  name: string;
  /** Without a domain around it: `numeric(10,2)`, `character varying(80)`. */
  type: string;
  notNull: boolean;
  /** The labels of an enum, or of an array of one. */
  labels?: string[];
  /** The default as an expression. */
  default?: string;
  /** Numbered by the database. */
  identity: boolean;
  /** The value is computed by the database. */
  generated: boolean;
  comment?: string;
}

export interface SourceKey {
  columns: string[];
}

export interface SourceForeignKey extends SourceKey {
  /** The table it points to, with its schema when that is another one. */
  table: string;
  to: string[];
  /** Rows go with the row they point to. */
  cascade: boolean;
}

export interface SourceCheck extends SourceKey {
  /** `CHECK ((qty > 0))`; in the check of a domain the column is called VALUE. */
  text: string;
}

export interface SourceTable {
  name: string;
  comment?: string;
  columns: SourceColumn[];
  primary?: SourceKey;
  uniques: SourceKey[];
  foreign: SourceForeignKey[];
  checks: SourceCheck[];
}

/** The tables of a schema by name. Partitions and tables of extensions are not among them. */
export async function readCatalogue(db: Db, schema = 'public'): Promise<SourceTable[]> {
  const tables = await db.query<Row & { name: string; comment: string | null }>(
    sql`SELECT c.relname::text AS name, obj_description(c.oid, 'pg_class') AS comment
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = ${schema} AND c.relkind IN ('r', 'p') AND NOT c.relispartition
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d
          WHERE d.classid = 'pg_catalog.pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
      ORDER BY c.relname`,
  );
  const out = new Map<string, SourceTable>(
    tables.map((t) => [
      t.name,
      {
        name: t.name,
        ...(t.comment ? { comment: t.comment } : {}),
        columns: [],
        uniques: [],
        foreign: [],
        checks: [],
      },
    ]),
  );
  const columns = await db.query<
    Row & {
      tbl: string;
      name: string;
      type: string;
      not_null: boolean;
      labels: string[] | null;
      def: string | null;
      identity: boolean;
      generated: boolean;
      comment: string | null;
      domain_check: string | null;
    }
  >(
    sql`SELECT c.relname::text AS tbl, a.attname::text AS name,
        CASE WHEN t.typtype = 'd' THEN format_type(t.typbasetype, t.typtypmod)
          ELSE format_type(a.atttypid, a.atttypmod) END AS type,
        (a.attnotnull OR t.typnotnull) AS not_null,
        (SELECT pg_catalog.json_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_catalog.pg_enum e
          WHERE e.enumtypid IN (t.oid, t.typbasetype, t.typelem)) AS labels,
        CASE WHEN a.attgenerated = '' THEN pg_get_expr(d.adbin, d.adrelid) END AS def,
        a.attidentity <> '' AS identity, a.attgenerated <> '' AS generated,
        col_description(c.oid, a.attnum) AS comment,
        (SELECT pg_get_constraintdef(k.oid) FROM pg_catalog.pg_constraint k
          WHERE k.contypid = t.oid AND k.contype = 'c' AND t.typtype = 'd' LIMIT 1) AS domain_check
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
      LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
      WHERE n.nspname = ${schema} AND c.relkind IN ('r', 'p') AND a.attnum > 0
        AND NOT a.attisdropped
      ORDER BY c.relname, a.attnum`,
  );
  for (const c of columns) {
    const t = out.get(c.tbl);
    if (!t) continue;
    t.columns.push({
      name: c.name,
      type: c.type,
      notNull: c.not_null,
      ...(c.labels ? { labels: c.labels } : {}),
      ...(c.def === null ? {} : { default: c.def }),
      identity: c.identity,
      generated: c.generated,
      ...(c.comment ? { comment: c.comment } : {}),
    });
    if (c.domain_check) t.checks.push({ columns: [c.name], text: c.domain_check });
  }
  // A unique index says the same as a constraint, unless it is on a part of the rows.
  const keys = await db.query<
    Row & {
      tbl: string;
      kind: 'p' | 'u' | 'f' | 'c';
      cols: string[] | null;
      ref: string | null;
      ref_cols: string[] | null;
      cascade: boolean;
      text: string | null;
    }
  >(
    sql`SELECT c.relname::text AS tbl, k.contype::text AS kind,
        (SELECT pg_catalog.json_agg(a.attname ORDER BY x.i) FROM pg_catalog.unnest(k.conkey) WITH ORDINALITY x(n, i)
          JOIN pg_catalog.pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = x.n) AS cols,
        CASE WHEN k.contype = 'f' THEN (SELECT CASE WHEN fn.nspname = n.nspname THEN ''
            ELSE fn.nspname || '.' END || f.relname FROM pg_catalog.pg_class f
          JOIN pg_catalog.pg_namespace fn ON fn.oid = f.relnamespace
          WHERE f.oid = k.confrelid) END AS ref,
        (SELECT pg_catalog.json_agg(a.attname ORDER BY x.i) FROM pg_catalog.unnest(k.confkey) WITH ORDINALITY x(n, i)
          JOIN pg_catalog.pg_attribute a ON a.attrelid = k.confrelid AND a.attnum = x.n) AS ref_cols,
        k.confdeltype = 'c' AS cascade,
        CASE WHEN k.contype = 'c' THEN pg_get_constraintdef(k.oid) END AS text, k.conname::text AS o
      FROM pg_catalog.pg_constraint k
      JOIN pg_catalog.pg_class c ON c.oid = k.conrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = ${schema} AND k.contype IN ('p', 'u', 'f', 'c')
      UNION ALL
      SELECT c.relname::text, 'u',
        (SELECT pg_catalog.json_agg(a.attname ORDER BY x.i)
          FROM pg_catalog.unnest(i.indkey::int2[]) WITH ORDINALITY x(n, i)
          JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = x.n
          WHERE x.i <= i.indnkeyatts),
        NULL, NULL, false, NULL, i.indexrelid::text
      FROM pg_catalog.pg_index i
      JOIN pg_catalog.pg_class c ON c.oid = i.indrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = ${schema} AND i.indisunique AND NOT i.indisprimary
        AND i.indpred IS NULL AND i.indexprs IS NULL
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint k
          WHERE k.conindid = i.indexrelid AND k.contype = 'u')
      ORDER BY 1, 2, 8`,
  );
  for (const k of keys) {
    const t = out.get(k.tbl);
    if (!t) continue;
    const key = { columns: k.cols ?? [] };
    if (k.kind === 'p') t.primary = key;
    else if (k.kind === 'u') t.uniques.push(key);
    else if (k.kind === 'c') t.checks.push({ ...key, text: k.text ?? '' });
    else t.foreign.push({ ...key, table: k.ref ?? '', to: k.ref_cols ?? [], cascade: k.cascade });
  }
  return [...out.values()].sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1));
}
