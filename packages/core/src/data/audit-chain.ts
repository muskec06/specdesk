// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The history shows tampering (faz-32/08, D-325). The entries of a record are a chain: each has
 * its place `seq` and a `hash` over its content and the hash of the entry before. `audit_heads`
 * keeps the number and the last hash of each record, or the newest entries could go unseen.
 * It is no secret how the hash is made: who knows it and may write every table can make the chain
 * anew. It shows what was changed with a plain statement.
 */
import { sql, unsafeRaw, type Sql } from '../db/sql.js';
import type { Db } from '../db/types.js';

const shaText = (text: string) => `encode(sha256(convert_to(${text}, 'UTF8')), 'hex')`;

/** Everything the entry `a` says, as one text that does not depend on the session. */
const digestText = (a: string) =>
  shaText(`jsonb_build_array(${a}.id, ${a}.tenant_id, ${a}.app, ${a}.object, ${a}.record_id,
    to_char(${a}.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), ${a}.user_id, ${a}.action,
    ${a}.transition, ${a}.behalf_of, ${a}.proposal_id, ${a}.import_id, ${a}.changes)::text`);
const digest = unsafeRaw(digestText('a'));

/**
 * Part of the platform tables. The function writes an entry (its columns but `at`, `seq` and
 * `hash`): in the database, because it keeps its plans; written out with each save the chain cost
 * three times as much. The upsert holds the head until the end of the transaction, so that one
 * writes to a history at a time.
 */
export const AUDIT_CHAIN_DDL = `
ALTER TABLE sd_core.audit ADD COLUMN IF NOT EXISTS seq integer;
ALTER TABLE sd_core.audit ADD COLUMN IF NOT EXISTS hash text;
CREATE TABLE IF NOT EXISTS sd_core.audit_heads (
  tenant_id uuid NOT NULL,
  app text NOT NULL,
  object text NOT NULL,
  record_id uuid NOT NULL,
  entries integer NOT NULL,
  hash text NOT NULL,
  PRIMARY KEY (tenant_id, app, object, record_id)
);
CREATE OR REPLACE FUNCTION sd_core.audit_next(before text, entry text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$ SELECT ${shaText('before || entry')} $$;
CREATE OR REPLACE AGGREGATE sd_core.audit_chain(text) (SFUNC = sd_core.audit_next, STYPE = text);
CREATE OR REPLACE FUNCTION sd_core.audit_append(entry jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  a sd_core.audit := jsonb_populate_record(NULL::sd_core.audit, entry);
BEGIN
  a.at := clock_timestamp();
  a.hash := ${digestText('a')};
  INSERT INTO sd_core.audit_heads AS h (tenant_id, app, object, record_id, entries, hash)
    VALUES (a.tenant_id, a.app, a.object, a.record_id, 1, a.hash)
    ON CONFLICT (tenant_id, app, object, record_id) DO UPDATE
      SET entries = h.entries + 1, hash = ${shaText('h.hash || EXCLUDED.hash')}
    RETURNING h.entries, h.hash INTO a.seq, a.hash;
  INSERT INTO sd_core.audit SELECT a.*;
END $$;`;

const RECORD = unsafeRaw('tenant_id, app, object, record_id');

/** Makes the chains of the records that `of` picks as their entries are now. */
export async function sealAudit(db: Db, of: Sql = sql`true`): Promise<void> {
  await seal(db, sql`SELECT a.* FROM sd_core.audit a WHERE ${of}`);
}

/** Makes the chains of the entries in `entries`, which may say another object and changes. */
async function seal(db: Db, entries: Sql): Promise<void> {
  await db.query(sql`WITH w AS (
      SELECT a.id, a.object, a.changes,
        row_number() OVER r AS n, sd_core.audit_chain(${digest}) OVER r AS h
      FROM (${entries}) a
      WINDOW r AS (PARTITION BY ${RECORD} ORDER BY a.seq NULLS LAST, a.at, a.id)
    ), u AS (
      UPDATE sd_core.audit x SET object = w.object, changes = w.changes, seq = w.n, hash = w.h
      FROM w WHERE x.id = w.id
      RETURNING x.tenant_id, x.app, x.object, x.record_id, w.n, w.h
    )
    INSERT INTO sd_core.audit_heads (${RECORD}, entries, hash)
      SELECT DISTINCT ON (${RECORD}) ${RECORD}, n, h FROM u ORDER BY ${RECORD}, n DESC
      ON CONFLICT (${RECORD}) DO UPDATE SET entries = EXCLUDED.entries, hash = EXCLUDED.hash`);
}

