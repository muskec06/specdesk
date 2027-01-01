// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What an organisation had in the last release is all there after the upgrade (faz-27/01). The
 * fixtures were written by that release itself (scripts/release-fixture.mjs).
 */
import { auditMisfits } from '../data/audit-chain.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { beforeAll, describe, expect, it } from 'vitest';
import { restoreDb } from '../backup/backup.js';
import { createRecordService } from '../data/records.js';
import { sql, type Sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { memoryStore } from '../files/store.js';
import { PLATFORM_SCHEMA_VERSION, platformSchemaVersion } from '../platform/schema.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { applyMigration, planMigration } from './store.js';

const path = (p: string) => fileURLToPath(new URL(`../../fixtures/${p}`, import.meta.url));
const RELEASES = ['0.2.0', '0.3.0'];

type Row = Record<string, unknown>;
/** Every row of every table, by table; without what the platform writes about itself. */
async function everything(db: Db): Promise<Map<string, Row[]>> {
  const out = new Map<string, Row[]>();
  for (const { t } of await db.query<{ t: string }>(sql`
      SELECT table_schema || '.' || table_name AS t FROM information_schema.tables
      WHERE table_schema IN ('sd_core', 'sd_meta', 'app_purchasing')
        AND table_name NOT IN ('meta', 'schema_snapshot') ORDER BY 1`)) {
    const q: Sql = {
      text: `SELECT to_jsonb(x) AS j FROM ${t} x ORDER BY to_jsonb(x)::text COLLATE "C"`,
      values: [],
    };
    out.set(
      t,
      (await db.query<{ j: Row }>(q)).map((r) => r.j),
    );
  }
  return out;
}
/** The rows with the columns they had: a new version adds some. One that differs is shown beside the row with its id. */
const asBefore = (now: Row[], was: Row[]) =>
  was.map((w) => {
    const is = (n: Row, keys: string[]) =>
      keys.every((k) => JSON.stringify(n[k]) === JSON.stringify(w[k]));
    const same = now.find((n) => is(n, Object.keys(w))) ?? now.find((n) => is(n, ['id']));
    return same && Object.fromEntries(Object.keys(w).map((k) => [k, same[k]]));
  });

describe.each(RELEASES)('upgrade of what %s wrote', (release) => {
  let model: SpecModel;
  const old = () => readFileSync(path(`release-${release}.sql`), 'utf8');
  beforeAll(async () => {
    const r = await loadSpecDir(
      fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)),
    );
    model = r.model!;
  });

  /** The password works, and the next record gets the next number. */
  const next = async (db: Db) => {
    const [t] = await db.query<{ id: string }>(sql`SELECT id FROM sd_core.tenants`);
    const user = await createPlatform(db).checkPassword('old@example.test', 'old-password-1');
    const doc = await createRecordService(db, model).insert(
      { tenantId: t!.id, userId: user!.id, roles: ['buyer'] },
      'supplier',
      { supplier_name: 'After the upgrade' },
    );
    return doc.record_name;
  };

  it('changes no value and loses no row', async () => {
    const db = await testDb();
    await db.exec(old());
    const before = await everything(db);
    expect(before.get('sd_core.audit')!.length).toBeGreaterThan(20);
    const physical = toPhysical(model);
    expect((await planMigration(db, physical)).refused).toEqual([]);
    await applyMigration(db, physical, { model });
    expect(await platformSchemaVersion(db)).toBe(PLATFORM_SCHEMA_VERSION);
    const after = await everything(db);
    for (const [t, rows] of before) {
      expect(after.get(t)?.length, t).toBe(rows.length);
      expect(asBefore(after.get(t)!, rows), t).toEqual(rows);
    }
    // A second start changes nothing more.
    await applyMigration(db, physical, { model });
    expect(await everything(db)).toEqual(after);
    expect(await next(db)).toBe('SUP-00002');
    expect(await auditMisfits(db)).toEqual([]);
    await db.close();
  }, 60_000);

  it('restores its backup', async () => {
    const was = await testDb();
    await was.exec(old());
    const before = await everything(was);
    await was.close();
    const db = await testDb();
    const files = memoryStore();
    const r = await restoreDb(db, model, path(`release-${release}.sdbackup`), { files });
    expect(r.dropped).toEqual([]);
    expect(r.files).toBe(1);
    expect(files.keys()).toHaveLength(1);
    const after = await everything(db);
    // That release did not back its counters up: they are counted again from the records.
    for (const [t, rows] of before)
      if (!t.startsWith('sd_meta.')) expect(asBefore(after.get(t)!, rows), t).toEqual(rows);
    expect(await next(db)).toBe('SUP-00002');
    expect(await auditMisfits(db)).toEqual([]);
    await db.close();
  }, 60_000);
});
