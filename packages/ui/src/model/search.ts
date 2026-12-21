// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Search across the app (faz-16/02): the hits of `/_search` as the palette and
 * `render --text /_search?q=` show them.
 */
import type { SpecModel } from '@specdesk/spec/browser';
import { label, t, type Lang } from '../i18n.js';
import type { DataSource, SearchGroupItem } from './source.js';

export interface SearchHitModel {
  id: string;
  title: string;
  /** Record name and, when the title does not hold the words, `Field: text`. */
  sub?: string;
  href: string;
}

export interface SearchGroupModel {
  object: string;
  label: string;
  total: number;
  hits: SearchHitModel[];
  /** The object's list searching the same words, when there are more hits. */
  more?: { href: string; text: string };
}

export interface SearchViewModel {
  kind: 'search';
  q: string;
  groups: SearchGroupModel[];
  empty: string;
}

/** Groups as the screens show them; objects the model does not know are left out. */
export function searchGroups(
  model: SpecModel,
  items: SearchGroupItem[],
  q: string,
  lang: Lang,
): SearchGroupModel[] {
  const out: SearchGroupModel[] = [];
  for (const g of items) {
    const def = model.objects.find((o) => o.name === g.object);
    if (!def) continue;
    const group: SearchGroupModel = {
      object: g.object,
      label: label(def.label, lang),
      total: g.total,
      hits: g.hits.map((h) => {
        const field = h.match && def.fields.find((f) => f.name === h.match!.field);
        const sub = [
          h.record_name !== h.title && h.record_name !== h.id ? h.record_name : '',
          h.match ? `${field ? label(field.label, lang) : h.match.field}: ${h.match.text}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
        return { id: h.id, title: h.title, ...(sub ? { sub } : {}), href: `/${g.object}/${h.id}` };
      }),
    };
    if (g.total > g.hits.length)
      group.more = {
        href: `/${g.object}?q=${encodeURIComponent(q)}`,
        text: t('search.more', lang, { n: String(g.total) }),
      };
    out.push(group);
  }
  return out;
}

export async function loadSearch(
  source: DataSource,
  model: SpecModel,
  q: string,
  o: { lang: Lang },
): Promise<SearchViewModel> {
  const items = q.trim() && source.search ? await source.search(q) : [];
  return {
    kind: 'search',
    q,
    groups: searchGroups(model, items, q, o.lang),
    empty: t('search.empty', o.lang),
  };
}
