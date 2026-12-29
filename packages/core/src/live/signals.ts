// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Values of signals (D-322): the newest of each key, in the memory of every process that serves the
 * app. A value sent to one process reaches the others over a NOTIFY channel, in batches; no table
 * is written. A process that starts, or whose listening connection was cut, asks the others for
 * what they have. When all of them stop, the values are gone.
 */
import { randomUUID } from 'node:crypto';
import {
  signalMisfit,
  SIGNAL_TEXT_MAX,
  type SignalDef,
  type SignalValue,
  type SpecModel,
} from '@specdesk/spec';
import { withinLimits } from '../data/permissions.js';
import type { Ctx, RecordService } from '../data/records.js';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';

/** The NOTIFY channel of values; changes of records have another. */
export const SIGNALS_CHANNEL = 'specdesk_signals';
/** Values in one request. */
export const SIGNALS_AT_ONCE = 1000;
/** Keys an organisation has in memory, of all signals together. */
export const SIGNAL_KEYS = 5000;
/** PostgreSQL refuses a payload of 8000 bytes. */
const PAYLOAD_MAX = 7500;
/** A source's clock may be this much ahead of ours, in ms. */
const AHEAD = 60_000;
/** After this long without our own question we do not hear the channel. */
const ECHO_MS = 3000;
/** Old ones that make room together. */
const MAKE_ROOM = 100;

export interface SignalReading {
  signal: string;
  key: string;
  value: SignalValue;
  /** When it was so, by the source or else by the server that took it. */
  at: string;
  /** Milliseconds since `at`, by the clock of this server. */
  age: number;
  /** Older than the signal's `stale_after`. */
  stale: boolean;
}

export interface SignalIssue {
  target: string;
  code: 'DA023';
  message: string;
}

export interface Published {
  /** Values that are the newest of their key now. */
  taken: number;
  /** Left out: a newer one was there already. */
  older: number;
  errors: SignalIssue[];
}

/** All keys of a signal, or one. */
export interface SignalWatch {
  signal: string;
  key?: string;
}

/** What one stream shows. It holds no values, only which of them it has not told yet. */
export interface SignalFollower {
  /**
   * What is new since the last call, of each key the newest; the first time everything. At most
   * `most` keys at once: `more` says that some are left.
   */
  take(
    most?: number,
  ): Promise<{ values: SignalReading[]; gone: Required<SignalWatch>[]; more: boolean }>;
  /** Asks again who may read what, for the caller as they are now. */
  refresh(ctx: Ctx): Promise<void>;
  stop(): void;
}

export interface SignalHub {
  /** Listens and asks the other processes; goes on trying until `close`. */
  start(): void;
  /** Checks each value by itself: those that are wrong do not keep the others out. */
  publish(ctx: Ctx, values: readonly unknown[]): Promise<Published>;
  /** The newest values the caller may read; `signals` and `keys` narrow them. */
  read(
    ctx: Ctx,
    only?: { signals?: readonly string[]; keys?: readonly string[] },
  ): Promise<SignalReading[]>;
  /** `wake` is called when there is something to `take`, also when there was already. */
  follow(ctx: Ctx, watch: readonly SignalWatch[], wake: () => void): SignalFollower;
  /**
   * Asks the others for all they have and waits for it; false when this process does not hear
   * the channel now, so that what it has may be old.
   */
  sure(): Promise<boolean>;
  close(): Promise<void>;
}

export interface SignalHubOptions {
  /** Each value that is the newest of its key now, whoever took it. */
  onValue?: (tenant: string, def: SignalDef, key: string, value: SignalValue, at: number) => void;
  /** Default 200. */
  batchMs?: number;
  now?: () => number;
}

interface Entry {
  /** Signal and key; one text for all who keep note of it. */
  id: string;
  def: SignalDef;
  key: string;
  value: SignalValue;
  at: number;
  /** When the others were last told, for `every`. */
  told: number;
}
type Wire = [signal: string, key: string, value: SignalValue, at: number];
type Message = { a: string; ask: string } | { a: string; t: string; v: Wire[] };

const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,9})?)?(Z|[+-]\d\d:\d\d)$/;
export const goodKey = (key: unknown): key is string =>
  typeof key === 'string' &&
  key.trim() === key &&
  key !== '' &&
  [...key].length <= SIGNAL_TEXT_MAX &&
  !/\p{Cc}/u.test(key);