/**
 * What does not fit: `changed` an entry says something else than it did, `gone` entries before it
 * were removed, `added` it was not written by the platform, `end` entries after it are missing.
 */
export type AuditFault = 'changed' | 'gone' | 'added' | 'end';

/** The first entry of a record that does not fit its history. */
export type AuditMisfit = {
  tenant_id: string;
  app: string;
  object: string;
  record_id: string;
  fault: AuditFault;
  /** The entry; for `end` the last one there is, or none. */
  id: string | null;
  at: string | null;
};

/** The first misfit of each record that `of` picks, oldest first. */
export async function auditMisfits(
  db: Db,
  of: Sql = sql`true`,
  limit?: number,
): Promise<AuditMisfit[]> {
  return db.query<AuditMisfit>(sql`WITH e AS (
      SELECT a.tenant_id, a.app, a.object, a.record_id, a.id, a.at, a.seq, a.hash,
        ${digest} AS digest, lag(a.hash) OVER r AS before, row_number() OVER r AS n
      FROM sd_core.audit a WHERE ${of}
      WINDOW r AS (PARTITION BY ${RECORD} ORDER BY a.seq NULLS LAST, a.at, a.id)
    ), bad AS (
      SELECT DISTINCT ON (${RECORD}) ${RECORD}, id, at,
        CASE WHEN seq IS NULL THEN 'added' WHEN seq > n THEN 'gone' ELSE 'changed' END AS fault
      FROM e WHERE seq IS DISTINCT FROM n OR hash IS NULL OR hash IS DISTINCT FROM
        CASE WHEN n = 1 THEN digest ELSE sd_core.audit_next(before, digest) END
      ORDER BY ${RECORD}, n
    ), tail AS (
      SELECT DISTINCT ON (${RECORD}) ${RECORD}, id, at, n, hash FROM e ORDER BY ${RECORD}, n DESC
    ), heads AS (
      SELECT ${RECORD}, entries, hash AS last FROM sd_core.audit_heads a WHERE ${of}
    ), ends AS (
      SELECT ${RECORD}, id, at, 'end' AS fault
      FROM tail FULL JOIN heads USING (${RECORD})
      WHERE entries IS DISTINCT FROM n OR last IS DISTINCT FROM hash
    )
    SELECT * FROM (
      SELECT ${RECORD}, fault, id, at FROM bad
      UNION ALL
      SELECT ${RECORD}, fault, id, at FROM ends
        WHERE (${RECORD}) NOT IN (SELECT ${RECORD} FROM bad)
    ) x ORDER BY at NULLS LAST, id ${limit === undefined ? sql`` : sql`LIMIT ${limit}`}`);
}

/**
 * Runs a change of old entries that the platform itself makes (erasing, emptying) and makes the
 * chains anew, so that nothing of what went stays in a hash. A chain that did not fit before stays
 * so: the platform does not cover up for somebody. `change` gives the entries it changed.
 */
export async function rewriteAudit(
  tx: Db,
  of: Sql,
  change: () => Promise<{ id: string }[]>,
): Promise<number> {
  await tx.query(sql`SELECT 1 FROM sd_core.audit_heads WHERE ${of}
    ORDER BY ${RECORD} FOR UPDATE`);
  const broken = await auditMisfits(tx, of);
  const changed = await change();
  if (!changed.length) return 0;
  const ids = changed.map((r) => r.id);
  const records = [...new Set(broken.map((b) => b.record_id))];
  await sealAudit(
    tx,
    sql`${of} AND a.record_id IN (SELECT record_id FROM sd_core.audit WHERE id = ANY(${ids}::uuid[]))
      AND NOT (a.record_id = ANY(${records}::uuid[]))`,
  );
  // It stays reported, but without a hash made from what went: those of later entries hold it too.
  if (records.length) {
    const touched = sql`${of} AND a.record_id = ANY(${records}::uuid[]) AND a.record_id IN
      (SELECT record_id FROM sd_core.audit WHERE id = ANY(${ids}::uuid[]))`;
    await tx.query(sql`UPDATE sd_core.audit a SET hash = NULL WHERE ${touched}`);
    await tx.query(sql`UPDATE sd_core.audit_heads a SET hash = '' WHERE ${touched}`);
  }
  return changed.length;
}

/**
 * An object of the app has another name, or some of its fields have (`fields`: old to new), or those
 * of its tables (`rows`, by the table as it is called now): its
 * entries say so, and their chains are made anew. One that did not fit stays so, as above.
 */
