// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRecordService, type Ctx, type RecordService } from '../data/records.js';
import { purgeDeleted } from '../data/trash.js';
import { uuidv7 } from '../data/uuid.js';
import { ConnectionFault } from '../db/faults.js';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { sweepFiles } from './journal.js';
import { createFileService, fileKey } from './service.js';
import { diskStore, type FileStore } from './store.js';

const { model } = loadSpec([
  { path: 'app.yaml', text: 'app: notes\nroles: [clerk]\n' },
  {
    path: 'objects/note.yaml',
    text: `object: note
title_field: title
fields:
  title: { type: text, required: true }
  file: { type: attachment }
  more: { type: attachment, multiple: true }
permissions: { clerk: all }
`,
  },
]);
const text = (name: string) => ({ name, type: 'text/plain', data: Buffer.from(name) });
const LATER = new Date(Date.now() + 60_000);

let db: Db;
let dir: string;
let store: FileStore;
let records: RecordService;
const ctx: Ctx = { tenantId: uuidv7(), roles: ['clerk'], locale: 'en' } as unknown as Ctx;
const pending = () => {
  try {
    return readdirSync(join(dir, '_pending'));
  } catch {
    return [];
  }
};

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model!));
  await db.query(sql`INSERT INTO sd_core.tenants (id, name) VALUES (${ctx.tenantId}, 'A')`);
  records = createRecordService(db, model!);
}, 60_000);
afterAll(() => db.close());
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'specdesk-journal-'));
  store = diskStore(dir);
  return () => rmSync(dir, { recursive: true });
});

describe('files and records stay together (faz-32/09)', () => {
  it('leaves nothing noted after what went well or was refused', async () => {
    const files = createFileService(model!, records, store);
    const doc = await files.insert(ctx, 'note', { title: 'a' }, { file: [text('1')] });
    await files.upload(ctx, 'note', doc.id, 'file', text('2'));
    expect(await store.list()).toHaveLength(1);
    await expect(files.insert(ctx, 'note', {}, { file: [text('3')] })).rejects.toThrow();
    expect(await store.list()).toHaveLength(1);
    await files.remove(ctx, 'note', doc.id, 'file');
    expect(await store.list()).toEqual([]);
    expect(pending()).toEqual([]);
  });

  it('keeps the file of a save nobody can tell about, and asks the database later', async () => {
    const unsure = (kept: boolean): RecordService => ({
      ...records,
      insert: async (...a: Parameters<RecordService['insert']>) => {
        if (kept) await records.insert(...a);
        throw new ConnectionFault(new Error('gone'), true);
      },
    });
    for (const kept of [true, false]) {
      const files = createFileService(model!, unsure(kept), store);
      await expect(
        files.insert(ctx, 'note', { title: 'b' }, { more: [text('x'), text('y')] }),
      ).rejects.toThrow('gone');
    }
    expect(await store.list()).toHaveLength(4);
    // Not yet: it may be a save that is still going on.
    expect(await sweepFiles(db, store, new Date(Date.now() - 60_000))).toBe(0);
    expect(await sweepFiles(db, store, LATER)).toBe(2);
    expect(await store.list()).toHaveLength(2);
    expect(pending()).toEqual([]);
  });

  it('takes away what a server that ended left, half written too', async () => {
    const key = fileKey(ctx, 'note', uuidv7());
    await store.put(key, Buffer.from('x'));
    await store.journal!.note([key]);
    writeFileSync(join(dir, `${key}.partial`), 'half');
    // One of an object this app does not have stays as it is.
    const other = fileKey(ctx, 'elsewhere', uuidv7());
    await store.put(other, Buffer.from('x'));
    await store.journal!.note([other]);
    expect(await sweepFiles(db, store, LATER)).toBe(1);
    expect(await store.list()).toEqual([other]);
    expect(readdirSync(join(dir, ctx.tenantId, 'note'))).toEqual([]);
    expect(pending()).toEqual([]);
  });

  it('asks every app of the database, and leaves files of other databases alone', async () => {
    await db.exec(`CREATE SCHEMA app_two; CREATE TABLE app_two.note
      (id uuid, tenant_id uuid, picture jsonb); CREATE TABLE app_two.other (tenant_id uuid)`);
    const id = uuidv7();
    await db.query(sql`INSERT INTO app_two.note VALUES
      (${uuidv7()}, ${ctx.tenantId}, ${{ id, name: 'a', size: 1, type: 'x/y' }})`);
    const [theirs, only, take, foreign] = [
      fileKey(ctx, 'note', id),
      fileKey(ctx, 'other', uuidv7()),
      fileKey(ctx, '_take_out', uuidv7()),
      fileKey({ tenantId: uuidv7() }, 'note', uuidv7()),
    ] as const;
    for (const k of [theirs, only, take, foreign]) await store.put(k, Buffer.from('x'));
    await store.journal!.note([theirs, only, take, foreign]);
    expect(await sweepFiles(db, store, LATER)).toBe(2);
    expect(await store.get(theirs)).toBeDefined();
    expect(await store.get(foreign)).toBeDefined();
    expect(await store.get(take)).toBeUndefined();
    // Noted still, for the server of that other database.
    expect(await store.journal!.before(LATER)).toEqual([foreign]);
    await db.exec('DROP SCHEMA app_two CASCADE');
  });

  it('deletes later what could not be deleted with its record', async () => {
    const files = createFileService(model!, records, store);
    const doc = await files.insert(ctx, 'note', { title: 'c' }, { file: [text('1')] });
    await records.remove(ctx, 'note', doc.id, doc.version);
    const no = vi.spyOn(store, 'delete').mockRejectedValue(new Error('busy'));
    expect(await purgeDeleted(db, model!, LATER, store)).toBe(1);
    no.mockRestore();
    expect(await store.list()).toHaveLength(1);
    expect(await sweepFiles(db, store, LATER)).toBe(1);
    expect(await store.list()).toEqual([]);
  });

  it('tells what keeps files from being stored', async () => {
    expect(await store.fault!(1)).toBeUndefined();
    expect(await store.fault!(Number.MAX_SAFE_INTEGER)).toBe('no room');
    writeFileSync(join(dir, 'plain'), '');
    expect(await diskStore(join(dir, 'plain')).fault!(1)).toBe('not writable');
  });
});