/** Of two values with one time every process keeps the same. */
const wins = (value: SignalValue, at: number, old: Entry): boolean =>
  at > old.at || (at === old.at && JSON.stringify(value) > JSON.stringify(old.value));

export function createSignalHub(
  db: Db,
  model: SpecModel,
  records: Pick<RecordService, 'readable'>,
  opts: SignalHubOptions = {},
): SignalHub {
  const now = opts.now ?? Date.now;
  const batchMs = opts.batchMs ?? 200;
  const app = model.app.name;
  const defs = new Map((model.app.signals ?? []).map((s) => [s.name, s]));
  const me = randomUUID();
  /** Organisation → signal and key → value. */
  const store = new Map<string, Map<string, Entry>>();
  const news = new Map<Entry, string>();
  const full = new Map<string, number>();
  let ask = false;
  let all = false;
  let timer: NodeJS.Timeout | undefined;
  let stop: (() => Promise<void>) | undefined;
  let closed = false;

  /** Organisation → who follows there: what one sends costs the others nothing. */
  const followers = new Map<string, Set<(e: Entry) => void>>();

  const idOf = (signal: string, key: string) => `${signal}\n${key}`;

  /** Makes room among values that are stale; false when there is none. */
  function room(tenant: string, of: Map<string, Entry>): boolean {
    if (of.size < SIGNAL_KEYS) return true;
    const t = now();
    if ((full.get(tenant) ?? 0) > t) return false;
    const old = [...of.entries()]
      .filter(([, e]) => t - e.at > e.def.stale_after)
      .sort(([, a], [, b]) => a.at - b.at)
      .slice(0, MAKE_ROOM);
    for (const [id, e] of old) {
      of.delete(id);
      news.delete(e);
    }
    // Not looked for again with each value that comes.
    if (!old.length) full.set(tenant, t + 1000);
    return old.length > 0;
  }

  function put(
    tenant: string,
    def: SignalDef,
    key: string,
    value: SignalValue,
    at: number | undefined,
    ours: boolean,
  ): 'taken' | 'older' | 'full' {
    let of = store.get(tenant);
    if (!of) store.set(tenant, (of = new Map()));
    const id = idOf(def.name, key);
    let e = of.get(id);
    // Without a time of its own it is newer than what is here, whatever the clocks say; but many
    // of them must not carry the key into the future, where a value never grows old (D-334).
    const when = at ?? Math.min(Math.max(now(), e ? e.at + 1 : 0), now() + AHEAD);
    if (e) {
      if (e.at === when && e.value === value) return 'taken';
      if (!wins(value, when, e) && !(at === undefined && when === e.at)) return 'older';
      e.value = value;
      e.at = when;
    } else {
      if (!room(tenant, of)) return 'full';
      e = { id, def, key, value, at: when, told: 0 };
      of.set(id, e);
    }
    if (ours) news.set(e, tenant);
    // What another process has told is not told again.
    else news.delete(e);
    for (const tell of followers.get(tenant) ?? []) tell(e);
    opts.onValue?.(tenant, def, key, e.value, e.at);
    return 'taken';
  }

  /** Who waits to hear our own question on the channel. */
  const echoes = new Set<(hears: boolean) => void>();

  const schedule = (ms = batchMs) => {
    if (timer || closed) return;
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, ms);
    timer.unref();
  };

  /** Entries in as few messages as fit; those of one organisation stand together. */
  function pack(entries: readonly (readonly [Entry, string])[]): string[] {
    const out: string[] = [];
    const byTenant = new Map<string, Entry[]>();
    for (const [e, tenant] of entries) {
      const list = byTenant.get(tenant);
      if (list) list.push(e);
      else byTenant.set(tenant, [e]);
    }
    for (const [t, list] of byTenant) {
      const head = `{"a":${JSON.stringify(app)},"t":${JSON.stringify(t)},"v":[`;
      const start = Buffer.byteLength(head) + 2;
      let parts: string[] = [];
      let size = start;
      const end = () => {
        if (parts.length) out.push(`${head}${parts.join()}]}`);
        parts = [];
        size = start;
      };
      for (const e of list) {
        const text = JSON.stringify([e.def.name, e.key, e.value, e.at] satisfies Wire);
        const bytes = Buffer.byteLength(text) + 1;
        if (size + bytes > PAYLOAD_MAX) end();
        parts.push(text);
        size += bytes;
      }
      end();
    }
    return out;
  }

  let sending: Promise<void> = Promise.resolve();
  const flush = (): Promise<void> => (sending = sending.then(send));
  async function send(): Promise<void> {
    const t = now();
    const asks = ask;
    const everything = all;
    const due = everything
      ? [...store].flatMap(([tenant, of]) => [...of.values()].map((e) => [e, tenant] as const))
      : [...news].filter(([e]) => closed || t - e.told >= e.def.every);
    const texts = pack(due);
    if (asks) texts.push(JSON.stringify({ a: app, ask: me } satisfies Message));
    let failed = false;
    if (texts.length) {
      ask = all = false;
      const sent = due.map(([e]) => [e, e.at, e.value] as const);
      try {
        await db.query(
          sql`SELECT pg_notify(${SIGNALS_CHANNEL}, x) FROM unnest(${texts}::text[]) x`,
        );
        for (const [e, at, value] of sent) {
          e.told = t;
          // A newer one may have come meanwhile.
          if (e.at === at && e.value === value) news.delete(e);
        }
      } catch {
        // They stay news: told when the database is back, the newest of each.
        failed = true;
        ask ||= asks;
        all ||= everything;
      }
    }
    if (news.size || ask || all) schedule(failed ? 1000 : batchMs);
  }

  function heard(payload: string): void {
    let m: Message;
    try {
      m = JSON.parse(payload) as Message;
    } catch {
      return;
    }
    if (m?.a !== app) return;
    if ('ask' in m) {
      if (m.ask === me) for (const got of echoes) got(true);
      if (m.ask === me || !store.size) return;
      // Several who ask together are answered once.
      all = true;
      return schedule();
    }
    if (typeof m.t !== 'string' || !Array.isArray(m.v)) return;
    for (const wire of m.v) {
      if (!Array.isArray(wire)) continue;
      const [name, key, value, at] = wire;
      // A process with another version of the app may tell what this one does not know.
      const def = defs.get(name);
      if (def && goodKey(key) && Number.isFinite(at) && !signalMisfit(def, value))
        put(m.t, def, key, value, Math.min(at, now() + AHEAD), false);
    }
  }

  const mayWrite = (ctx: Ctx, s: SignalDef) =>
    (!ctx.roles || s.write.some((r) => ctx.roles!.includes(r))) &&
    withinLimits(ctx, s.of ?? s.name, 'update');
  const mayRead = (ctx: Ctx, s: SignalDef) =>
    (!ctx.roles || s.read.some((r) => ctx.roles!.includes(r))) &&
    withinLimits(ctx, s.of ?? s.name, 'read');

  /** Of keys that are records, those the caller may read, for each object. */
  async function readable(
    ctx: Ctx,
    asked: Iterable<readonly [SignalDef, string]>,
  ): Promise<(s: SignalDef, key: string) => boolean> {
    const ids = new Map<string, Set<string>>();
    for (const [{ of }, key] of asked)
      if (of !== undefined) ids.set(of, (ids.get(of) ?? new Set()).add(key));
    const seen = new Map(
      await Promise.all(
        [...ids].map(async ([o, keys]) => [o, await records.readable(ctx, o, [...keys])] as const),
      ),
    );
    return (s, key) => s.of === undefined || seen.get(s.of)!.has(key);
  }

  const reading = (e: Entry, t: number): SignalReading => {
    const age = Math.max(0, t - e.at);
    return {
      signal: e.def.name,
      key: e.key,
      value: e.value,
      at: new Date(e.at).toISOString(),
      age,
      stale: age > e.def.stale_after,
    };
  };

  function follow(caller: Ctx, watch: readonly SignalWatch[], wake: () => void): SignalFollower {
    /** Signal → its keys, or all of them. */
    const wanted = new Map<string, Set<string> | 'all'>();
    for (const { signal, key } of watch) {
      const has = wanted.get(signal);
      if (key === undefined || has === 'all') wanted.set(signal, 'all');
      else wanted.set(signal, (has ?? new Set<string>()).add(key));
    }
    const wants = (e: Entry) => {
      const keys = wanted.get(e.def.name);
      return keys !== undefined && (keys === 'all' || keys.has(e.key));
    };
    let ctx = caller;
    /** Not told yet. */
    const fresh = new Set<Entry>();
    /** Whether they may read the record of a key; asked when it is met, and with `refresh`. */
    let seen = new Map<string, boolean>();
    const told = new Map<string, Required<SignalWatch>>();
    let gone: Required<SignalWatch>[] = [];
    const mine = () => [...(store.get(ctx.tenantId)?.values() ?? [])].filter(wants);
    const look = async (entries: readonly Entry[], into: Map<string, boolean>) => {
      if (!entries.length) return;
      const may = await readable(
        ctx,
        entries.map((e) => [e.def, e.key] as const),
      );
      for (const e of entries) into.set(e.id, may(e.def, e.key));
    };
    const tell = (e: Entry) => {
      if (!wants(e) || !mayRead(ctx, e.def)) return;
      if (seen.get(e.id) === false) return;
      fresh.add(e);
      wake();
    };
    // One after the other: both ask the database and change what is known.
    let turn: Promise<unknown> = Promise.resolve();
    const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
      const mineNow = turn.then(work);
      turn = mineNow.catch(() => undefined);
      return mineNow;
    };
    for (const e of mine()) fresh.add(e);
    const { tenantId } = caller;
    const here = followers.get(tenantId) ?? new Set();
    followers.set(tenantId, here.add(tell));
    return {
      take: (most = Infinity) =>
        inTurn(async () => {
          const batch: Entry[] = [];
          for (const e of fresh) {
            if (batch.length >= most) break;
            fresh.delete(e);
            if (mayRead(ctx, e.def)) batch.push(e);
          }
          try {
            await look(
              batch.filter((e) => !seen.has(e.id)),
              seen,
            );
          } catch (e) {
            // Still to be told, when the database can be asked again.
            for (const x of batch) fresh.add(x);
            throw e;
          }
          const t = now();
          const values = batch.filter((e) => seen.get(e.id));
          for (const e of values) told.set(e.id, { signal: e.def.name, key: e.key });
          const out = { values: values.map((e) => reading(e, t)), gone, more: fresh.size > 0 };
          gone = [];
          return out;
        }),
      refresh: (as) =>
        inTurn(async () => {
          ctx = as;
          const next = new Map<string, boolean>();
          const entries = mine();
          await look(
            entries.filter((e) => mayRead(ctx, e.def)),
            next,
          );
          seen = next;
          for (const e of entries) if (next.get(e.id) && !told.has(e.id)) fresh.add(e);
          for (const [key, what] of told)
            if (!next.get(key)) {
              told.delete(key);
              gone.push(what);
            }
          if (fresh.size || gone.length) wake();
        }),
      stop: () => {
        here.delete(tell);
        if (!here.size && followers.get(tenantId) === here) followers.delete(tenantId);
      },
    };
  }

  return {
    follow,

    start() {
      if (!db.listen || !defs.size) return;
      const listen = db.listen.bind(db);
      let delay = 1000;
      const begin = async (): Promise<void> => {
        if (closed) return;
        try {
          const end = await listen(SIGNALS_CHANNEL, heard, () => {
            // Both missed something: we did not hear, and who asked meanwhile was not answered.
            ask = all = true;
            schedule();
          });
          if (closed) return await end();
          stop = end;
          ask = true;
          schedule(0);
        } catch {
          setTimeout(() => void begin(), delay).unref();
          delay = Math.min(2 * delay, 30_000);
        }
      };
      void begin();
    },

    async publish(ctx, values) {
      const errors: SignalIssue[] = [];
      const bad = (i: number, key: string, message: string) =>
        void errors.push({ target: `values[${i}]${key && `.${key}`}`, code: 'DA023', message });
      const t = now();
      const good: { i: number; def: SignalDef; key: string; value: SignalValue; at?: number }[] =
        [];
      const open = [...defs.values()].filter((s) => mayWrite(ctx, s)).map((s) => s.name);
      for (const [i, raw] of values.entries()) {
        const v = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        const def = open.includes(v['signal'] as string)
          ? defs.get(v['signal'] as string)
          : undefined;
        if (!def) {
          // One that is there but not for them reads the same.
          const which = typeof v['signal'] === 'string' ? ` '${v['signal'].slice(0, 63)}'` : '';
          bad(
            i,
            'signal',
            `no signal${which} you may write${open.length ? `; ${open.join(', ')}` : ''}`,
          );
          continue;
        }
        const extra = Object.keys(v).find((k) => !['signal', 'key', 'value', 'at'].includes(k));
        if (extra !== undefined) {
          bad(i, '', `unknown key '${extra.slice(0, 63)}'; signal, key, value, at`);
          continue;
        }
        const key = v['key'];
        if (!goodKey(key)) {
          bad(i, 'key', `the key must be a text of 1 to ${SIGNAL_TEXT_MAX} characters`);
          continue;
        }
        const why = signalMisfit(def, v['value']);
        if (why) {
          bad(i, 'value', `${def.name} ${why}`);
          continue;
        }
        let at: number | undefined;
        if (v['at'] !== undefined && v['at'] !== null) {
          at = typeof v['at'] === 'string' && TIME.test(v['at']) ? Date.parse(v['at']) : NaN;
          if (Number.isNaN(at)) {
            bad(i, 'at', "'at' must be a time with its zone, like 2026-12-28T10:00:00Z");
            continue;
          }
          if (at > t + AHEAD) {
            bad(i, 'at', "'at' lies in the future: look at the clock of the source");
            continue;
          }
          at = Math.min(at, t);
        }
        good.push({
          i,
          def,
          key,
          value: v['value'] as SignalValue,
          ...(at === undefined ? {} : { at }),
        });
      }
      const seen = await readable(
        ctx,
        good.map((g) => [g.def, g.key] as const),
      );
      let taken = 0;
      let older = 0;
      for (const g of good) {
        if (!seen(g.def, g.key)) {
          bad(g.i, 'key', `no ${g.def.of} with this id that you may read`);
          continue;
        }
        const got = put(ctx.tenantId, g.def, g.key, g.value, g.at, true);
        if (got === 'taken') taken++;
        else if (got === 'older') older++;
        else bad(g.i, 'key', `the organisation has ${SIGNAL_KEYS} keys already, all of them fresh`);
      }
      if (news.size) schedule();
      errors.sort((a, b) => parseInt(a.target.slice(7)) - parseInt(b.target.slice(7)));
      return { taken, older, errors };
    },

    async read(ctx, only = {}) {
      const mine = [...defs.values()].filter(
        (s) => mayRead(ctx, s) && (!only.signals || only.signals.includes(s.name)),
      );
      const rank = new Map(mine.map((s, i) => [s, i]));
      const keys = only.keys && new Set(only.keys);
      const found = [...(store.get(ctx.tenantId)?.values() ?? [])].filter(
        (e) => rank.has(e.def) && (!keys || keys.has(e.key)),
      );
      const seen = await readable(
        ctx,
        found.map((e) => [e.def, e.key] as const),
      );
      const t = now();
      return found
        .filter((e) => seen(e.def, e.key))
        .sort((a, b) => rank.get(a.def)! - rank.get(b.def)! || (a.key < b.key ? -1 : 1))
        .map((e) => reading(e, t));
    },

    async sure() {
      if (!db.listen || !defs.size) return true;
      let echo!: (hears: boolean) => void;
      const heardUs = new Promise<boolean>((resolve) => {
        echo = resolve;
        echoes.add(echo);
        setTimeout(() => resolve(false), ECHO_MS).unref();
      });
      ask = true;
      schedule();
      const hears = await heardUs;
      echoes.delete(echo);
      // The answers of the others come in their next batch.
      if (hears && !closed) await new Promise((r) => setTimeout(r, 4 * batchMs).unref());
      return hears && !closed;
    },

    async close() {
      if (closed) return;
      closed = true;
      for (const got of echoes) got(false);
      followers.clear();
      if (timer) clearTimeout(timer);
      timer = undefined;
      ask = all = false;
      // What came in the last moment goes to the others, whatever `every` says.
      if (news.size && db.listen) await flush();
      await stop?.();
    },
  };
}
