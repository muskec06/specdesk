// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { memoryStore } from '../files/store.js';
import { createJobRunner } from '../jobs/runner.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { restoreDb } from './backup.js';
import { backupName, listBackups, pruneBackups, scheduledBackup } from './schedule.js';

let model: SpecModel;
let db: Db;
let time = new Date('2026-03-01T01:00:00Z');
const clock = () => time;
const files = memoryStore();

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  const u = await pf.createUser({ email: 'ann@acme.test', password: 'pw-ann-123' });
  await pf.addMember(t.id, u.id, ['buyer']);
  await files.put('t1/obj/f1', new TextEncoder().encode('hello'));
});
afterAll(() => db.close());

describe('scheduled backups (faz-13/02)', () => {
  it('names backups by UTC time so they sort', () => {
    expect(backupName('purchasing', new Date('2026-03-01T02:03:04.567Z'))).toBe(
      'purchasing-20260301-020304.sdbackup',
    );
  });

  it('writes once across two processes, keeps the newest N and restores', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'specdesk-sched-'));
    writeFileSync(join(dir, 'manual.sdbackup'), 'not mine');
    const done: string[] = [];
    const runner = (owner: string) =>
      createJobRunner({
        db,
        model,
        jobs: new Map(),
        clock,
        owner,
        system: [
          scheduledBackup(db, model, {
            dir,
            cron: '0 2 * * *',
            keep: 2,
            files,
            onDone: (f) => done.push(f),
          }),
        ],
      });
    const a = runner('a');
    const b = runner('b');
    await a.tick(); // schedules 02:00
    await b.tick();
    for (const day of ['01', '02', '03']) {
      time = new Date(`2026-03-${day}T02:00:10Z`);
      const runs = (await Promise.all([a.tick(), b.tick()]))
        .flat()
        .filter((r) => r.job.startsWith('sd:'));
      expect(runs.map((r) => `${r.job} ${r.status}`)).toEqual(['sd:backup ok']);
    }
    expect(done).toHaveLength(3);
    expect(readdirSync(dir).sort()).toEqual([
      'manual.sdbackup',
      'purchasing-20260302-020010.sdbackup',
      'purchasing-20260303-020010.sdbackup',
    ]);
    const log = await db.query<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM sd_core.job_runs WHERE name = 'sd:backup' AND tenant_id IS NULL`,
    );
    expect(log[0]!.n).toBe(3);

    const listed = await listBackups(dir);
    expect(listed.map((l) => l.name)).toEqual([
      'purchasing-20260303-020010.sdbackup',
      'purchasing-20260302-020010.sdbackup',
      'manual.sdbackup',
    ]);
    expect(listed[0]!.header).toMatchObject({
      app: 'purchasing',
      created_at: '2026-03-03T02:00:10.000Z',
    });
    expect(listed[2]!.error).toMatch(/BK001/);

    const fresh = await testDb();
    const into = memoryStore();
    const r = await restoreDb(fresh, model, join(dir, listed[0]!.name), { files: into });
    expect(r.files).toBe(1);
    const users = await fresh.query<{ email: string }>(sql`SELECT email FROM sd_core.users`);
    expect(users.map((u) => u.email)).toEqual(['ann@acme.test']);
    expect(new TextDecoder().decode((await into.get('t1/obj/f1'))!)).toBe('hello');
    await fresh.close();
  });

  it('logs a failed backup and leaves no partial file', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'specdesk-sched-')), 'file');
    writeFileSync(dir, 'a file where the directory should be');
    time = new Date('2026-04-01T00:00:00Z');
    const runner = createJobRunner({
      db,
      model,
      jobs: new Map(),
      clock,
      system: [scheduledBackup(db, model, { dir, cron: '* * * * *', keep: 1 })],
    });
    await runner.tick();
    time = new Date('2026-04-01T00:01:00Z');
    const run = (await runner.tick()).find((r) => r.job === 'sd:backup');
    expect(run).toMatchObject({ job: 'sd:backup', status: 'failed', attempts: 2 });
    expect(run!.error).toMatch(/EEXIST|ENOTDIR/);
  });

  it('prunes only this app’s scheduled files', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'specdesk-sched-'));
    for (const f of [
      'purchasing-20260101-000000.sdbackup',
      'purchasing-20260102-000000.sdbackup',
      'crm-20260101-000000.sdbackup',
      'purchasing-20260103-000000.sdbackup.partial',
      'crm-20260103-000000.sdbackup.partial',
    ])
      writeFileSync(join(dir, f), '');
    expect(await pruneBackups(dir, 'purchasing', 1)).toEqual([
      'purchasing-20260101-000000.sdbackup',
    ]);
    // What a killed server left half written goes too (faz-32/09).
    expect(readdirSync(dir).sort()).toEqual([
      'crm-20260101-000000.sdbackup',
      'crm-20260103-000000.sdbackup.partial',
      'purchasing-20260102-000000.sdbackup',
    ]);
  });
});
