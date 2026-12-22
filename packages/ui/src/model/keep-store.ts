// SPDX-License-Identifier: AGPL-3.0-or-later
/** Where answers are kept for reading offline (faz-18/05): IndexedDB, or memory in tests. */

/** Whose answers these are. One owner at a time: another one clears the store. */
export interface Owner {
  /** New with every clear: a tab that still holds an older one can neither read nor write. */
  epoch: string;
  user: string;
  tenant: string;
  /** Roles and app spec: when they change, kept fields may no longer be readable. */
  rights: string;
  /** Answers older than this many days are not shown and are deleted. */
  days: number;
}

export interface Kept {
  json: string;
  /** When the server gave the answer (ms). */
  at: number;
}

export interface Limits {
  /** Oldest time kept (ms). */
  since: number;
  answers: number;
  chars: number;
}

export interface KeepStore {
  owner(): Promise<Owner | undefined>;
  /** Clears everything, then sets the owner if one is given. */
  reset(owner?: Owner): Promise<void>;
  /** The next three do nothing unless the store still belongs to `epoch`. */
  get(epoch: string, key: string): Promise<Kept | undefined>;
  put(epoch: string, key: string, kept: Kept): Promise<void>;
  remove(epoch: string, matches: (key: string) => boolean): Promise<void>;
  /** Deletes what is too old, then the oldest beyond the limits. */
  prune(limits: Limits): Promise<void>;
}

/** Keys to delete: `info` in any order. */
export function surplus(
  info: { key: string; at: number; size: number }[],
  { since, answers, chars }: Limits,
): string[] {
  let n = 0;
  let sum = 0;
  return [...info]
    .sort((a, b) => b.at - a.at)
    .filter((x) => {
      n += 1;
      sum += x.size;
      return x.at < since || n > answers || sum > chars;
    })
    .map((x) => x.key);
}

export function memoryKeepStore(): KeepStore & { readonly size: number } {
  let owner: Owner | undefined;
  const answers = new Map<string, Kept>();
  const mine = (epoch: string) => owner?.epoch === epoch;
  return {
    get size() {
      return answers.size;
    },
    owner: () => Promise.resolve(owner),
    reset(next) {
      answers.clear();
      owner = next;
      return Promise.resolve();
    },
    get: (epoch, key) => Promise.resolve(mine(epoch) ? answers.get(key) : undefined),
    put(epoch, key, kept) {
      if (mine(epoch)) answers.set(key, kept);
      return Promise.resolve();
    },
    remove(epoch, matches) {
      if (mine(epoch)) for (const k of [...answers.keys()]) if (matches(k)) answers.delete(k);
      return Promise.resolve();
    },
    prune(limits) {
      const info = [...answers].map(([key, k]) => ({ key, at: k.at, size: k.json.length }));
      for (const k of surplus(info, limits)) answers.delete(k);
      return Promise.resolve();
    },
  };
}

const DB = 'specdesk-offline';

/**
 * IndexedDB: `meta` holds the owner, `answers` the texts and `info` their age and size, so that
 * pruning does not read the texts. Every step checks the owner in its own transaction, which
 * keeps other tabs from writing after a sign-out.
 */
export function indexedDbKeepStore(idb: IDBFactory): KeepStore {
  const opened = new Promise<IDBDatabase>((done, fail) => {
    const req = idb.open(DB, 1);
    req.onupgradeneeded = () => {
      for (const s of ['meta', 'answers', 'info']) req.result.createObjectStore(s);
    };
    req.onsuccess = () => done(req.result);
    req.onerror = () => fail(req.error ?? new Error('IndexedDB is not available'));
  });
  // Without a listener a failed open is an unhandled rejection; callers see it again.
  opened.catch(() => undefined);

  /** Runs `work` in one transaction; `epoch` given: only while the store belongs to it. */
  async function run<T>(
    mode: IDBTransactionMode,
    epoch: string | undefined,
    work: (tx: IDBTransaction, out: (v: T) => void) => void,
  ): Promise<T | undefined> {
    const db = await opened;
    return new Promise((done, fail) => {
      const tx = db.transaction(['meta', 'answers', 'info'], mode);
      let value: T | undefined;
      const out = (v: T) => {
        value = v;
      };
      tx.oncomplete = () => done(value);
      tx.onabort = tx.onerror = () => fail(tx.error ?? new Error('IndexedDB failed'));
      if (epoch === undefined) return work(tx, out);
      const req = tx.objectStore('meta').get('owner') as IDBRequest<Owner | undefined>;
      req.onsuccess = () => {
        if (req.result?.epoch === epoch) work(tx, out);
      };
    });
  }
  const drop = (tx: IDBTransaction, key: string) => {
    tx.objectStore('answers').delete(key);
    tx.objectStore('info').delete(key);
  };
  return {
    owner: () =>
      run<Owner | undefined>('readonly', undefined, (tx, out) => {
        const req = tx.objectStore('meta').get('owner') as IDBRequest<Owner | undefined>;
        req.onsuccess = () => out(req.result);
      }),
    async reset(owner) {
      await run('readwrite', undefined, (tx) => {
        for (const s of ['meta', 'answers', 'info']) tx.objectStore(s).clear();
        if (owner) tx.objectStore('meta').put(owner, 'owner');
      });
    },
    get: (epoch, key) =>
      run<Kept | undefined>('readonly', epoch, (tx, out) => {
        const req = tx.objectStore('answers').get(key) as IDBRequest<Kept | undefined>;
        req.onsuccess = () => out(req.result);
      }),
    async put(epoch, key, kept) {
      await run('readwrite', epoch, (tx) => {
        tx.objectStore('answers').put(kept, key);
        tx.objectStore('info').put({ at: kept.at, size: kept.json.length }, key);
      });
    },
    async remove(epoch, matches) {
      await run('readwrite', epoch, (tx) => {
        const req = tx.objectStore('info').getAllKeys();
        req.onsuccess = () => {
          for (const k of req.result as string[]) if (matches(k)) drop(tx, k);
        };
      });
    },
    async prune(limits) {
      await run('readwrite', undefined, (tx) => {
        const info: { key: string; at: number; size: number }[] = [];
        const req = tx.objectStore('info').openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (c) {
            info.push({ key: c.key as string, ...(c.value as { at: number; size: number }) });
            c.continue();
          } else for (const k of surplus(info, limits)) drop(tx, k);
        };
      });
    },
  };
}
