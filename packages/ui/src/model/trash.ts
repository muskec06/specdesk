// SPDX-License-Identifier: AGPL-3.0-or-later
/** Deleted records of an object (faz-21/02b): shared by `/<object>/_deleted` and `render --text`. */
import type { Field, ObjectDef, SpecModel } from '@specdesk/spec/browser';
import { label, t, type Lang } from '../i18n.js';
import { formatValue, recordTitle } from './format.js';
import { SourceError, type DataSource, type DocLike } from './source.js';
import { fmtOf, loadListView, objectDef, type ViewOptions } from './views.js';

const AT = { name: 'at', type: 'datetime', label: {}, required: false } as unknown as Field;
const PAGE = 50;
/** Values shown beside the title, from the object's list columns. */
const FACTS = 3;

export interface DeletedRow {
  id: string;
  title: string;
  /** `Label: value` of the first list columns that say something else than the title. */
  facts: string[];
  /** "Deleted by Ann, Dec 23, 2026, 4:05 PM". */
  gone: string;
}

export interface DeletedViewModel {
  kind: 'deleted';
  title: string;
  /** How long deleted records stay. */
  keep: string;
  rows: DeletedRow[];
  total: number;
  offset: number;
  limit: number;
  empty: string;
}

/** How long a deleted record can come back, as one sentence. */
export const keepText = (model: SpecModel, lang: Lang): string => {
  const n = model.app.keep_deleted;
  return n === undefined ? t('trash.keep', lang) : t('trash.keepDays', lang, { n });
};

/** `query`: `q` and `offset` as in a list. */
export async function loadDeleted(
  source: DataSource,
  model: SpecModel,
  object: string,
  query: string,
  o: ViewOptions,
): Promise<DeletedViewModel> {
  const def = objectDef(model, object);
  const asked = new URLSearchParams(query);
  const p = new URLSearchParams({ sort: '-updated_at', limit: String(PAGE) });
  for (const k of ['q', 'offset']) if (asked.get(k)) p.set(k, asked.get(k)!);
  let docs: DocLike[] = [];
  // The object's own list, with its columns but not its filters, over the deleted records.
  const deleted: DataSource = {
    ...source,
    filters: () => Promise.resolve([]),
    list: async () => {
      const page = await source.deleted!(object, p.toString());
      docs = page.rows;
      return page;
    },
  };
  const [vm, people] = await Promise.all([
    loadListView(deleted, model, object, query, o),
    source.members(true),
  ]);
  const fmt = fmtOf(model, o, new Map());
  const who = (id: unknown): string => {
    const m = people.find((x) => x.id === id);
    return m ? (m.full_name ?? m.email) : t('activity.someone', o.lang);
  };
  return {
    kind: 'deleted',
    title: t('trash.title', o.lang, { object: label(def.label, o.lang) }),
    keep: keepText(model, o.lang),
    rows: docs.map((d, i) => {
      const title = recordTitle(def, d);
      const cells = vm.rows[i]?.cells ?? [];
      return {
        id: d.id,
        title,
        facts: vm.columns
          .map((c, k) => ({ name: c.label, text: cells[k]?.text ?? '' }))
          .filter((x) => x.text && x.text !== title)
          .slice(0, FACTS)
          .map((x) => `${x.name}: ${x.text}`),
        gone: t('trash.gone', o.lang, {
          name: who(d['deleted_by']),
          at: formatValue(AT, d['deleted_at'], fmt),
        }),
      };
    }),
    total: vm.total,
    offset: vm.offset,
    limit: vm.limit,
    empty: t(p.has('q') ? 'list.noMatch' : 'trash.empty', o.lang),
  };
}

/** Why a record could not come back, one line per clash with what to do about it. */
export function restoreProblems(def: ObjectDef, e: unknown, lang: Lang): string[] {
  if (!(e instanceof SourceError)) return [e instanceof Error ? e.message : String(e)];
  return e.issues.map((i) => {
    const [, name, sub] = i.target.split('.');
    const f = def.fields.find((x) => x.name === name);
    const c = f?.fields?.find((x) => x.name === sub);
    const at = [f, c].flatMap((x) => (x ? [label(x.label, lang)] : [])).join(' · ');
    const fix = i.code === 'DV023' || i.code === 'DV024' ? ` ${t(`trash.${i.code}`, lang)}` : '';
    return `${at ? `${at}: ` : ''}${i.message}.${fix}`;
  });
}
