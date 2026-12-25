// SPDX-License-Identifier: AGPL-3.0-or-later
/** Emails that go by themselves (faz-28/01), in words. */
import { humanize, type SpecModel } from '@specdesk/spec/browser';
import { t } from '../i18n-account.js';
import { label, type Lang } from '../i18n.js';
import type { EmailRuleRow } from './source.js';

const defOf = (model: SpecModel, r: EmailRuleRow) => model.objects.find((o) => o.name === r.object);

/** `Booking: Confirmed`. */
export const emailTitle = (model: SpecModel, r: EmailRuleRow, lang: Lang): string =>
  `${label(defOf(model, r)?.label ?? { en: r.object }, lang)}: ${humanize(r.rule.name)}`;

/** When it goes: a new record, a transition, or so many days before or after a date. */
export function emailWhen(model: SpecModel, r: EmailRuleRow, lang: Lang): string {
  const def = defOf(model, r);
  const { on, date, before, after } = r.rule;
  if (on === 'create') return t('emails.create', lang);
  if (on !== undefined) {
    const tr = def?.workflow?.transitions.find((x) => x.name === on);
    return t('emails.step', lang, { name: tr ? label(tr.label, lang) : on });
  }
  const f = def?.fields.find((x) => x.name === date);
  const name = f ? label(f.label, lang) : (date ?? '');
  const n = before ?? after ?? 0;
  if (n === 0) return t('emails.day', lang, { name });
  return t(before === undefined ? 'emails.after' : 'emails.before', lang, { name, n });
}