export async function renameAudit(
  tx: Db,
  app: string,
  {
    was,
    now,
    fields,
    rows = {},
  }: {
    was: string;
    now: string;
    fields: Readonly<Record<string, string>>;
    rows?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  },
): Promise<void> {
  const inside = Object.fromEntries(Object.entries(rows).filter(([, r]) => Object.keys(r).length));
  const olds = [
    ...Object.keys(fields),
    // A table that is renamed as well stands there under its old name or its new one.
    ...Object.keys(inside),
  ];
  const moved = was !== now;
  if (!moved && !olds.length) return;
  const names = sql`a.app = ${app} AND a.object IN (${was}, ${now})`;
  await tx.query(
    sql`SELECT 1 FROM sd_core.audit_heads a WHERE ${names} ORDER BY ${RECORD} FOR UPDATE`,
  );
  const broken = [...new Set((await auditMisfits(tx, names)).map((b) => b.record_id))];
  // In an entry with both names the new one was a field that has gone since: nothing goes with it.
  const has = sql`jsonb_exists_any(a.changes, ${olds}::text[])`;
  // The fields in the rows of a table: `[2, 2, [{ n, was, is }]]`.
  const side = (name: string) => sql`CASE WHEN jsonb_exists(l.v, ${name}) THEN
    jsonb_build_object(${name}::text, (SELECT coalesce(jsonb_object_agg(
      CASE WHEN x.now IS NULL OR jsonb_exists(l.v -> ${name}, x.now) THEN c.key ELSE x.now END,
      c.value), '{}') FROM jsonb_each(l.v -> ${name}) c
      LEFT JOIN jsonb_each_text(i.names) x(was, now) ON x.was = c.key)) ELSE '{}' END`;
  const value = Object.keys(inside).length
    ? sql`CASE WHEN i.names IS NOT NULL AND jsonb_typeof(e.value -> 2) = 'array'
        THEN jsonb_set(e.value, '{2}', (SELECT coalesce(jsonb_agg(
          (l.v - 'was' - 'is') || ${side('was')} || ${side('is')} ORDER BY l.at), '[]')
          FROM jsonb_array_elements(e.value -> 2) WITH ORDINALITY l(v, at)))
        ELSE e.value END`
    : sql`e.value`;
  const changes = olds.length
    ? sql`CASE WHEN ${has} THEN (
        SELECT jsonb_object_agg(CASE WHEN m.now IS NULL OR jsonb_exists(a.changes, m.now)
          THEN e.key ELSE m.now END, ${value})
        FROM jsonb_each(a.changes) e
        LEFT JOIN jsonb_each_text(${JSON.stringify(fields)}::jsonb) m(was, now) ON m.was = e.key
        LEFT JOIN jsonb_each(${JSON.stringify(inside)}::jsonb) i(name, names)
          ON i.name = coalesce(m.now, e.key))
      ELSE a.changes END`
    : sql`a.changes`;
  let both: string[] = [];
  if (moved) {
    // A record with entries under both: the time puts them in order.
    both = (
      await tx.query<{ id: string }>(sql`DELETE FROM sd_core.audit_heads h
        USING sd_core.audit_heads n WHERE h.app = ${app} AND h.object = ${was}
          AND n.tenant_id = h.tenant_id AND n.app = h.app AND n.object = ${now}
          AND n.record_id = h.record_id RETURNING h.record_id AS id`)
    ).map((r) => r.id);
    await tx.query(sql`UPDATE sd_core.audit_heads SET object = ${now}
      WHERE app = ${app} AND object = ${was}`);
  }
  const seq = both.length
    ? sql`CASE WHEN a.record_id = ANY(${both}::uuid[]) THEN NULL ELSE a.seq END`
    : sql`a.seq`;
  // Every entry of a record whose object or any of whose changes gets another name.
  const touched = moved
    ? names
    : sql`${names} AND a.record_id IN (SELECT a.record_id FROM sd_core.audit a
        WHERE ${names} AND ${has})`;
  const fits = broken.length ? sql`NOT (a.record_id = ANY(${broken}::uuid[]))` : sql`true`;
  await seal(
    tx,
    sql`SELECT a.id, a.tenant_id, a.app, ${now}::text AS object, a.record_id, a.at, a.user_id,
        a.action, a.transition, a.behalf_of, a.proposal_id, a.import_id, ${changes} AS changes,
        ${seq} AS seq
      FROM sd_core.audit a WHERE ${touched} AND ${fits}`,
  );
  if (!broken.length) return;
  const still = sql`a.record_id = ANY(${broken}::uuid[])`;
  await tx.query(sql`UPDATE sd_core.audit a SET object = ${now}, changes = ${changes}, hash = NULL
    WHERE ${touched} AND ${still}`);
  await tx.query(sql`UPDATE sd_core.audit_heads a SET hash = '' WHERE ${names} AND ${still}`);
}
