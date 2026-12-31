// SPDX-License-Identifier: AGPL-3.0-or-later
/** Emails that go by themselves (faz-28/01), in words. */
import { humanize, type EmailText, type SpecModel } from '@specdesk/spec/browser';
import { t } from '../i18n-account.js';
import { label, type Lang } from '../i18n.js';
import type { EmailRuleRow } from './source-people.js';

const defOf = (model: SpecModel, r: EmailRuleRow) => model.objects.find((o) => o.name === r.object);

/**
 * What leaves, once for each language it can leave in: the first of the app, and those both texts
 * have. `lang` is '' when it is one for everybody.
 */
export function emailVersions(
  model: SpecModel,
  r: EmailRuleRow['rule'],
): { lang: string; subject: string; text: string }[] {
  const { subject, text } = r;
  const first = model.app.languages?.[0] ?? 'en';
  const both =
    typeof subject === 'string' || typeof text === 'string'
      ? []
      : Object.keys(subject).filter((l) => l !== first && Object.hasOwn(text, l));
  const say = (x: EmailText, lang: string) => (typeof x === 'string' ? x : label(x, lang as Lang));
  return [first, ...both].map((l) => ({
    lang: both.length ? l : '',
    subject: say(subject, l),
    text: say(text, l),
  }));
}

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
