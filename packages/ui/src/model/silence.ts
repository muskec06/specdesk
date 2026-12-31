// SPDX-License-Identifier: AGPL-3.0-or-later
/** Who silenced something and until when, in words; the alerts of live values (D-345, D-357). */
import type { SpecModel } from '@specdesk/spec/browser';
import { t } from '../i18n-more.js';
import { formatValue } from './format.js';
import type { SignalModel } from './signal-values.js';
import { AT } from './proposals.js';
import type { DataSource, KeySilenceItem, SilenceItem } from './source.js';
import { inZone } from './form-view.js';
import type { ViewOptions } from './views.js';

/** "Silenced by Ann until May 20, 2027, 1:00 PM"; undefined: people are told. */
export function silencedText(
  w: Pick<SilenceItem, 'muted_until' | 'muted_by'>,
  model: SpecModel,
  opts: ViewOptions,
): string | undefined {
  const o = inZone(model, opts);
  if (!w.muted_until) return undefined;
  const at = formatValue(AT, w.muted_until, o);
  return w.muted_by
    ? t('watch.silencedBy', o.lang, { who: w.muted_by.name ?? w.muted_by.email, at })
    : t('watch.silenced', o.lang, { at });
}

export interface SilenceModel {
  /** The user may silence them. */
  told: boolean;
  silenced?: string;
}

/** Nothing for a record without alerts the user could know of. */
export async function loadSilence(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string,
  o: ViewOptions,
): Promise<SilenceModel | null> {
  // Which signals have alerts is not told to everybody; that some are of this object is.
  if (!source.silence || !model.app.signals?.some((s) => s.of === object)) return null;
  const s = await source.silence(object, id);
  if (!s) return null;
  const silenced = silencedText(s, model, o);
  return { told: s.told, ...(silenced ? { silenced } : {}) };
}

export interface KeySilenceModel {
  /** The user may silence what the block shows. */
  told: boolean;
  /** Who silenced which keys and until when; empty: people are told of all of them. */
  lines: string[];
  /** Those keys, of the ones the block is about. */
  keys: string[];
}

/** Of a block about a signal; undefined: no alerts the user could know of. */
export function keySilence(
  list: readonly KeySilenceItem[],
  b: Pick<SignalModel, 'def' | 'keys' | 'show'>,
  model: SpecModel,
  o: ViewOptions,
): KeySilenceModel | undefined {
  const s = list.find((x) => x.signal === b.def.name);
  if (!s) return undefined;
  // Records stand in the order of the block, not in that of their ids.
  const mine = b.keys
    ? b.keys.flatMap((k) => s.silenced.filter((x) => x.key === k.key))
    : s.silenced;
  const name = (key: string) => b.keys?.find((k) => k.key === key)?.label ?? key;
  const one = b.show === 'number' || b.show === 'line';
  /** What was silenced together is said together. */
  const said = new Map<string, string[]>();
  for (const x of mine) {
    const text = silencedText(x, model, o)!;
    said.set(text, [...(said.get(text) ?? []), x.key]);
  }
  return {
    told: s.told,
    keys: mine.map((x) => x.key),
    lines: [...said].map(([text, keys]) => {
      // A block about one key has its name already.
      if (one) return text;
      const some = keys.slice(0, 5).map(name);
      if (keys.length > 5) some.push(t('signal.more', o.lang, { n: keys.length - 5 }));
      return `${some.join(', ')}: ${text}`;
    }),
  };
}

/** For the text form, which asks nothing later: who silenced what of the blocks, and which keys there are. */
export async function fillSilence(
  source: DataSource,
  model: SpecModel,
  blocks: readonly SignalModel[],
  o: ViewOptions,
): Promise<void> {
  const quiet = blocks.length && source.keySilences ? await source.keySilences() : [];
  for (const b of blocks) {
    const s = keySilence(quiet, b, model, o);
    if (s) b.silence = s;
    // One key without a value may be a slip: which there are.
    if (!b.def.of && b.keys?.length && !b.first.length)
      b.there = await keysThere(source, b.def.name);
  }
}

/** The keys there are of a signal, for a block about one that has no value; none: nothing came. */
export async function keysThere(source: DataSource, signal: string): Promise<string[]> {
  const got = (await source.signals?.([{ signal }])) ?? [];
  return [...new Set(got.flatMap((v) => (v.signal === signal ? [v.key] : [])))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
}
