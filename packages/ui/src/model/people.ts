// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The people screen (faz-20/02b): shared by the admin page and `render --text /admin/people`.
 * It never holds a password or the secret of a link.
 */
import { t } from '../i18n-more.js';
import { type Lang, type MessageKey } from '../i18n.js';
import { roleLabel, type RoleNames } from './role-label.js';
import { SourceError, type AuditEntry } from './source.js';
import type { PeopleData, PersonItem } from './source-people.js';
import { sayProblem } from './say-error.js';

export interface PersonRow {
  id: string;
  name: string;
  email: string;
  roles: string;
  status: PersonItem['status'];
  statusText: string;
  /** Has a second step at sign-in. */
  secondStep?: string;
  /** What is left of the invitation or reset link. */
  link?: string;
  lastSeen: string;
}

export interface PeopleViewModel {
  kind: 'people';
  title: string;
  columns: string[];
  rows: PersonRow[];
  /** Password links can be made (not when only the identity provider signs people in). */
  links: boolean;
}

/** UTC minutes, the same in every locale: 2026-12-16 09:30 UTC. */
const when = (iso: string): string => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

const linkText = (p: PersonItem, links: boolean, lang: Lang): string | undefined => {
  if (!links) return undefined;
  if (p.link) return t('people.linkUntil', lang, { when: when(p.link.expires_at) });
  return p.status === 'invited' ? t('people.linkNone', lang) : undefined;
};

export function peopleView(data: PeopleData, lang: Lang, app?: RoleNames): PeopleViewModel {
  return {
    kind: 'people',
    title: t('people.title', lang),
    columns: ['name', 'email', 'roles', 'status', 'lastSeen'].map((c) =>
      t(`people.col.${c}` as MessageKey, lang),
    ),
    links: data.links,
    rows: data.people.map((p) => {
      const link = linkText(p, data.links, lang);
      return {
        id: p.id,
        name: p.full_name ?? p.email,
        email: p.email,
        roles: p.roles.map((r) => roleLabel(r, app, lang)).join(', '),
        status: p.status,
        statusText: t(`people.status.${p.status}`, lang),
        ...(p.second_step ? { secondStep: t('people.secondStep', lang) } : {}),
        ...(link ? { link } : {}),
        lastSeen: p.last_seen_at ? when(p.last_seen_at) : t('people.never', lang),
      };
    }),
  };
}

export interface PersonEvent {
  id: string;
  at: string;
  who: string;
  what: string;
}

/** A person's history in words; `people` names who did it. */
export function personHistory(
  entries: AuditEntry[],
  people: PersonItem[],
  lang: Lang,
  app?: RoleNames,
): PersonEvent[] {
  const names = new Map(people.map((p) => [p.id, p.full_name ?? p.email]));
  const list = (v: unknown) =>
    Array.isArray(v) ? v.map((r) => roleLabel(String(r), app, lang)) : [];
  const part = (
    key: string,
    [from, to]: [unknown, unknown],
    added: boolean,
  ): string | undefined => {
    if (key === 'roles')
      return added
        ? t('people.event.added', lang, { roles: list(to).join(', ') })
        : t('people.event.roles', lang, {
            from: list(from).join(', '),
            to: list(to).join(', '),
          });
    if (key === 'active')
      return t(to ? 'people.event.activated' : 'people.event.deactivated', lang);
    if (key === 'link') return t('people.event.link', lang);
    if (key === 'second_step')
      return t(
        to === 'on'
          ? 'people.event.stepOn'
          : to === 'off'
            ? 'people.event.stepOff'
            : 'people.event.stepCodes',
        lang,
      );
    if (key === 'password') return t('people.event.password', lang);
    return undefined;
  };
  return entries.map((e) => ({
    id: e.id,
    at: when(e.at),
    who: (e.user_id && names.get(e.user_id)) || t('activity.system', lang),
    what: Object.entries(e.changes)
      .flatMap(([k, c]) => part(k, [c[0], c[1]], e.action === 'insert') ?? [])
      .join(' · '),
  }));
}

/** Codes with words of their own; the server's messages are English and name internals. */
const KNOWN = [
  'AU018',
  'PL001',
  'PL002',
  'PL028',
  'PL029',
  'PL030',
  'PL032',
  'PL033',
  'PL034',
  'AU004',
];

/** What went wrong about a person or a link, in the user's language. */
export function peopleError(e: unknown, lang: Lang): string {
  const i = e instanceof SourceError ? e.issues[0] : undefined;
  if (i && KNOWN.includes(i.code)) return t(`people.error.${i.code}` as MessageKey, lang);
  return sayProblem(e, lang);
}
