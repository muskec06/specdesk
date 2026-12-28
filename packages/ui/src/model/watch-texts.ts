// SPDX-License-Identifier: AGPL-3.0-or-later
/** What is past its limit in words: for the notice, the list and the text form (D-310, D-311). */
import type { ObjectDef, ReportMeasure, ReportViewDef, SpecModel } from '@specdesk/spec/browser';
import { label } from '../i18n.js';
import { t } from '../i18n-more.js';
import { groupName } from './cross.js';
import { formatValue, percentText } from './format.js';
import { SHARE_FIELD, measureName, reportField } from './report.js';
import type { DataSource, WatchItem } from './source.js';
import { findView, fmtOf, inZone, loadTitles, type ViewOptions } from './views.js';
import { AT } from './proposals.js';

export interface WatchFound {
  def: ObjectDef;
  view: ReportViewDef;
  measure: ReportMeasure;
  hits: { keys: (string | null)[]; value: string; tone: 'warning' | 'danger' }[];
}

/** What each row is called (its groups, else the measure) and its number. */
export async function watchTexts(
  source: DataSource,
  model: SpecModel,
  { def, view, measure, hits }: WatchFound,
  o: ViewOptions,
): Promise<{ name: string; value: string }[]> {
  const { lang } = o;
  const groups = view.group_by.map((g) => ({
    by: g.by,
    f: reportField(model, def, g.field, lang),
  }));
  const targets = new Map<string, Set<string>>();
  groups.forEach(({ f }, i) => {
    if (f.type !== 'link' || !f.to || f.to === 'user') return;
    const ids = targets.get(f.to) ?? new Set<string>();
    for (const h of hits) if (h.keys[i]) ids.add(h.keys[i]);
    targets.set(f.to, ids);
  });
  const fmt = fmtOf(model, o, await loadTitles(source, model, targets));
  const { field, name } = measureName(model, def, measure, lang);
  return hits.map((h) => ({
    name: groups.map((g, i) => groupName(g.f, h.keys[i]!, g.by, fmt, lang)).join(', ') || name,
    value:
      field === SHARE_FIELD ? percentText(h.value, lang) : formatValue(field, h.value, fmt) || '0',
  }));
}

export interface WatchModel {
  id: string;
  tone: 'warning' | 'danger';
  /** "Bolt", and with its report "Stock · Bolt". */
  name: string;
  title: string;
  /** "7.5 (limit <10)". */
  value: string;
  /** "since May 20, 2027, 9:00 AM", or from when to when. */
  when: string;
  /** Until when nobody is told, and who said so. */
  silenced?: string;
  /** The user may silence it. */
  told: boolean;
  open: boolean;
  /** The report. */
  href: string;
}

/** The rows as they are listed; those of a report that is gone are left out. */
export async function watchModels(
  source: DataSource,
  model: SpecModel,
  items: WatchItem[],
  opts: ViewOptions,
): Promise<WatchModel[]> {
  const o = inZone(model, opts);
  const at = (v: string) => formatValue(AT, v, o);
  const texts = new Map<string, { name: string; value: string }>();
  // Titles are read once for each measure, not for each row.
  const kinds = new Map<string, WatchItem[]>();
  for (const w of items) {
    const kind = `${w.object}/${w.view}/${w.measure}`;
    kinds.set(kind, [...(kinds.get(kind) ?? []), w]);
  }
  await Promise.all(
    [...kinds.values()].map(async (hits) => {
      const found = placeOf(model, hits[0]!);
      if (!found) return;
      const rows = await watchTexts(source, model, { ...found, hits }, o);
      hits.forEach((w, i) => texts.set(w.id, rows[i]!));
    }),
  );
  return items.flatMap((w): WatchModel[] => {
    const text = texts.get(w.id);
    const { view, measure } = placeOf(model, w) ?? {};
    if (!text || !view) return [];
    return [
      {
        id: w.id,
        tone: w.tone,
        name: text.name,
        title: `${label(view.label, o.lang)} · ${text.name}`,
        value: `${text.value} (${t('watch.limit', o.lang)} ${measure?.marks?.[w.tone] ?? ''})`,
        when: w.closed_at
          ? `${at(w.since)} – ${at(w.closed_at)}`
          : t('watch.since', o.lang, { at: at(w.since) }),
        ...(w.muted_until
          ? {
              silenced: w.muted_by
                ? t('watch.silencedBy', o.lang, {
                    who: w.muted_by.name ?? w.muted_by.email,
                    at: at(w.muted_until),
                  })
                : t('watch.silenced', o.lang, { at: at(w.muted_until) }),
            }
          : {}),
        told: w.told,
        open: !w.closed_at,
        href: `/${w.object}/views/${w.view}`,
      },
    ];
  });
}

function placeOf(model: SpecModel, w: WatchItem) {
  const def = model.objects.find((x) => x.name === w.object);
  const view = def && findView(model, w.object, w.view);
  const measure = view?.type === 'report' ? view.measures[w.measure] : undefined;
  return def && view?.type === 'report' && measure ? { def, view, measure } : undefined;
}
