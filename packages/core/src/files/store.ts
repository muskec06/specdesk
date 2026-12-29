// SPDX-License-Identifier: AGPL-3.0-or-later
import { createReadStream, createWriteStream } from 'node:fs';
import {
  access,
  constants,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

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
  /** Every key of a record's file, sorted (backups, D-120). */
  list(): Promise<string[]>;
  /** For files too large for the memory: there once all of it came. Returns its size. */
  putStream(key: string, data: AsyncIterable<Uint8Array>): Promise<number>;
  getStream(key: string): Promise<{ stream: Readable; bytes: number } | undefined>;
  /** Files that are about to come or go, for one that outlives the process (D-326). */
  journal?: FileJournal;
  /** What keeps a file of `bytes` from being stored; undefined when nothing does. */
  fault?(bytes: number): Promise<FileStoreFault | undefined>;
}

export type FileStoreFault = 'no room' | 'not writable';

export interface FileJournal {
  note(keys: readonly string[]): Promise<void>;
  settle(keys: readonly string[]): Promise<void>;
  /** The keys noted before that time and not settled. */
  before(time: Date): Promise<string[]>;
}

/** In place of an object: files made for somebody to fetch (faz-26/05b); in no backup. */
export const TAKE_OUT_FOLDER = '_take_out';
const listed = (key: string) => key.split('/')[1] !== TAKE_OUT_FOLDER;

/** Where the small version of a picture is, beside the picture itself (D-346). */
export const smallKey = (key: string): string => `${key}-small`;

const KEY_RE = /^[a-z0-9-]+\/[a-z0-9_]+\/[a-z0-9-]+$/;

function checkKey(key: string): string {
  if (!KEY_RE.test(key)) throw new Error(`bad file key '${key}'`);
  return key;
}

/** Files under `dir` on the local disk. */
export function diskStore(dir: string): FileStore {
  const at = (key: string) => join(dir, checkKey(key));
  /** Empty files named after the keys; not where the keys of files are. */
  const noted = join(dir, '_pending');
  const note = (key: string) => join(noted, checkKey(key).replaceAll('/', '~'));
  return {
    journal: {
      async note(keys) {
        await mkdir(noted, { recursive: true });
        for (const k of keys) await writeFile(note(k), '');
      },
      async settle(keys) {
        for (const k of keys) await rm(note(k), { force: true });
      },
      async before(time) {
        const out: string[] = [];
        const names = await readdir(noted).catch((e: NodeJS.ErrnoException) => {
          if (e.code === 'ENOENT') return [];
          throw e;
        });
        for (const n of names.sort()) {
          const key = n.replaceAll('~', '/');
          // Another server may have settled it meanwhile.
          const s = await stat(join(noted, n)).catch(() => undefined);
          if (KEY_RE.test(key) && s && s.mtime < time) out.push(key);
        }
        return out;
      },
    },
    async fault(bytes) {
      try {
        await mkdir(dir, { recursive: true });
        await access(dir, constants.W_OK);
        const s = await statfs(dir);
        return s.bavail * s.bsize < bytes ? 'no room' : undefined;
      } catch (e) {
        return ['ENOSPC', 'EDQUOT'].includes((e as NodeJS.ErrnoException).code ?? '')
          ? 'no room'
          : 'not writable';
      }
    },
    async put(key, data) {
      const p = at(key);
      await mkdir(dirname(p), { recursive: true });
      // Under its name there is all of it or nothing, also after a power cut.
      const partial = `${p}.partial`;
      try {
        const f = await open(partial, 'w');
        try {
          await f.writeFile(data);
          await f.sync();
        } finally {
          await f.close();
        }
        await rename(partial, p);
      } catch (e) {
        await rm(partial, { force: true }).catch(() => undefined);
        throw e;
      }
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
      // Left by a server that ended while writing.
      await rm(`${at(key)}.partial`, { force: true });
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
      return (await walk('', 0)).filter(listed).sort();
    },
    async putStream(key, data) {
      const p = at(key);
      await mkdir(dirname(p), { recursive: true });
      const partial = `${p}.partial`;
      try {
        await pipeline(Readable.from(data), createWriteStream(partial, { mode: 0o600 }));
        await rename(partial, p);
      } catch (e) {
        await rm(partial, { force: true });
        throw e;
      }
      return (await stat(p)).size;
    },
    async getStream(key) {
      try {
        const { size } = await stat(at(key));
        return { stream: createReadStream(at(key)), bytes: size };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw e;
      }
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
      return [...m.keys()].filter(listed).sort();
    },
    async putStream(key, data) {
      const all: Uint8Array[] = [];
      for await (const c of data) all.push(c);
      const bytes = new Uint8Array(Buffer.concat(all));
      m.set(checkKey(key), bytes);
      return bytes.byteLength;
    },
    async getStream(key) {
      const data = m.get(checkKey(key));
      return data && { stream: Readable.from([Buffer.from(data)]), bytes: data.byteLength };
    },
    keys: () => [...m.keys()].sort(),
  };
}
