// SPDX-License-Identifier: AGPL-3.0-or-later
/** Who silenced something and until when, in words; the alerts of a record's live values (D-345). */
import type { SpecModel } from '@specdesk/spec/browser';
import { t } from '../i18n-more.js';
import { formatValue } from './format.js';
import { AT } from './proposals.js';
import type { DataSource, SilenceItem } from './source.js';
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
