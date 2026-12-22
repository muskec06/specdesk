// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Reading offline (faz-18/05, D-206): a source that remembers the answers of its reads when the
 * app's spec allows it (`offline:` in app.yaml) and gives them back when the server cannot be
 * reached. Nothing is written offline. The store belongs to one user, tenant, set of roles and
 * spec; a change of any, a sign-out, a refused session or the server turning it off clears it.
 */
import type { SpecModel } from '@specdesk/spec/browser';
import { SourceError, type AppSource, type Me } from './source.js';
import type { KeepStore, Owner } from './keep-store.js';

/** Limits besides the app's days: enough for daily work, small enough for a phone. */
export const KEEP_ANSWERS = 1000;
export const KEEP_CHARS = 20_000_000;
const PRUNE_EVERY = 50;
const DAY = 86_400_000;
const SIGN_OUT_LATER = 'specdesk.signout';

/** What the screen says while the server cannot be reached. */
export interface OfflineState {
  off: boolean;
  /** Oldest kept answer on the open screen (ms). */
  asOf?: number;
  /** Something on the open screen was never opened before. */
  missed?: true;
}

export interface Offline {
  get(): OfflineState;
  subscribe(changed: () => void): () => void;
  /** Another screen opened: its answers count from here. */
  screen(): void;
  /** Whether the server answers again. */
  probe(): Promise<boolean>;
}

/** Reads kept for a screen, and those that only help it (names, saved filters). */
const SCREEN = [
  'list',
  'get',
  'aggregate',
  'report',
  'comments',
  'assignments',
  'timeline',
  'activity',
  'history',
] as const;
const HELPERS = ['lookup', 'members', 'filters'] as const;

export interface KeepingOptions {
  /** Unset (no IndexedDB): the source works, nothing is kept. */
  store?: KeepStore | undefined;
  now?: () => number;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined;
  /** Called with every clear, for traces elsewhere (recent records). */
  onClear?: () => void;
}

