// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What objects and fields were called before (faz-41/01, D-387). Every row of the platform has the
 * name of today; what lies outside of the database keeps the old one: files, addresses in emails,
 * printed codes. `sd_core.renames` leads from there to the object.
 */
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { FileStore } from '../files/store.js';

/** Objects by a name they had before; of two that had it the later one. */
export async function renamedObjects(db: Db, app: string): Promise<Record<string, string>> {
  const [there] = await db.query<{ ok: boolean }>(
    sql`SELECT to_regclass('sd_core.renames') IS NOT NULL AS ok`,
  );
  if (!there!.ok) return {};
  const rows = await db.query<{ was: string; object: string }>(sql`
    SELECT was, object FROM sd_core.renames WHERE app = ${app} AND field = '' ORDER BY at, object`);
  return Object.fromEntries(rows.map((r) => [r.was, r.object]));
}

/** The names the object had, in whichever app: one folder can serve several. */
export async function formerNames(db: Db, object: string): Promise<string[]> {
  const rows = await db.query<{ was: string }>(sql`
    SELECT DISTINCT was FROM sd_core.renames WHERE object = ${object} AND field = '' ORDER BY was`);
  return rows.map((r) => r.was);
}

const wrapped = new WeakSet<FileStore>();

/**
 * The store, which also finds the files from before their object was renamed: they stay where they
 * are, in the folder with the old name. The id of a file is its own, so it cannot be another one.
 */
export function storeWithNames(db: Db, store: FileStore): FileStore {
  if (wrapped.has(store)) return store;
  const former = async (key: string) => {
    const [tenant = '', object = '', id = ''] = key.split('/');
    return (await formerNames(db, object)).map((was) => `${tenant}/${was}/${id}`);
  };
  const out: FileStore = {
    async get(key) {
      const data = await store.get(key);
      if (data) return data;
      for (const old of await former(key)) {
        const there = await store.get(old);
        if (there) return there;
      }
      return undefined;
    },
    async delete(key) {
      // First the names: when they cannot be read, the file stays whole and is tried again.
      const old = await former(key);
      for (const k of [key, ...old]) await store.delete(k);
    },
    put: (key, data) => store.put(key, data),
    list: () => store.list(),
    putStream: (key, data) => store.putStream(key, data),
    getStream: (key) => store.getStream(key),
    ...(store.journal ? { journal: store.journal } : {}),
    ...(store.fault ? { fault: (bytes: number) => store.fault!(bytes) } : {}),
  };
  wrapped.add(out);
  return out;
}
