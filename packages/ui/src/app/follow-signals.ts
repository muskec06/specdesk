// SPDX-License-Identifier: AGPL-3.0-or-later
/** Values of signals that a part of a screen follows (D-322): its blocks, and components of an app. */
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { SignalNow } from '../model/components.js';
import { keep, signalsNow } from '../model/signal-values.js';
import type { KeptValue, Watched } from '../model/signals.js';
import { useApp } from './context.js';

const EVERY = 1000;
/** Without a stream it is asked for. */
const ASK_EVERY = 10_000;

/** What is known of the signals at a moment. */
export interface Known {
  get(signal: string, key: string): KeptValue | undefined;
  all(signal: string): KeptValue[];
}

/**
 * What `say` makes of the values followed; the same object until it says something else. It is
 * asked at most once a second. `first` is what the page was loaded with; undefined: nothing was
 * asked for yet.
 */
export function useKept<T>(
  watch: readonly Watched[],
  first: readonly KeptValue[] | undefined,
  say: (known: Known, now: number) => T,
): T {
  const { signals: feed, source, lang } = useApp();
  // The page is loaded again with other changes: what is watched stays the same then.
  const what = JSON.stringify(watch);
  const now = useRef({ watch, first, say });
  now.current = { watch, first, say };
  const asked = useRef<KeptValue[]>(undefined);

  const read = (): T => {
    const mine = asked.current ?? now.current.first ?? [];
    return now.current.say(
      {
        get(signal, key) {
          const told = feed?.get(signal, key);
          // The stream knows: without a value there is none, or it is not for this reader any more.
          if (feed?.follows(signal, key)) return told;
          const had = mine.find((v) => v.signal === signal && v.key === key);
          return !told || (had && had.at > told.at) ? had : told;
        },
        all: (signal) =>
          feed?.follows(signal) ? feed.all(signal) : mine.filter((v) => v.signal === signal),
      },
      Date.now(),
    );
  };
  const [said, setSaid] = useState(read);

  useEffect(() => {
    asked.current = undefined;
    let last = 0;
    let here = true;
    const draw = () => {
      last = Date.now();
      setSaid((before) => {
        const next = read();
        return JSON.stringify(next) === JSON.stringify(before) ? before : next;
      });
    };
    const { watch, first } = now.current;
    const offWatch = watch.length ? feed?.watch(watch) : undefined;
    const offNews = feed?.on(() => {
      if (Date.now() - last >= EVERY) draw();
    });
    // Values grow old by themselves; and what came within the second is drawn now.
    const tick = setInterval(() => {
      if (Date.now() - last >= EVERY - 50) draw();
    }, EVERY);
    const question = () => {
      if (!watch.length || !source.signals) return;
      if (watch.every((w) => feed?.follows(w.signal, w.key))) return;
      source
        .signals([...watch])
        .then((got) => {
          if (here) asked.current = got.map((v) => keep(v, Date.now()));
        })
        // They grow old, which says enough.
        .catch(() => undefined);
    };
    // The stream tells what nobody asked for yet, if there is one.
    const soon = first ? undefined : setTimeout(question, EVERY);
    const ask = setInterval(question, ASK_EVERY);
    draw();
    return () => {
      here = false;
      offWatch?.();
      offNews?.();
      clearTimeout(soon);
      clearInterval(tick);
      clearInterval(ask);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` looks at what is wanted now
  }, [what, feed, source, lang]);
  return said;
}

/** What the page was loaded with, for the components on it. */
export const FirstSignals = createContext<readonly KeptValue[]>([]);

/**
 * For the views of app components (D-332): what a signal says now, of one key or of every key this
 * user may read. It is drawn anew at most once a second.
 */
export function useSignal(name: string): SignalNow[];
export function useSignal(name: string, key: string): SignalNow | undefined;
export function useSignal(name: string, key?: string): SignalNow[] | SignalNow | undefined {
  const { model, lang } = useApp();
  const loaded = useContext(FirstSignals).filter(
    (v) => v.signal === name && (key === undefined || v.key === key),
  );
  const has = model.app.signals?.some((s) => s.name === name) ?? false;
  const rows = useKept(
    has ? [{ signal: name, ...(key === undefined ? {} : { key }) }] : [],
    loaded.length ? loaded : undefined,
    (known, now) => {
      const one = key === undefined ? undefined : known.get(name, key);
      return signalsNow(model, key === undefined ? known.all(name) : one ? [one] : [], now, lang);
    },
  );
  return key === undefined ? rows : rows.find((r) => r.key === key);
}
