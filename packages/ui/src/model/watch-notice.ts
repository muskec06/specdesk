// SPDX-License-Identifier: AGPL-3.0-or-later
/** The title of a notice about numbers past their limit (D-310), in one language. Server only. */
import type { SpecModel } from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';
import { limitWords } from './peers.js';
import type { DataSource } from './source.js';
import { watchTexts, type WatchFound } from './watch-texts.js';

/** Named one by one; more are a number. */
const NAMED = 3;
const WORDS = {
  en: { danger: 'Critical', warning: 'Warning', more: '{n} more' },
  tr: { danger: 'Kritik', warning: 'Uyarı', more: '{n} tane daha' },
};

/** "Critical: Stock by item · Bolt M6: 4 (limit <10)". */
export async function watchNotice(
  source: DataSource,
  model: SpecModel,
  found: WatchFound,
  lang: Lang,
): Promise<string> {
  const { view, measure, hits } = found;
  const words = WORDS[lang];
  const tone = hits.some((h) => h.tone === 'danger') ? 'danger' : 'warning';
  const named = await watchTexts(source, model, { ...found, hits: hits.slice(0, NAMED) }, { lang });
  const what = named.map((x) => `${x.name}: ${x.value}`);
  if (hits.length > NAMED) what.push(words.more.replace('{n}', String(hits.length - NAMED)));
  return `${words[tone]}: ${label(view.label, lang)} · ${what.join('; ')} (${limitWords(measure.marks, tone, hits[0]!.value, lang)})`;
}
