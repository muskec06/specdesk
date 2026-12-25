// SPDX-License-Identifier: AGPL-3.0-or-later
/** The page of the signed-in person's own account (faz-26/01b), also for `render --text /_account`. */
import { t } from '../i18n-account.js';
import type { Lang } from '../i18n.js';
import { SourceError, type SecondStepState } from './source.js';

export interface AccountViewModel {
  title: string;
  person: string;
  step: { title: string; state: string; codes?: string; note?: string; actions: string[] };
}

/** Recovery codes left when the page starts to ask for new ones. */
const LOW = 3;

export function accountView(
  user: { email: string; full_name: string | null },
  s: SecondStepState,
  lang: Lang,
): AccountViewModel {
  return {
    title: t('account.title', lang),
    person: user.full_name ? `${user.full_name} (${user.email})` : user.email,
    step: {
      title: t('account.step', lang),
      state: s.on
        ? t('account.on', lang, { when: s.since?.slice(0, 10) ?? '' })
        : t('account.off', lang),
      ...(s.on ? { codes: t('account.codesLeft', lang, { n: s.recovery_codes }) } : {}),
      ...(s.on && s.recovery_codes < LOW
        ? { note: t('account.codesLow', lang) }
        : !s.on && !s.available
          ? { note: t('account.unavailable', lang) }
          : {}),
      actions: s.on
        ? [t('account.newCodes', lang), t('account.turnOff', lang)]
        : s.available
          ? [t('account.setUp', lang)]
          : [],
    },
  };
}

/** What went wrong with a password or a code, in the person's language. */
export function stepError(e: unknown, lang: Lang): string {
  const issue = e instanceof SourceError ? e.issues[0] : undefined;
  if (issue?.code === 'AU004') return t('account.late', lang);
  if (issue?.code === 'AP001' && issue.target === 'password')
    return t('account.wrongPassword', lang);
  if (issue && (issue.code === 'AU016' || (issue.code === 'AP001' && issue.target === 'code')))
    return t('account.wrongCode', lang);
  return issue?.message ?? (e instanceof Error ? e.message : String(e));
}
