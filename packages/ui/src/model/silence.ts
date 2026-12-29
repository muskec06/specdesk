// SPDX-License-Identifier: AGPL-3.0-or-later
/** Who silenced something and until when, in words; the alerts of live values (D-345, D-357). */
import type { SpecModel } from '@specdesk/spec/browser';
import { t } from '../i18n-more.js';
import { formatValue } from './format.js';
import type { SignalModel } from './signal-values.js';
import { AT } from './proposals.js';
import type { DataSource, KeySilenceItem, SilenceItem } from './source.js';
import { inZone, type ViewOptions } from './views.js';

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

/** Of a block about a signal without `of`; undefined: no alerts the user could know of. */
export function keySilence(
  list: readonly KeySilenceItem[],
  b: Pick<SignalModel, 'def' | 'keys'>,
  model: SpecModel,
  o: ViewOptions,
): KeySilenceModel | undefined {
  const s = list.find((x) => x.signal === b.def.name);
  if (!s) return undefined;
  const mine = s.silenced.filter((x) => !b.keys || b.keys.some((k) => k.key === x.key));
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
      if (b.keys) return text;
      const some = keys.slice(0, 5);
      if (keys.length > 5) some.push(t('signal.more', o.lang, { n: keys.length - 5 }));
      return `${some.join(', ')}: ${text}`;
    }),
  };
}

/** Whether a block is about keys that have no record. */
export const hasKeySilence = (source: DataSource, b: Pick<SignalModel, 'def'>): boolean =>
  !!source.keySilences && !b.def.of;
