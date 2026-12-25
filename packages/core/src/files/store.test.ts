// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { diskStore, memoryStore } from './store.js';

const KEY = 't1/_take_out/f1';
async function* parts(fail = false) {
  await Promise.resolve();
  yield Buffer.from('one ');
  if (fail) throw new Error('stopped');
  yield Buffer.from('two');
}

describe('files too large for the memory (faz-26/05b)', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'specdesk-store-'));
  });
  afterAll(() => rmSync(dir, { recursive: true }));

  it('writes and reads them in parts, in both stores', async () => {
    for (const store of [diskStore(dir), memoryStore()]) {
      expect(await store.getStream(KEY)).toBeUndefined();
      expect(await store.putStream(KEY, parts())).toBe(7);
      const file = (await store.getStream(KEY))!;
      expect(file.bytes).toBe(7);
      const read: Buffer[] = [];
      for await (const c of file.stream) read.push(c as Buffer);
      expect(Buffer.concat(read).toString()).toBe('one two');
      expect(await store.list()).toEqual([]);
      await store.delete(KEY);
      expect(await store.getStream(KEY)).toBeUndefined();
    }
  });

  it('leaves nothing of one that stopped half way', async () => {
    const store = diskStore(dir);
    await expect(store.putStream(KEY, parts(true))).rejects.toThrow('stopped');
    expect(existsSync(join(dir, `${KEY}.partial`))).toBe(false);
    expect(await store.getStream(KEY)).toBeUndefined();
    writeFileSync(join(dir, `${KEY}.partial`), 'half');
    await store.delete(KEY);
    expect(existsSync(join(dir, `${KEY}.partial`))).toBe(false);
  });
});
