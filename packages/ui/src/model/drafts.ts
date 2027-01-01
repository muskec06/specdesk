// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * New records written without a network (faz-24/04, D-256): kept on the device for the person who
 * wrote them and sent when the server answers. Each carries a key the server creates the record
 * under, so that a draft whose answer got lost is not created twice.
 */
import type { SpecModel } from '@specdesk/spec/browser';
import { label, t, type Lang } from '../i18n.js';
import { formatValue } from './format.js';
import { SourceError, type ApiIssue, type AppSource, type DocLike, type Me } from './source.js';
import { inZone } from './form-view.js';
import { sayIssueAt } from './say-error.js';

export interface Draft {
  /** The key it is sent under; becomes the id of the record. */
  id: string;
  user: string;
  tenant: string;
  object: string;
  /** What it is called on screen, when a field says so. */
  title?: string | undefined;
  /** When it was last written (ms). */
  at: number;
  /** The form as it was left, with the names of the records it links to. */
  values: Record<string, unknown>;
  titles: [string, string][];
  /** What is sent. */
  input: Record<string, unknown>;
  /** The server may have it: a try ended without an answer. */
  tried?: boolean | undefined;
  /** Written again after such a try: what the server has is brought up to it. */
  late?: boolean | undefined;
  /** What the server refused; waits for the person. */
  issues?: ApiIssue[] | undefined;
}

export type NewDraft = Omit<Draft, 'user' | 'tenant' | 'at' | 'late' | 'issues'>;

/** Drafts of everybody who uses the device. */
export interface DraftStore {
  all(): Promise<Draft[]>;
  put(d: Draft): Promise<void>;
  remove(ids: string[]): Promise<void>;
}

export interface Drafts {
  /** Those of the person signed in, oldest first; the same array until something changes. */
  get(): Draft[];
  subscribe(changed: () => void): () => void;
  /** Whose drafts are shown and sent from here on. */
  open(me: Me): Promise<void>;
  save(d: NewDraft): Promise<void>;
  drop(id: string): Promise<void>;
  /** Deletes those of the person signed in: they sign out. */
  clear(): Promise<void>;
  /** The record, or undefined when the draft is gone (sent elsewhere). Fails as the server did. */
  send(id: string): Promise<DocLike | undefined>;
  /** Sends what no one has to look at first; the number that became records. */
  sendAll(): Promise<number>;
  /** An open draft is not sent under the hands of the person; returns its end. */
  hold(id: string): () => void;
}

