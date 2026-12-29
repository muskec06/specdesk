// SPDX-License-Identifier: AGPL-3.0-or-later
/** The live values of a record on its page: those of its object that the reader may read (faz-36/03b). */
import type { SignalDef, SpecModel } from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';
import { keep, readings, watchOf, type Reading } from './signal-values.js';
import type { KeptValue, Watched } from './signals.js';
import type { DataSource } from './source.js';
import type { ViewOptions } from './views.js';

/** `model` is the app as the reader sees it: signals they may not read are not in it. */
export const signalsOf = (model: SpecModel, object: string): SignalDef[] =>
  model.app.signals?.filter((s) => s.of === object) ?? [];

export const recordWatch = (defs: readonly SignalDef[], id: string): Watched[] =>
  defs.flatMap((def) => watchOf({ def, keys: [{ key: id, label: '' }] }));

/** Each signal as `label: value`, in the order of the app. */
export const recordReadings = (
  defs: readonly SignalDef[],
  id: string,
  get: (signal: string, key: string) => KeptValue | undefined,
  now: number,
  lang: Lang,
): Reading[] =>
  defs.flatMap((def) =>
    readings(
      { def, keys: [{ key: id, label: label(def.label, lang) }], limit: 1 },
      (key) => get(def.name, key),
      () => [],
      now,
      lang,
    ),
  );

/** For the text of a page; undefined where nothing is known of live values, as beside a database. */
export async function loadRecordSignals(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string,
  o: ViewOptions,
): Promise<Reading[] | undefined> {
  const defs = signalsOf(model, object);
  if (!defs.length || !source.signals) return undefined;
  const now = (o.now ?? new Date()).getTime();
  const got = (await source.signals(recordWatch(defs, id))).map((v) => keep(v, now));
  return recordReadings(
    defs,
    id,
    (signal, key) => got.find((v) => v.signal === signal && v.key === key),
    now,
    o.lang,
  );
}
