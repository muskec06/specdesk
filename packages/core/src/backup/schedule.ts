// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Scheduled backups (faz-13/02, D-160): a system job of the job runner writes the
 * `admin backup` file into a directory (a mounted volume) and keeps the newest N.
 */
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { SpecModel } from '@specdesk/spec';
import type { Db } from '../db/types.js';
import type { FileStore } from '../files/store.js';
import type { SystemJob } from '../jobs/runner.js';
import { backupDb, readBackupHeader, type BackupHeader, type BackupSummary } from './backup.js';

export const BACKUP_EXT = '.sdbackup';
export const BACKUP_JOB = 'sd:backup';

export interface ScheduledBackupOptions {
  dir: string;
  /** Cron in UTC, e.g. `0 2 * * *`. */
  cron: string;
  /** Newest backups of this app kept; older ones are removed after a good backup. */
  keep: number;
  files?: FileStore;
  specdesk?: string;
  /** Called after each backup (serve logs it). */
  onDone?: (file: string, summary: BackupSummary, removed: string[]) => void;
}

/** `<app>-YYYYMMDD-HHMMSS.sdbackup` (UTC): names sort by time. */
export function backupName(app: string, at: Date): string {
  const t = at.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `${app}-${t}${BACKUP_EXT}`;
}

const ownPattern = (app: string) =>
  new RegExp(`^${app.replace(/[^a-z0-9_]/gi, '\\$&')}-\\d{8}-\\d{6}\\${BACKUP_EXT}$`);

/** Removes all but the newest `keep` scheduled backups of the app; returns removed names. */
export async function pruneBackups(dir: string, app: string, keep: number): Promise<string[]> {
  const mine = (await readdir(dir)).filter((f) => ownPattern(app).test(f)).sort();
  const old = mine.slice(0, Math.max(0, mine.length - keep));
  for (const f of old) await rm(join(dir, f), { force: true });
  return old;
}

/** Writes one backup into `dir` (via a .partial file, so a cut-short one never counts). */
export async function writeBackup(
  db: Db,
  model: SpecModel,
  o: Omit<ScheduledBackupOptions, 'cron'>,
  now: Date,
): Promise<{ file: string; summary: BackupSummary; removed: string[] }> {
  await mkdir(o.dir, { recursive: true });
  const file = join(o.dir, backupName(model.app.name, now));
  const partial = `${file}.partial`;
  try {
    const summary = await backupDb(db, model, partial, {
      now,
      ...(o.files ? { files: o.files } : {}),
      ...(o.specdesk ? { specdesk: o.specdesk } : {}),
    });
    await rename(partial, file);
    const removed = await pruneBackups(o.dir, model.app.name, o.keep);
    return { file, summary, removed };
  } catch (e) {
    await rm(partial, { force: true });
    throw e;
  }
}

/** The job runner entry of scheduled backups. */
export function scheduledBackup(db: Db, model: SpecModel, o: ScheduledBackupOptions): SystemJob {
  return {
    name: BACKUP_JOB,
    cron: o.cron,
    utc: true,
    async run(now) {
      const r = await writeBackup(db, model, o, now);
      o.onDone?.(r.file, r.summary, r.removed);
    },
  };
}

export interface BackupListing {
  name: string;
  bytes: number;
  header?: BackupHeader;
  /** Why the header could not be read. */
  error?: string;
}

/** The backup files in a directory, newest name first. */
export async function listBackups(dir: string): Promise<BackupListing[]> {
  const names = (await readdir(dir))
    .filter((f) => f.endsWith(BACKUP_EXT))
    .sort()
    .reverse();
  const out: BackupListing[] = [];
  for (const name of names) {
    const path = join(dir, name);
    const bytes = (await stat(path)).size;
    try {
      out.push({ name, bytes, header: await readBackupHeader(path) });
    } catch (e) {
      out.push({ name, bytes, error: (e as Error).message });
    }
  }
  return out;
}
