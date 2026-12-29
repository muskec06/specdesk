// SPDX-License-Identifier: AGPL-3.0-or-later
/** A local database is one process's (D-343). */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { FolderInUse } from './faults.js';
import { createPgliteDb } from './pglite.js';
import { lockFolder } from './pglite-lock.js';
import { sql } from './sql.js';

const base = mkdtempSync(join(tmpdir(), 'specdesk-lock-'));
const ends: (() => unknown)[] = [];
afterEach(() => ends.splice(0).forEach((f) => f()));
const lock = join(base, 'a.lock');

it('is refused to a second one until the first is done', async () => {
  const one = await createPgliteDb(join(base, 'a'));
  await expect(createPgliteDb(join(base, 'a'))).rejects.toThrow(/is open in another program/);
  await one.close();
  expect(existsSync(lock)).toBe(false);
  const two = await createPgliteDb(join(base, 'a'));
  expect(await two.query(sql`SELECT 1 AS n`)).toEqual([{ n: 1 }]);
  await two.close();
}, 60_000);

it('is refused while the other process lives, and free when it is gone', async () => {
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  ends.push(() => other.kill('SIGKILL'));
  writeFileSync(lock, `${other.pid}`);
  expect(() => lockFolder(join(base, 'a'))).toThrow(FolderInUse);
  expect(() => lockFolder(join(base, 'a'))).toThrow(new RegExp(`process ${other.pid}`));
  // The number belongs to another program by now.
  if (existsSync(`/proc/${other.pid}/stat`)) {
    writeFileSync(lock, `${other.pid} 1`);
    lockFolder(join(base, 'a'))();
  }
  writeFileSync(lock, `${other.pid}`);
  const gone = new Promise((r) => other.once('exit', r));
  other.kill('SIGKILL');
  await gone;
  lockFolder(join(base, 'a'))();
  // Stopped before it could write its number.
  writeFileSync(lock, '');
  lockFolder(join(base, 'a'))();
  expect(existsSync(lock)).toBe(false);
});

it('leaves nothing behind', () => rmSync(base, { recursive: true }));
