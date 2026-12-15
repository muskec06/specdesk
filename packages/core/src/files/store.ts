// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * Where file contents live (D-103). Keys are `<tenant>/<object>/<file id>`, built by the
 * file service only; drivers treat them as opaque paths.
 */
export interface FileStore {
  put(key: string, data: Uint8Array): Promise<void>;
  /** Undefined when the key holds nothing. */
  get(key: string): Promise<Uint8Array | undefined>;
  /** No error when the key holds nothing. */
  delete(key: string): Promise<void>;
  /** Every key, sorted (backups, D-120). */
  list(): Promise<string[]>;
}

const KEY_RE = /^[a-z0-9-]+\/[a-z0-9_]+\/[a-z0-9-]+$/;

function checkKey(key: string): string {
  if (!KEY_RE.test(key)) throw new Error(`bad file key '${key}'`);
  return key;
}

/** Files under `dir` on the local disk. */
export function diskStore(dir: string): FileStore {
  const at = (key: string) => join(dir, checkKey(key));
  return {
    async put(key, data) {
      const p = at(key);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, data);
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(at(key)));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw e;
      }
    },
    async delete(key) {
      await rm(at(key), { force: true });
    },
    async list() {
      // Keys are tenant/object/id: three levels of folders and files.
      const walk = async (rel: string, depth: number): Promise<string[]> => {
        let names: string[];
        try {
          names = await readdir(join(dir, rel));
        } catch (e) {
          if (['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) return [];
          throw e;
        }
        const out: string[] = [];
        for (const n of names) {
          const k = rel ? `${rel}/${n}` : n;
          if (depth === 2) {
            if (KEY_RE.test(k)) out.push(k);
          } else out.push(...(await walk(k, depth + 1)));
        }
        return out;
      };
      return (await walk('', 0)).sort();
    },
  };
}

/** Files in memory (tests, `--pglite memory://`). */
export function memoryStore(): FileStore & { keys(): string[] } {
  const m = new Map<string, Uint8Array>();
  return {
    async put(key, data) {
      m.set(checkKey(key), data.slice());
    },
    async get(key) {
      return m.get(checkKey(key));
    },
    async delete(key) {
      m.delete(checkKey(key));
    },
    async list() {
      return [...m.keys()].sort();
    },
    keys: () => [...m.keys()].sort(),
  };
}
