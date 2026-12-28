// SPDX-License-Identifier: AGPL-3.0-or-later
import { auditMisfits } from '../data/audit-chain.js';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import { createRecordService, type Ctx } from '../data/records.js';
import { memoryStore } from '../files/store.js';
import { applyMigration } from '../migrate/store.js';
import {
  PLATFORM_SCHEMA_VERSION,
  ensurePlatformSchema,
  platformSchemaVersion,
} from '../platform/schema.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { backupDb, readBackupHeader, restoreDb } from './backup.js';

let model: SpecModel;
const dir = mkdtempSync(join(tmpdir(), 'specdesk-backup-'));

beforeAll(async () => {
  const r = await loadSpecDir(
    fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)),
  );
  model = r.model!;
});

describe('backup and restore (D-120)', () => {
  it('round-trips the platform, the app data and the files', async () => {
    const db = await testDb();
    await applyMigration(db, toPhysical(model), { model });
    const pf = createPlatform(db);
    const t = await pf.createTenant('Acme');
    const u = await pf.createUser({ email: 'ann@acme.test', password: 'pw-ann-123' });
    await pf.addMember(t.id, u.id, ['buyer', 'approver']);
    const ctx: Ctx = { tenantId: t.id, userId: u.id, roles: ['buyer', 'approver'] };
    const svc = createRecordService(db, model);
    const s = await svc.insert(ctx, 'supplier', { supplier_name: 'Nordwind' });
    const i = await svc.insert(ctx, 'item', { item_code: 'A1', item_name: 'Bolt', unit: 'pcs' });
    const po = await svc.insert(ctx, 'purchase_order', {
      supplier: s.id,
      order_date: '2026-12-12',
      lines: [{ item: i.id, qty: '2.5', price: '10.50' }],
    });
    const files = memoryStore();
    await files.put(`${t.id}/supplier/${s.id}`, new Uint8Array([0, 1, 2, 255]));

    const file = join(dir, 'acme.sdbackup');
    const made = await backupDb(db, model, file, {
      files,
      specdesk: '0.0.0',
      now: new Date('2026-12-15T00:00:00Z'),
    });
    expect(made).toMatchObject({ files: 1 });
    expect(made.rows).toBeGreaterThanOrEqual(8);
    expect(await readBackupHeader(file)).toEqual({
      format: 'specdesk-backup',
      version: 1,
      app: 'purchasing',
      schema: 'app_purchasing',
      platform_schema: PLATFORM_SCHEMA_VERSION,
      created_at: '2026-12-15T00:00:00.000Z',
      specdesk: '0.0.0',
    });
    await db.close();

    const fresh = await testDb();
    const restored = memoryStore();
    const r = await restoreDb(fresh, model, file, { files: restored });
    expect(r).toMatchObject({ rows: made.rows, files: 1, dropped: [] });
    expect(await restored.get(`${t.id}/supplier/${s.id}`)).toEqual(new Uint8Array([0, 1, 2, 255]));
    const svc2 = createRecordService(fresh, model);
    const back = await svc2.get(ctx, 'purchase_order', po.id as string);
    expect(back).toEqual(po);
    expect(await createPlatform(fresh).checkPassword('ann@acme.test', 'pw-ann-123')).toMatchObject({
      id: u.id,
    });
    // The numbers go on where they were; also from a backup made before the counters were in it.
    const more = await svc2.insert(ctx, 'purchase_order', {
      supplier: s.id,
      order_date: '2026-12-12',
      lines: [{ item: i.id, qty: '1', price: '1' }],
    });
    expect(more.record_name).toBe(String(po.record_name).replace(/1$/, '2'));
    const old = await testDb();
    const lines = gunzipSync(readFileSync(file)).toString().split('\n');
    const cut = lines.findIndex((l) => l.startsWith('{"table":"sd_meta.series"'));
    expect(cut).toBeGreaterThan(0);
    const until = lines.findIndex((l, n) => n > cut && /^\{"(table|file|end)":/.test(l));
    lines.splice(cut, until - cut);
    writeFileSync(file, gzipSync(lines.join('\n')));
    await restoreDb(old, model, file);
    const again = await createRecordService(old, model).insert(ctx, 'purchase_order', {
      supplier: s.id,
      order_date: '2026-12-12',
      lines: [{ item: i.id, qty: '1', price: '1' }],
    });
    expect(again.record_name).toBe(more.record_name);
    await old.close();
    expect(await auditMisfits(fresh)).toEqual([]);
    // A second restore into the same database is refused.
    await expect(restoreDb(fresh, model, file)).rejects.toThrow(/^BK004 the database has tenants/);
    await fresh.close();
  }, 60_000);

  it('refuses files that are not complete backups', async () => {
    const db = await testDb();
    const bad = join(dir, 'bad.sdbackup');
    writeFileSync(bad, gzipSync('{"hello":1}\n'));
    await expect(restoreDb(db, model, bad)).rejects.toThrow(/^BK001 not a specdesk backup/);
    // Cut the end line off a real backup.
    const good = join(dir, 'empty.sdbackup');
    await backupDb(db, model, good);
    const text = gunzipSync(readFileSync(good)).toString().trimEnd().split('\n');
    writeFileSync(bad, gzipSync(text.slice(0, -1).join('\n') + '\n'));
    await expect(restoreDb(db, model, bad)).rejects.toThrow(/^BK005 backup is cut short/);
    const newer = JSON.parse(text[0]!) as Record<string, unknown>;
    newer['platform_schema'] = 99;
    writeFileSync(bad, gzipSync([JSON.stringify(newer), ...text.slice(1)].join('\n')));
    await expect(readBackupHeader(bad)).rejects.toThrow(/^BK002 backup has platform schema 99/);
    await db.close();
  }, 30_000);
});

describe('platform schema versions (D-120)', () => {
  it('upgrades a database made before sd_core.meta and keeps its data', async () => {
    const db = await testDb();
    await db.exec(readFileSync(new URL('../../fixtures/platform-v1.sql', import.meta.url), 'utf8'));
    expect(await platformSchemaVersion(db)).toBe(1);
    await applyMigration(db, toPhysical(model), { model });
    expect(await platformSchemaVersion(db)).toBe(PLATFORM_SCHEMA_VERSION);
    const pf = createPlatform(db);
    const user = await pf.findUserByEmail('old@example.test');
    expect(user).toMatchObject({ full_name: 'Old User' });
    await pf.setUserLang(user!.id, 'tr');
    expect(await pf.userLang(user!.id)).toBe('tr');
    const [m] = await db.query<{ roles: string[] }>(
      sql`SELECT roles FROM sd_core.memberships WHERE user_id = ${user!.id}`,
    );
    expect(m!.roles).toEqual(['buyer']);
    await db.close();
  });

  it('refuses a database from a newer specdesk', async () => {
    const db = await testDb();
    await ensurePlatformSchema(db);
    await db.query(sql`UPDATE sd_core.meta SET value = '99' WHERE key = 'platform_schema'`);
    await expect(ensurePlatformSchema(db)).rejects.toThrow(
      `database:sd_core.meta PL010 platform schema 99 is newer than this specdesk (${PLATFORM_SCHEMA_VERSION})`,
    );
    await db.close();
  });
});
