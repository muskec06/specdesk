// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A PGlite folder is one process's (D-343): a second one reads old pages and writes over new ones,
 * and the database is broken. A file beside the folder names who has it open; the file of a process
 * that is gone counts for nothing, so a crash leaves nothing to tidy up.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FolderInUse } from './faults.js';

const mine = new Set<string>();

/** When a process began, where the system says so: numbers of processes are given out again. */
function began(pid: number): string {
  try {
    // After the name in brackets, which may hold anything: the 20th field from there.
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? '';
  } catch {
    return '';
  }
}

function lives(pid: number, since: string): boolean {
  if (pid === process.pid) return false;
  try {
    process.kill(pid, 0);
  } catch (e) {
    // Of another user: it lives.
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') return false;
  }
  return !since || began(pid) === since;
}

/** Takes the folder; returns how to give it back. */
export function lockFolder(folder: string): () => void {
  const dir = resolve(folder);
  const file = `${dir}.lock`;
  if (mine.has(dir)) throw new FolderInUse(folder, process.pid, file);
  const text = `${process.pid} ${began(process.pid)}\n`;
  for (let left = 3; ; left--)
    try {
      writeFileSync(file, text, { flag: 'wx' });
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      let had: string[];
      try {
        had = readFileSync(file, 'utf8').trim().split(' ');
      } catch {
        had = [];
      }
      const pid = Number(had[0]);
      // Without a number the other one is just writing it, or was stopped before it could.
      if (pid ? lives(pid, had[1] ?? '') : left === 3) {
        if (pid) throw new FolderInUse(folder, pid, file);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        continue;
      }
      if (!left) throw e;
      rmSync(file, { force: true });
    }
  mine.add(dir);
  return () => {
    if (mine.delete(dir)) rmSync(file, { force: true });
  };
}
