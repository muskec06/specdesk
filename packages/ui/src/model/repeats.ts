// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records that come back (faz-23/03): shared by the dialog, `/<object>/_repeats` and its text. */
import {
  can,
  nextRepeat,
  repeatDay,
  type Field,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec/browser';
import { t } from '../i18n-more.js';
import { label, type Lang } from '../i18n.js';
import { formatValue } from './format.js';
import type { DataSource, RepeatInput, RepeatItem } from './source.js';
import { objectDef, type ViewOptions } from './views.js';
import { sayStored } from './say-error.js';

const DAY = { name: 'day', type: 'date', label: {}, required: false } as unknown as Field;
export const repeatDate = (day: string, lang: Lang): string => formatValue(DAY, day, { lang });

/** "Every month", "Every 2 weeks". */
export const rhythm = (r: Pick<RepeatInput, 'every' | 'step'>, lang: Lang): string =>
  r.step === 1 ? t(`repeat.${r.every}`, lang) : t(`repeat.${r.every}s`, lang, { n: r.step });

/** Fields a person may leave empty in the copies: those a copy has and a record can miss. */
export const skippable = (def: ObjectDef): Field[] =>
  def.fields.filter(
    (f) =>
      !f.required &&
      !f.readonly &&
      !f.hidden &&
      f.computed === undefined &&
      !f.unique &&
      f.type !== 'attachment' &&
      f.name !== def.workflow?.field &&
      !(f.type === 'date' && f.default === 'today'),
  );

/** The first days of the rhythm as asked for; `saved` when nothing about its days changed. */
export function firstDays(r: RepeatInput, saved?: RepeatItem | null, n = 3): string[] {
  if (!r.next_on || !(r.step >= 1)) return [];
  const same = saved?.every === r.every && saved.step === r.step && saved.next_on === r.next_on;
  const start = same ? saved.starts_on : r.next_on;
  const days = [r.next_on];
  while (days.length < n)
    days.push(
      same
        ? nextRepeat(start, r.every, r.step, days.at(-1)!)
        : repeatDay(start, r.every, r.step, days.length),
    );
  return days.filter((d) => !r.ends_on || d <= r.ends_on);
}

export interface RepeatRow {
  id: string;
  title: string;
  /** "Every month · next on Jan 31, 2027 · until Dec 31, 2027". */
  when: string;
  /** "Set by Ann · without Notes". */
  how: string;
  /** Why the copy that is due was not made. */
  problem?: string;
  /** The last copy made. */
  lastId?: string;
}

export interface RepeatsViewModel {
  kind: 'repeats';
  title: string;
  note: string;
  rows: RepeatRow[];
  empty: string;
  /** Who may create records may end what repeats. */
  canEnd: boolean;
}

export async function loadRepeats(
  source: DataSource,
  model: SpecModel,
  object: string,
  o: ViewOptions,
): Promise<RepeatsViewModel> {
  const { lang } = o;
  const def = objectDef(model, object);
  const name = (n: string) => {
    const f = def.fields.find((x) => x.name === n);
    return f ? label(f.label, lang) : n;
  };
  const day = (d: string) => repeatDate(d, lang);
  return {
    kind: 'repeats',
    title: t('repeat.title', lang, { object: label(def.label, lang) }),
    note: t('repeat.note', lang),
    rows: (await source.repeats!(object)).map((r) => ({
      id: r.record_id,
      title: r.title,
      when: [
        rhythm(r, lang),
        t('repeat.next', lang, { date: day(r.next_on) }),
        r.ends_on ? t('repeat.until', lang, { date: day(r.ends_on) }) : '',
      ]
        .filter(Boolean)
        .join(' · '),
      how: [
        t('repeat.by', lang, { name: r.by.name }),
        r.skip.length ? t('repeat.without', lang, { fields: r.skip.map(name).join(', ') }) : '',
      ]
        .filter(Boolean)
        .join(' · '),
      ...(r.problem
        ? { problem: t('repeat.problem', lang, { why: sayStored(r.problem, lang, model.objects) }) }
        : {}),
      ...(r.last_id ? { lastId: r.last_id } : {}),
    })),
    empty: t('repeat.empty', lang),
    canEnd: can(def, o.roles, 'create'),
  };
}
