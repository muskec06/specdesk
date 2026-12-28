// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The values of signals a tab follows (D-322); loaded only by apps that have signals.
 * There is one stream for a tab. When a screen wants other values a new stream is opened, and
 * the old one is closed once the new one is there: the server remembers nothing, no change is
 * missed, so nothing has to be fetched again.
 */
import type { LiveHandlers, SignalNews, SignalValue } from './source.js';

type Live = (h: LiveHandlers, watch?: string) => () => void;
export interface Watched {
  signal: string;
  /** All of the signal without one. */
  key?: string;
}
/** A value as it is kept here: `since` is when it was so, by the clock of this device. */
export type KeptValue = Omit<SignalValue, 'age' | 'stale'> & { since: number };

/** The server takes 200 entries, proxies often no more than 8 KB in a line. */
const WATCH_MAX = 200;
const WATCH_TEXT_MAX = 6000;
/** Screens mount piece by piece. */
const SETTLE_MS = 50;

/** Signal → its keys, or null for all of them. */
type Keys = Map<string, Set<string> | null>;
const keysOf = (list: Iterable<Watched>): Keys => {
  const of: Keys = new Map();
  for (const { signal, key } of list) {
    if (key === undefined) of.set(signal, null);
    else if (of.get(signal) !== null) of.set(signal, (of.get(signal) ?? new Set()).add(key));
  }
  return of;
};

/** `temperature:<key>:<key>,queue`; signals with too many keys are followed as a whole. */
export function watchText(list: Iterable<Watched>, of = keysOf(list)): string {
  const text = () =>
    [...of]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([signal, keys]) =>
        // Twice: once for the list, once for the address.
        [
          signal,
          ...[...(keys ?? [])].sort().map((k) => encodeURIComponent(encodeURIComponent(k))),
        ].join(':'),
      )
      .join(',');
  const count = () => [...of.values()].reduce((n, keys) => n + (keys?.size ?? 1), 0);
  while (count() > WATCH_MAX || text().length > WATCH_TEXT_MAX) {
    const [most] = [...of].sort((a, b) => (b[1]?.size ?? 0) - (a[1]?.size ?? 0));
    if (!most?.[1]) break;
    of.set(most[0], null);
  }
  return text();
}

export function createSignalFeed(live: Live, now: () => number = Date.now) {
  const id = (signal: string, key: string) => `${signal} ${key}`;
  let values = new Map<string, KeptValue>();
  const listeners = new Set<() => void>();
  const wanted = new Map<symbol, readonly Watched[]>();
  let handlers: LiveHandlers | undefined;
  let watching = '';
  let stopOld: (() => void) | undefined;
  /** A stream that is not there yet. */
  let stopNext: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Changes may have been missed: no stream was there for a while. */
  let gap = false;
  /** What the open stream tells, once it has told all there is. */
  let covered: Keys = new Map();
  /** What it is telling the beginning of. */
  let telling: Keys | undefined;

  const news = (e: SignalNews, of: Keys) => {
    if (e.all) {
      values = new Map();
      covered = new Map();
      telling = of;
    }
    // Until all of them are here, one that is missing is not one that is not there.
    if (!e.more && telling) {
      covered = telling;
      telling = undefined;
    }
    for (const { signal, key, value, at, age } of e.values)
      values.set(id(signal, key), { signal, key, value, at, since: now() - age });
    for (const g of e.gone ?? []) values.delete(id(g.signal, g.key));
    for (const tell of listeners) tell();
  };

  const connect = () => {
    const h = handlers;
    if (!h) return;
    stopNext?.();
    let here = false;
    const asked = watching;
    const of = keysOf([...wanted.values()].flat());
    watchText([], of);
    const taken = () => {
      stopOld?.();
      stopOld = stop;
      stopNext = undefined;
    };
    let ready = false;
    const stop = live(
      {
        change: (e) => h.change(e),
        open: () => {
          if (!here) {
            here = true;
            if (ready) taken();
            // Nobody asks: nothing will say what is new.
            if (!asked) values = new Map();
          }
          h.open?.(gap);
          gap = false;
        },
        down: () => {
          // One that never was there leaves the old one as it is.
          if (!here) return;
          gap = true;
          if (stopOld === stop) covered = new Map();
        },
        signal: (e) => news(e, of),
      },
      asked,
    );
    ready = true;
    // Some sources are there at once.
    if (here) taken();
    else stopNext = stop;
  };

  const settle = () => {
    timer = undefined;
    const next = watchText([...wanted.values()].flat());
    if (next === watching) return;
    watching = next;
    connect();
  };

  return {
    /** Opens the stream; the answer closes it. */
    start(h: LiveHandlers): () => void {
      handlers = h;
      watching = watchText([...wanted.values()].flat());
      connect();
      return () => {
        clearTimeout(timer);
        timer = handlers = undefined;
        stopNext?.();
        stopOld?.();
        stopNext = stopOld = undefined;
        gap = false;
        values = new Map();
        covered = new Map();
      };
    },
    /** Follows these until the answer is called. */
    watch(list: readonly Watched[]): () => void {
      const me = Symbol();
      const later = () => {
        if (handlers) timer ??= setTimeout(settle, SETTLE_MS);
      };
      wanted.set(me, list);
      later();
      return () => {
        wanted.delete(me);
        later();
      };
    },
    /** Whether the stream tells this one: without a value there is none then. */
    follows(signal: string, key?: string): boolean {
      const keys = covered.get(signal);
      return keys === null || (keys !== undefined && key !== undefined && keys.has(key));
    },
    /** The same object until there is a newer one. */
    get: (signal: string, key: string): KeptValue | undefined => values.get(id(signal, key)),
    /** All that is known of a signal. */
    all: (signal: string): KeptValue[] => [...values.values()].filter((v) => v.signal === signal),
    /** Called after news. */
    on(tell: () => void): () => void {
      listeners.add(tell);
      return () => void listeners.delete(tell);
    },
  };
}
export type SignalFeed = ReturnType<typeof createSignalFeed>;
