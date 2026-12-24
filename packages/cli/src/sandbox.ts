// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The app of an unsaved spec, for the studio's preview (faz-22/03a, D-242): the real API on an
 * in-memory database with sample records. It answers reads only and runs no code of the app.
 * A change of views or pages keeps the database; one of an object makes a new one.
 */
import { createHash } from 'node:crypto';
import { createPlatform, type Db } from '@specdesk/core';
import { createServer, type SandboxAnswer } from '@specdesk/server';
import type { SpecModel } from '@specdesk/spec';
import { seedDemo } from './demo.js';

/** Databases kept: the one in use and the one before, so undoing an edit is instant. */
const DATABASES = 2;
/** Apps kept for each database, the last used ones. */
const APPS = 6;
/** Nobody looks any more: the memory is given back. */
const IDLE_MS = 10 * 60_000;

type Server = Awaited<ReturnType<typeof createServer>>;

interface Data {
  db: Db;
  /** Sessions by role; '' has every role. */
  token(role: string): Promise<string>;
}

interface Entry {
  data: Promise<Data>;
  /** By id, the last used last. */
  apps: Map<string, Promise<{ server: Server; token: string }>>;
  /** Answers being made; the database closes after them. */
  busy: Set<Promise<unknown>>;
}

export interface Sandboxes {
  /** Id of the app of this model, seen with one role or all. */
  open(model: SpecModel, as?: string): Promise<string>;
  /** What the app says to `GET /api/v1<url>`; undefined when it is gone. */
  get(id: string, url: string): Promise<SandboxAnswer | undefined>;
  close(): Promise<void>;
}

const hash = (x: unknown): string =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);

async function makeData(model: SpecModel): Promise<Data> {
  const { db, tenantId } = await seedDemo(model);
  const pf = createPlatform(db);
  const viewer = await pf.createUser({ email: 'sample@example.com', full_name: 'Sample User' });
  await pf.addMember(tenantId, viewer.id, model.app.roles);
  const tokens = new Map<string, Promise<string>>();
  return {
    db,
    token(role) {
      const make = async () =>
        (
          await pf.issueToken(tenantId, viewer.id, {
            kind: 'session',
            ...(role ? { roles: [role] } : {}),
          })
        ).token;
      const known = tokens.get(role) ?? make();
      tokens.set(role, known);
      return known;
    },
  };
}

export function createSandboxes(idleMs = IDLE_MS): Sandboxes {
  /** By what the data depends on, the last used last. */
  const entries = new Map<string, Entry>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let working = 0;

  const drop = async (key: string) => {
    const e = entries.get(key);
    if (!e) return;
    entries.delete(key);
    await Promise.allSettled([...e.busy]);
    const apps = await Promise.allSettled([...e.apps.values()]);
    for (const a of apps) if (a.status === 'fulfilled') await a.value.server.close();
    await e.data.then((d) => d.db.close()).catch(() => undefined);
  };
  const close = async () => {
    clearTimeout(timer);
    await Promise.all([...entries.keys()].map(drop));
  };
  const touch = () => {
    clearTimeout(timer);
    // Idle time counts from the end of the last work, not from its start.
    if (working === 0) timer = setTimeout(() => void close(), idleMs);
    timer?.unref();
  };
  /** Moves a key to the end, where the ones used last are. */
  const use = <T>(map: Map<string, T>, key: string, value: T) => {
    map.delete(key);
    map.set(key, value);
  };
  const during = async <T>(e: Entry, work: Promise<T>): Promise<T> => {
    e.busy.add(work);
    working++;
    touch();
    try {
      return await work;
    } finally {
      e.busy.delete(work);
      working--;
      touch();
    }
  };

  return {
    async open(model, as = '') {
      // Records follow the objects and the app's settings; how they are shown does not matter.
      const key = hash([model.objects, model.app]);
      const id = `${key}-${hash([model, as])}`;
      let e = entries.get(key);
      if (!e) {
        e = { data: makeData(model), apps: new Map(), busy: new Set() };
        const old = [...entries.keys()].slice(0, Math.max(0, entries.size - DATABASES + 1));
        for (const k of old) void drop(k);
      }
      use(entries, key, e);
      const entry = e;
      const app =
        entry.apps.get(id) ??
        entry.data.then(async (d) => {
          const server = await createServer({ db: d.db, model });
          await server.ready();
          return { server, token: await d.token(as) };
        });
      use(entry.apps, id, app);
      try {
        await during(entry, app);
      } catch (err) {
        // The next try starts anew.
        entry.apps.delete(id);
        if (!entry.apps.size) await drop(key);
        throw err;
      }
      for (const k of [...entry.apps.keys()].slice(0, Math.max(0, entry.apps.size - APPS))) {
        const gone = entry.apps.get(k)!;
        entry.apps.delete(k);
        const waiting = [...entry.busy];
        void Promise.allSettled(waiting)
          .then(() => gone)
          .then((a) => a.server.close())
          .catch(() => undefined);
      }
      return id;
    },
    async get(id, url) {
      const key = id.split('-')[0]!;
      const entry = entries.get(key);
      const app = entry?.apps.get(id);
      if (!entry || !app) return undefined;
      use(entries, key, entry);
      use(entry.apps, id, app);
      const answer = async (): Promise<SandboxAnswer> => {
        const { server, token } = await app;
        const r = await server.inject({
          method: 'GET',
          url: `/api/v1${url}`,
          headers: { authorization: `Bearer ${token}` },
        });
        const headers: Record<string, string> = {};
        for (const h of ['content-type', 'content-disposition', 'etag']) {
          const v = r.headers[h];
          if (typeof v === 'string') headers[h] = v;
        }
        return { status: r.statusCode, headers, body: r.rawPayload };
      };
      return during(entry, answer());
    },
    close,
  };
}
