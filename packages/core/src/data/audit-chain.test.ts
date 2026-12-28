// SPDX-License-Identifier: AGPL-3.0-or-later
/** The history shows what somebody changed by SQL (faz-32/08, D-325). */
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql, type Sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { ensurePlatformSchema } from '../platform/schema.js';
import { toPhysical } from '../schema/physical.js';
import { auditMisfits, rewriteAudit } from './audit-chain.js';
import { writeAudit } from './audit.js';
import { createRecordService, type RecordService } from './records.js';
import { createTimeline } from './timeline.js';
import { uuidv7 } from './uuid.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: chain\n' },
  {
    path: 'objects/note.yaml',
    text: 'object: note\nfields:\n  title: { type: text }\n  qty: int\npermissions: { r: all }\n',
  },
]).model!;
const ctx = { tenantId: uuidv7(), userId: uuidv7(), roles: ['r'] };
let db: Db;
let svc: RecordService;
let id = '';
let entries: string[] = [];

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  svc = createRecordService(db, model);
});
afterAll(() => db.close());

/** A record with four entries, and one beside it that stays as it is. */
beforeEach(async () => {
  await db.exec('DELETE FROM sd_core.audit; DELETE FROM sd_core.audit_heads');
  await svc.insert(ctx, 'note', { title: 'other' });
  const n = await svc.insert(ctx, 'note', { title: 'a' });
  id = n.id;
  for (const [i, title] of ['b', 'c', 'd'].entries())
    await svc.update(ctx, 'note', id, { version: i + 1, title, qty: i });
  entries = (
    await db.query<{ id: string }>(
      sql`SELECT id FROM sd_core.audit WHERE record_id = ${id} ORDER BY seq`,
    )
  ).map((r) => r.id);
});

const found = async () =>
  (await auditMisfits(db)).map((b) => [
    b.record_id === id ? 'it' : 'another',
    b.fault,
    b.id === null ? null : entries.indexOf(b.id),
  ]);
const no = (i: number) => entries[i]!;

describe('a history that shows tampering', () => {
  it('fits after ordinary work', async () => {
    expect(entries).toHaveLength(4);
    expect(await found()).toEqual([]);
  });

  it.each<[string, () => Sql, unknown[]]>([
    [
      'a changed value',
      () => sql`UPDATE sd_core.audit SET changes = '{"title": ["a", "x"]}' WHERE id = ${no(1)}`,
      ['it', 'changed', 1],
    ],
    [
      'another person',
      () => sql`UPDATE sd_core.audit SET user_id = ${uuidv7()} WHERE id = ${no(0)}`,
      ['it', 'changed', 0],
    ],
    [
      'another time, a microsecond later',
      () => sql`UPDATE sd_core.audit SET at = at + interval '1 microsecond' WHERE id = ${no(3)}`,
      ['it', 'changed', 3],
    ],
    [
      'a removed entry',
      () => sql`DELETE FROM sd_core.audit WHERE id = ${no(1)}`,
      ['it', 'gone', 2],
    ],
    [
      'a removed first entry',
      () => sql`DELETE FROM sd_core.audit WHERE id = ${no(0)}`,
      ['it', 'gone', 1],
    ],
    [
      'a removed newest entry',
      () => sql`DELETE FROM sd_core.audit WHERE id = ${no(3)}`,
      ['it', 'end', 2],
    ],
    [
      'a history removed as a whole',
      () => sql`DELETE FROM sd_core.audit WHERE record_id = ${id}`,
      ['it', 'end', null],
    ],
    [
      'two entries in each other’s place',
      () => sql`UPDATE sd_core.audit SET seq = 5 - seq WHERE id IN (${no(1)}, ${no(2)})`,
      ['it', 'changed', 2],
    ],
    [
      'an entry put there',
      () => sql`INSERT INTO sd_core.audit (id, tenant_id, app, object, record_id, action)
        VALUES (${uuidv7()}, ${ctx.tenantId}, 'chain', 'note', ${id}, 'delete')`,
      ['it', 'added', -1],
    ],
    [
      'an entry moved to another record',
      () => sql`UPDATE sd_core.audit SET record_id = ${uuidv7()}, seq = 1 WHERE id = ${no(3)}`,
      ['another', 'changed', 3],
    ],
  ])('finds %s', async (_name, change, expected) => {
    await db.query(change());
    expect(await found()).toContainEqual(expected);
    // The record goes on, and what was found stays found.
    const row = (await svc.get(ctx, 'note', id))!;
    await svc.update(ctx, 'note', id, { version: row.version, title: 'later' });
    expect((await found()).filter(([r]) => r === expected[0])[0]![0]).toBe(expected[0]);
  });

  it('says so with the history of the record, on its first page', async () => {
    const timeline = createTimeline(db, model);
    expect(await timeline.record(ctx, 'note', id)).not.toHaveProperty('tampered');
    await db.query(sql`UPDATE sd_core.audit SET changes = '{}' WHERE id = ${no(2)}`);
    const page = await timeline.record(ctx, 'note', id, { limit: 2 });
    expect(page.tampered).toMatchObject({ fault: 'changed', id: no(2) });
    const older = await timeline.record(ctx, 'note', id, { before: page.next! });
    expect(older).not.toHaveProperty('tampered');
  });

  it('fits when many write to one history at once', async () => {
    const one = uuidv7();
    const app = { tenantId: ctx.tenantId, userId: undefined, app: 'chain', object: 'note' };
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        db.transaction((tx) =>
          writeAudit(tx, { ...app, recordId: one, action: 'update', changes: { qty: [i, i + 1] } }),
        ),
      ),
    );
    expect(await found()).toEqual([]);
  });

  const empty = () =>
    db.query<{ id: string }>(
      sql`UPDATE sd_core.audit SET changes = '{}' WHERE record_id = ${id} RETURNING id`,
    );
  it('fits after the platform took values out, and no hash of them stays', async () => {
    const hashes = () =>
      db.query<{ hash: string }>(
        sql`SELECT hash FROM sd_core.audit WHERE record_id = ${id} ORDER BY seq`,
      );
    const before = (await hashes()).map((r) => r.hash);
    expect(await rewriteAudit(db, sql`record_id = ${id}`, empty)).toBe(4);
    expect(await found()).toEqual([]);
    for (const { hash } of await hashes()) expect(before).not.toContain(hash);
  });

  it('does not cover up what was changed before', async () => {
    await db.query(sql`UPDATE sd_core.audit SET user_id = NULL WHERE id = ${no(1)}`);
    await rewriteAudit(db, sql`record_id = ${id}`, empty);
    expect((await found()).map(([r]) => r)).toEqual(['it']);
  });

  it('gives old entries their chain once, when the database is upgraded', async () => {
    await db.exec(`UPDATE sd_core.audit SET seq = NULL, hash = NULL;
      DROP TABLE sd_core.audit_heads;
      UPDATE sd_core.meta SET value = '33' WHERE key = 'platform_schema'`);
    await ensurePlatformSchema(db);
    expect(await found()).toEqual([]);
    await db.query(sql`UPDATE sd_core.audit SET hash = NULL WHERE id = ${no(2)}`);
    // Setting the number back does not make them anew.
    await db.exec(`UPDATE sd_core.meta SET value = '33' WHERE key = 'platform_schema'`);
    await ensurePlatformSchema(db);
    expect(await found()).toEqual([['it', 'changed', 2]]);
  });
});
