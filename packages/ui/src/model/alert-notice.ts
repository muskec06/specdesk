// SPDX-License-Identifier: AGPL-3.0-or-later
/** The title of a notice about live values (D-340), in one language. Server only. */
import {
  limitField,
  type SignalAlert,
  type SignalDef,
  type SpecModel,
} from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';
import { ageText, limitText, valueText } from './signal-values.js';
import type { DataSource } from './source.js';
import { loadTitles } from './views.js';

export interface AlertFound {
  signal: SignalDef;
  alert: SignalAlert;
  hits: { key: string; value?: string | number | boolean; limit?: number }[];
  over: boolean;
}

/** Named one by one; more are a number. */
const NAMED = 3;
const WORDS = {
  en: {
    past: 'Limit passed',
    silent: 'No values',
    over: 'All well again',
    limit: 'limit',
    since: 'for {time}',
    more: '{n} more',
  },
  tr: {
    past: 'Sınır aşıldı',
    silent: 'Değer gelmiyor',
    over: 'Yeniden normal',
    limit: 'sınır',
    since: '{time} boyunca',
    more: '{n} tane daha',
  },
};

/** "Limit passed: Temperature · Press 1: 83.2 °C (limit >80, for 1 min)". */
export async function alertNotice(
  source: DataSource,
  model: SpecModel,
  { signal, alert, hits, over }: AlertFound,
  lang: Lang,
): Promise<string> {
  const words = WORDS[lang];
  const some = hits.slice(0, NAMED);
  // Of a choice the value is said first: "Mode: Stopped · Press 1 (for 1 min)".
  const choice = alert.when !== undefined && (signal.type === 'select' || signal.type === 'bool');
  const titles =
    signal.of === undefined
      ? undefined
      : await loadTitles(source, model, new Map([[signal.of, new Set(some.map((h) => h.key))]]));
  const silent = alert.when === undefined;
  // A limit of the record stands beside its value, one for all at the end.
  const by = limitField(alert.when);
  const what = some.map(({ key, value, limit }) => {
    const name = titles?.get(`${signal.of}:${key}`) ?? key;
    return value === undefined || ((silent || choice) && !over)
      ? name
      : `${name}: ${valueText(signal, value, lang)}${by && limit !== undefined && !over ? `, ${words.limit} ${by.op}${limitText(signal, limit, lang)}` : ''}`;
  });
  if (hits.length > NAMED) what.push(words.more.replace('{n}', String(hits.length - NAMED)));
  const time = words.since.replace('{time}', ageText(alert.for, lang));
  const why = silent || by || choice ? time : `${words.limit} ${alert.when}, ${time}`;
  const head = over ? words.over : silent ? words.silent : words.past;
  const name = label(signal.label, lang);
  const about =
    choice && !over
      ? `${name}: ${valueText(signal, signal.type === 'bool' ? alert.when === 'true' : alert.when, lang)}`
      : `${head}: ${name}`;
  return `${about} · ${what.join('; ')}${over ? '' : ` (${why})`}`;
}
