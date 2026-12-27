// SPDX-License-Identifier: AGPL-3.0-or-later
/** The title of a notice about numbers past their limit (D-310), in one language. Server only. */
import type { ObjectDef, ReportMeasure, ReportViewDef, SpecModel } from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';
import { formatValue, percentText } from './format.js';
import { SHARE_FIELD, measureName, reportField } from './report.js';
import type { DataSource } from './source.js';
import { fmtOf, groupText, loadTitles } from './views.js';

/** Named one by one; more are a number. */
const NAMED = 3;
const WORDS = {
  en: { danger: 'Critical', warning: 'Warning', limit: 'limit', more: '{n} more' },
  tr: { danger: 'Kritik', warning: 'Uyarı', limit: 'sınır', more: '{n} tane daha' },
};

export interface WatchFound {
  def: ObjectDef;
  view: ReportViewDef;
  measure: ReportMeasure;
  hits: { keys: (string | null)[]; value: string; tone: 'warning' | 'danger' }[];
}

/** "Critical: Stock by item · Bolt M6: 4 (limit <10)". */
export async function watchNotice(
  source: DataSource,
  model: SpecModel,
  { def, view, measure, hits }: WatchFound,
  lang: Lang,
): Promise<string> {
  const o = { lang };
  const words = WORDS[lang];
  const groups = view.group_by.map((g) => ({
    by: g.by,
    f: reportField(model, def, g.field, lang),
  }));
  const named = hits.slice(0, NAMED);
  const targets = new Map<string, Set<string>>();
  groups.forEach(({ f }, i) => {
    if (f.type !== 'link' || !f.to || f.to === 'user') return;
    const ids = targets.get(f.to) ?? new Set<string>();
    for (const h of named) if (h.keys[i]) ids.add(h.keys[i]);
    targets.set(f.to, ids);
  });
  const fmt = fmtOf(model, o, await loadTitles(source, model, targets));
  const { field, name } = measureName(model, def, measure, lang);
  const value = (v: string) =>
    field === SHARE_FIELD ? percentText(v, lang) : formatValue(field, v, fmt) || '0';
  const tone = hits.some((h) => h.tone === 'danger') ? 'danger' : 'warning';
  const what = named.map((h) => {
    const keys = groups.map((g, i) => groupText(g.f, h.keys[i]!, g.by, fmt, lang)).join(', ');
    return `${keys || name}: ${value(h.value)}`;
  });
  if (hits.length > NAMED) what.push(words.more.replace('{n}', String(hits.length - NAMED)));
  const limit = measure.marks?.[tone];
  return `${words[tone]}: ${label(view.label, lang)} · ${what.join('; ')} (${words.limit} ${limit})`;
}
