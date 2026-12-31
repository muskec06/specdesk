// SPDX-License-Identifier: AGPL-3.0-or-later
/** The nightly look at the history for people (D-352): the organisation screen and the notice. */
import type { SpecModel } from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';
import { t } from '../i18n-more.js';
import { faultText } from './activity.js';
import { when } from './account.js';
import type { DataSource } from './source.js';
import type { HistoryCheckState } from './source-people.js';

export interface HistoryCheckModel {
  title: string;
  /** When it was looked at and how it ended. */
  text: string;
  bad: boolean;
  rows: { name: string; what: string; href?: string }[];
  /** How many are not named. */
  more?: string;
}

const NAMED = 50;

export async function historyCheckView(
  source: Pick<DataSource, 'lookup'>,
  model: SpecModel,
  state: HistoryCheckState | null,
  lang: Lang,
): Promise<HistoryCheckModel> {
  const title = t('historyCheck.title', lang);
  if (!state) return { title, text: t('historyCheck.never', lang), bad: false, rows: [] };
  const at = when(state.checked_at, model.app.timezone);
  const n = new Intl.NumberFormat(lang).format(state.records);
  if (!state.misfits)
    return { title, text: t('historyCheck.fits', lang, { when: at, n }), bad: false, rows: [] };
  const found = state.found.slice(0, NAMED);
  const names = new Map<string, string>();
  // The numbers of those that are still there and that the reader may read.
  await Promise.all(
    [...new Set(found.map((f) => f.object))].map(async (object) => {
      if (!model.objects.some((o) => o.name === object)) return;
      const ids = found.filter((f) => f.object === object).map((f) => f.record_id);
      const rows = await source.lookup(object, ids).catch(() => []);
      for (const r of rows) names.set(`${object}/${r.id}`, r.record_name);
    }),
  );
  const over = state.misfits - found.length;
  return {
    title,
    text: t('historyCheck.bad', lang, { when: at, n: state.misfits, all: n }),
    bad: true,
    rows: found.map((f) => {
      const def = model.objects.find((o) => o.name === f.object);
      const number = names.get(`${f.object}/${f.record_id}`);
      const kind = def
        ? label(def.label, lang)
        : t(f.object === '_person' ? 'historyCheck.people' : 'historyCheck.organisation', lang);
      return {
        name: `${kind} ${number ?? f.record_id.slice(-8)}`,
        what: faultText(model, f, { lang }),
        ...(number === undefined ? {} : { href: `/${f.object}/${f.record_id}` }),
      };
    }),
    ...(over > 0 ? { more: t('historyCheck.more', lang, { n: over }) } : {}),
  };
}

/** "The history of 2 records was changed in the database: Fault, Machine". */
export function historyNotice(
  model: SpecModel,
  found: { object: string }[],
  n: number,
  lang: Lang,
): string {
  const kinds = [...new Set(found.map((f) => f.object))].flatMap((name) => {
    const def = model.objects.find((o) => o.name === name);
    return def ? [label(def.label, lang)] : [];
  });
  const text = t('historyCheck.notice', lang, { n });
  return kinds.length ? `${text}: ${kinds.slice(0, 5).join(', ')}` : text;
}