/** A UUID of version 7, so that keys sort like the server's own ids. */
export function newKey(now = Date.now()): string {
  const b = globalThis.crypto.getRandomValues(new Uint8Array(16));
  for (let i = 0; i < 6; i++) b[i] = Math.floor(now / 2 ** (8 * (5 - i))) % 256;
  b[6] = 0x70 | (b[6]! & 0x0f);
  b[8] = 0x80 | (b[8]! & 0x3f);
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Not an answer about the draft itself: it is tried again later. */
const passing = (e: unknown): boolean =>
  !(e instanceof SourceError) ||
  e.unreachable ||
  e.status === 401 ||
  e.status === 429 ||
  e.status >= 500;

type PartInput = Record<string, Record<string, unknown>[]>;

/** Rows the server may have from an earlier try and that were taken away since (faz-47/02b). */
function withGone(
  input: Record<string, unknown>,
  before: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const parts = { ...(input['_parts'] as PartInput | undefined) };
  for (const [name, rows] of Object.entries((before?.['_parts'] as PartInput | undefined) ?? {})) {
    const now = parts[name] ?? [];
    const gone = rows.filter((r) => !now.some((x) => x['id'] === r['id']));
    if (gone.length) parts[name] = [...now, ...gone.map((r) => ({ id: r['id'], _delete: true }))];
  }
  return Object.keys(parts).length ? { ...input, _parts: parts } : input;
}

export function createDrafts(
  store: DraftStore,
  server: Pick<AppSource, 'insert' | 'update'>,
  now: () => number = Date.now,
): Drafts {
  let owner: { user: string; tenant: string } | undefined;
  let mine: Draft[] = [];
  const held = new Set<string>();
  const listeners = new Set<() => void>();
  let running: Promise<number> | undefined;

  const read = async () => {
    const o = owner;
    const all = o ? await store.all() : [];
    if (o !== owner) return;
    mine = all
      .filter((d) => d.user === o?.user && d.tenant === o.tenant)
      .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    for (const l of listeners) l();
  };
  const find = async (id: string) => {
    await read();
    return mine.find((d) => d.id === id);
  };

  const send = async (id: string): Promise<DocLike | undefined> => {
    const d = await find(id);
    if (!d) return undefined;
    try {
      let doc = await server.insert(d.object, d.input, d.id);
      if (d.late) doc = await server.update(d.object, doc.id, { ...d.input, version: doc.version });
      await store.remove([d.id]);
      return doc;
    } catch (e) {
      // Only what is still there: it may have been thrown away meanwhile.
      if ((await find(id)) !== undefined) {
        if (!passing(e)) await store.put({ ...d, issues: (e as SourceError).issues });
        else if (e instanceof SourceError && e.status !== 401 && e.status !== 429)
          await store.put({ ...d, tried: true });
      }
      throw e;
    } finally {
      await read();
    }
  };

  return {
    get: () => mine,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    async open(me) {
      owner = { user: me.user.id, tenant: me.tenant_id };
      await read();
    },
    async save(d) {
      if (!owner) throw new Error('nobody is signed in');
      const old = await find(d.id);
      const tried = d.tried ?? old?.tried;
      await store.put({
        ...d,
        input: tried ? withGone(d.input, old?.input) : d.input,
        ...owner,
        at: now(),
        tried,
        late: old?.late ?? old?.tried,
        issues: undefined,
      });
      await read();
    },
    async drop(id) {
      await store.remove([id]);
      await read();
    },
    async clear() {
      await read();
      await store.remove(mine.map((d) => d.id));
      await read();
    },
    send,
    sendAll() {
      running ??= (async () => {
        let sent = 0;
        await read();
        for (const d of mine) {
          if (d.issues || held.has(d.id)) continue;
          try {
            if (await send(d.id)) sent += 1;
          } catch (e) {
            if (passing(e)) break;
          }
        }
        return sent;
      })().finally(() => (running = undefined));
      return running;
    },
    hold(id) {
      held.add(id);
      return () => held.delete(id);
    },
  };
}

export function memoryDraftStore(): DraftStore {
  const kept = new Map<string, Draft>();
  return {
    all: () => Promise.resolve([...kept.values()]),
    put(d) {
      kept.set(d.id, structuredClone(d));
      return Promise.resolve();
    },
    remove(ids) {
      for (const id of ids) kept.delete(id);
      return Promise.resolve();
    },
  };
}

/**
 * Apart from the kept answers: those go with any change of roles or spec and when a session ends,
 * drafts only when they were sent, thrown away or their owner signs out.
 */
export function indexedDbDraftStore(idb: IDBFactory): DraftStore {
  const opened = new Promise<IDBDatabase>((done, fail) => {
    const req = idb.open('specdesk-drafts', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('drafts', { keyPath: 'id' });
    req.onsuccess = () => done(req.result);
    req.onerror = () => fail(req.error ?? new Error('IndexedDB is not available'));
  });
  opened.catch(() => undefined);
  const run = async <T>(
    mode: IDBTransactionMode,
    work: (s: IDBObjectStore) => IDBRequest<T> | undefined,
  ): Promise<T | undefined> => {
    const db = await opened;
    return new Promise((done, fail) => {
      const tx = db.transaction('drafts', mode);
      const req = work(tx.objectStore('drafts'));
      tx.oncomplete = () => done(req?.result);
      tx.onabort = tx.onerror = () => fail(tx.error ?? new Error('IndexedDB failed'));
    });
  };
  return {
    // A browser without storage has no drafts; saving one says so.
    all: () =>
      run<Draft[]>('readonly', (s) => s.getAll() as IDBRequest<Draft[]>).then(
        (x) => x ?? [],
        () => [],
      ),
    async put(d) {
      await run('readwrite', (s) => s.put(d));
    },
    async remove(ids) {
      if (!ids.length) return;
      await run('readwrite', (s) => {
        for (const id of ids) s.delete(id);
        return undefined;
      });
    },
  };
}

export interface DraftRow {
  id: string;
  title: string;
  at: string;
  href: string;
  /** What the server refused, one line each. */
  problems: string[];
}

export interface DraftsViewModel {
  title: string;
  note: string;
  empty: string;
  rows: DraftRow[];
}

/** The screen of one's drafts. */
export function draftsView(
  model: SpecModel,
  drafts: Draft[],
  o: { lang: Lang; offline?: boolean; now?: Date },
): DraftsViewModel {
  const at = { name: 'at', type: 'datetime', label: {}, required: false } as Parameters<
    typeof formatValue
  >[0];
  const fmt = inZone(model, { lang: o.lang });
  return {
    title: t('drafts.title', o.lang),
    note: t(o.offline ? 'drafts.offline' : 'drafts.note', o.lang),
    empty: t('drafts.empty', o.lang),
    rows: drafts.map((d) => {
      const def = model.objects.find((x) => x.name === d.object);
      const kind = def ? label(def.label, o.lang) : d.object;
      return {
        id: d.id,
        title: d.title ? `${kind} · ${d.title}` : kind,
        at: formatValue(at, new Date(d.at).toISOString(), fmt),
        href: `/${d.object}/new?_draft=${d.id}`,
        problems: (d.issues ?? []).map((i) => sayIssueAt(i, o.lang, model)),
      };
    }),
  };
}
