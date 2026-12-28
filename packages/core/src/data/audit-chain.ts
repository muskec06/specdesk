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
  await db.query(sql`WITH w AS (
      SELECT a.id, row_number() OVER r AS n, sd_core.audit_chain(${digest}) OVER r AS h
      FROM sd_core.audit a WHERE ${of}
      WINDOW r AS (PARTITION BY ${RECORD} ORDER BY a.seq NULLS LAST, a.at, a.id)
    ), u AS (
      UPDATE sd_core.audit x SET seq = w.n, hash = w.h FROM w WHERE x.id = w.id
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