export function keepingSource(
  inner: AppSource,
  { store, now = Date.now, storage, onClear }: KeepingOptions,
): AppSource & { offline: Offline } {
  let state: OfflineState = { off: false };
  const listeners = new Set<() => void>();
  const set = (next: OfflineState) => {
    if (next.off === state.off && next.asOf === state.asOf && next.missed === state.missed) return;
    state = next;
    for (const l of listeners) l();
  };

  /** The store's owner as this tab knows it; unset = nothing is kept or shown. */
  let owner: Owner | undefined;
  /** The user the server confirmed in this tab; kept answers of anyone else are not shown. */
  let me: Me | undefined;
  let puts = 0;
  /** Changes with every clear: answers asked for before it are not kept after it. */
  let round = 0;

  /** The store is a help, never a reason to fail. */
  const quietly = async <T>(work: (s: KeepStore) => Promise<T>): Promise<T | undefined> => {
    if (!store) return undefined;
    try {
      return await work(store);
    } catch (e) {
      console.warn(`offline store: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    }
  };
  const clear = async () => {
    round += 1;
    const had = owner;
    owner = undefined;
    me = undefined;
    set({ off: false });
    if (had ?? (await quietly((s) => s.owner()))) onClear?.();
    await quietly((s) => s.reset());
  };
  const prune = (days: number) =>
    quietly((s) =>
      s.prune({ since: now() - days * DAY, answers: KEEP_ANSWERS, chars: KEEP_CHARS }),
    );
  const put = async (key: string, value: unknown) => {
    const o = owner;
    const json = JSON.stringify(value);
    if (!o || json === undefined || json.length > KEEP_CHARS / 10) return;
    await quietly((s) => s.put(o.epoch, key, { json, at: now() }));
    if (++puts % PRUNE_EVERY === 0) await prune(o.days);
  };

  /** Me and spec are both from the server: the store is theirs, or it is cleared. */
  const settle = async (who: Me, model: SpecModel) => {
    const allowed = model.app.offline;
    const old = await quietly((s) => s.owner());
    if (!allowed) {
      owner = undefined;
      if (old) await clear();
      me = who;
      return;
    }
    const next = {
      user: who.user.id,
      tenant: who.tenant_id,
      rights: JSON.stringify([who.roles, model]),
      days: allowed.days,
    };
    const same =
      old &&
      old.user === next.user &&
      old.tenant === next.tenant &&
      old.rights === next.rights &&
      old.days === next.days;
    if (same) owner = old;
    else {
      const fresh: Owner = { epoch: `${now()}-${Math.random().toString(36).slice(2)}`, ...next };
      if (old && (old.user !== next.user || old.tenant !== next.tenant)) onClear?.();
      await quietly((s) => s.reset(fresh));
      owner = fresh;
    }
    me = who;
    await prune(next.days);
    await put('me', who);
    await put('spec', model);
    set({ off: false });
  };

  const kept = async <T>(key: string): Promise<{ value: T; at: number } | undefined> => {
    // A start without a server: the store says who was here last.
    const o = owner ?? (await quietly((s) => s.owner()));
    if (!o || (me && (me.user.id !== o.user || me.tenant_id !== o.tenant))) return undefined;
    owner = o;
    const k = await quietly((s) => s.get(o.epoch, key));
    if (!k || k.at < now() - o.days * DAY) return undefined;
    return { value: JSON.parse(k.json) as T, at: k.at };
  };

  /** Asks the server; keeps its answer, or finds the kept one when there is no server. */
  const read = async <T>(
    key: string,
    ask: () => Promise<T>,
    o: { screen: boolean; object?: string; id?: string },
  ): Promise<T> => {
    const asked = round;
    try {
      const value = await ask();
      if (asked === round) {
        // A record that is gone or no longer readable (`get` gives undefined) is not kept either.
        if (value === undefined && o.object !== undefined && o.id !== undefined)
          await forget(o.object, o.id);
        else await put(key, value);
      }
      return value;
    } catch (e) {
      if (!(e instanceof SourceError)) throw e;
      if (e.status === 401 && asked === round) await clear();
      if (e.status === 403 && o.object !== undefined) await forget(o.object, o.id);
      if (!e.unreachable || asked !== round) throw e;
      const k = await kept<T>(key);
      if (!owner) throw e;
      if (!k) {
        set({ ...state, off: true, ...(o.screen ? { missed: true as const } : {}) });
        throw new SourceError(0, [
          { target: o.object ?? key, code: 'HTTP', message: 'not kept on this device' },
        ]);
      }
      set({
        ...state,
        off: true,
        ...(o.screen ? { asOf: Math.min(state.asOf ?? k.at, k.at) } : {}),
      });
      return k.value;
    }
  };
  /** Drops the answers about an object, or about one record and the lists it may be in. */
  const forget = async (object: string, id?: string) => {
    const o = owner;
    if (!o) return;
    await quietly((s) =>
      s.remove(o.epoch, (key) => {
        if (!key.startsWith('[')) return false;
        const [method, of, arg] = JSON.parse(key) as [string, string?, unknown?];
        if (of !== object) return false;
        return id === undefined || arg === id || method === 'list' || method === 'lookup';
      }),
    );
  };

  /** A sign-out without a server is told to it as soon as it answers, before anything else. */
  const signOutLate = async () => {
    if (!storage?.getItem(SIGN_OUT_LATER)) return;
    try {
      await inner.logout();
    } catch (e) {
      if (!(e instanceof SourceError) || e.unreachable) throw e;
      // Refused: that session is over anyway.
    }
    storage.removeItem(SIGN_OUT_LATER);
  };

  const wrapped: Record<string, unknown> = {};
  for (const name of [...SCREEN, ...HELPERS]) {
    const f = inner[name] as ((...a: unknown[]) => Promise<unknown>) | undefined;
    if (!f) continue;
    const screen = (SCREEN as readonly string[]).includes(name);
    const record = screen && !['list', 'aggregate', 'report', 'activity'].includes(name);
    wrapped[name] = (...args: unknown[]) =>
      read(JSON.stringify([name, ...args]), () => f.apply(inner, args), {
        screen,
        ...(typeof args[0] === 'string' ? { object: args[0] } : {}),
        ...(record ? { id: args[1] as string } : {}),
      });
  }

  // A changed record comes back whole: keep it, or the older one would show offline.
  for (const name of ['update', 'transition', 'uploadFile', 'removeFile'] as const) {
    const f = inner[name] as ((...a: unknown[]) => Promise<unknown>) | undefined;
    if (!f) continue;
    wrapped[name] = async (...args: unknown[]) => {
      const asked = round;
      const doc = await f.apply(inner, args);
      if (asked === round) await put(JSON.stringify(['get', args[0], args[1]]), doc);
      return doc;
    };
  }

  /** The server's answers of one start, to settle once both are there. */
  let start: { me?: Me; spec?: SpecModel } = {};
  const began = async () => {
    const { me: who, spec } = start;
    if (!who || !spec) return;
    start = {};
    await settle(who, spec);
  };

  return {
    ...inner,
    ...wrapped,
    async me() {
      await signOutLate();
      start = {};
      const asked = round;
      try {
        const who = await inner.me();
        if (asked === round) {
          start.me = who;
          await began();
        }
        return who;
      } catch (e) {
        start = {};
        if (e instanceof SourceError && e.status === 401) await clear();
        if (!(e instanceof SourceError) || !e.unreachable) throw e;
        const k = await kept<Me>('me');
        if (!k) throw e;
        set({ ...state, off: true });
        return k.value;
      }
    },
    async spec() {
      const asked = round;
      try {
        const model = await inner.spec();
        if (asked === round) {
          start.spec = model;
          await began();
        }
        return model;
      } catch (e) {
        start = {};
        if (!(e instanceof SourceError) || !e.unreachable) throw e;
        const k = await kept<SpecModel>('spec');
        if (!k) throw e;
        set({ ...state, off: true });
        return k.value;
      }
    },
    async login(...args) {
      await signOutLate();
      return inner.login(...args);
    },
    ...(inner.demoLogin
      ? {
          demoLogin: async (role: string) => {
            await signOutLate();
            return inner.demoLogin!(role);
          },
        }
      : {}),
    async remove(object, id, version) {
      await inner.remove(object, id, version);
      await forget(object, id);
    },
    async logout() {
      await clear();
      try {
        await inner.logout();
      } catch (e) {
        if (!(e instanceof SourceError) || !e.unreachable) throw e;
        storage?.setItem(SIGN_OUT_LATER, '1');
      }
    },
    offline: {
      get: () => state,
      subscribe(l) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      screen: () => set({ off: state.off }),
      async probe() {
        try {
          await signOutLate();
          await inner.me();
          return true;
        } catch (e) {
          return e instanceof SourceError && !e.unreachable;
        }
      },
    },
  };
}

/** The app while it is offline: everyone reads, nobody writes, so no screen offers to. */
export function readOnlyModel(model: SpecModel): SpecModel {
  return {
    ...model,
    objects: model.objects.map((o) => ({
      ...o,
      permissions: Object.fromEntries(
        Object.entries(o.permissions).map(([role, p]) => [
          role,
          { ...p, ops: p.ops.filter((op) => op === 'read') },
        ]),
      ),
      ...(o.workflow
        ? {
            workflow: {
              ...o.workflow,
              transitions: o.workflow.transitions.map((tr) => ({ ...tr, roles: [] })),
            },
          }
        : {}),
    })),
  };
}
