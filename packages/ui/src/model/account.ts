// SPDX-License-Identifier: AGPL-3.0-or-later
/** The page of the signed-in person's own account (faz-26), also for `render --text /_account`. */
import { t } from '../i18n-account.js';
import type { Lang } from '../i18n.js';
import { clockText } from './clock.js';
import { SourceError } from './source.js';
import type { AccountData, AccountEvent, SecondStepState } from './source-people.js';
import { sayProblem } from './say-error.js';

export interface StepViewModel {
  title: string;
  state: string;
  codes?: string;
  note?: string;
  actions: string[];
}

export interface EventRow {
  at: string;
  what: string;
  /** Somebody was refused. */
  bad: boolean;
}

export interface AccountViewModel {
  title: string;
  person: string;
  /** The password can be changed here. */
  password: boolean;
  step?: StepViewModel;
  sessions: { id: string; device: string; text: string; current?: string }[];
  events: EventRow[];
}

/** Recovery codes left when the page starts to ask for new ones. */
const LOW = 3;

export interface AccountViewOptions {
  lang: Lang;
  /** The app's time zone; UTC without one, and said so. */
  zone?: string | undefined;
}

/** `2026-12-16 09:30` on the app's clock. */
export const when = (iso: string, zone: string | undefined): string =>
  `${clockText(iso, zone).replace('T', ' ')}${zone ? '' : ' UTC'}`;

export function stepView(s: SecondStepState, lang: Lang): StepViewModel {
  return {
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
  };
}

/** Sign-ins and changes of the account in words. */
export const eventRows = (events: AccountEvent[], { lang, zone }: AccountViewOptions): EventRow[] =>
  events.map((e) => ({
    at: when(e.at, zone),
    what: [
      t(`account.event.${e.what}`, lang),
      e.device,
      e.other ? t('account.byAdmin', lang) : undefined,
    ]
      .filter(Boolean)
      .join(' · '),
    bad: e.what === 'refused_password' || e.what === 'refused_code',
  }));

export function accountView(
  user: { email: string; full_name: string | null },
  data: AccountData,
  step: SecondStepState | undefined,
  o: AccountViewOptions,
): AccountViewModel {
  const { lang, zone } = o;
  return {
    title: t('account.title', lang),
    person: user.full_name ? `${user.full_name} (${user.email})` : user.email,
    password: data.password,
    ...(step ? { step: stepView(step, lang) } : {}),
    sessions: data.sessions.map((s) => ({
      id: s.id,
      device: s.device ?? t('account.unknownDevice', lang),
      text: [
        t('account.since', lang, { when: when(s.created_at, zone) }),
        s.last_used_at && !s.current
          ? t('account.lastUsed', lang, { when: when(s.last_used_at, zone) })
          : undefined,
        s.tenant,
        s.sso ? t('account.sso', lang) : undefined,
      ]
        .filter(Boolean)
        .join(' · '),
      ...(s.current ? { current: t('account.current', lang) } : {}),
    })),
    events: eventRows(data.events, o),
  };
}

/** What went wrong with a password or a code, in the person's language. */
export function stepError(e: unknown, lang: Lang): string {
  const issue = e instanceof SourceError ? e.issues[0] : undefined;
  if (issue?.code === 'AU004') return t('account.late', lang);
  if (issue?.code === 'AU018') return t('people.error.AU018', lang);
  if (issue?.code === 'PL034') return t('people.error.PL034', lang);
  if (issue?.code === 'AP001' && issue.target === 'password')
    return t('account.wrongPassword', lang);
  if (issue && (issue.code === 'AU016' || (issue.code === 'AP001' && issue.target === 'code')))
    return t('account.wrongCode', lang);
  return sayProblem(e, lang);
}
