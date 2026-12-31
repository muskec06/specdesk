// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio app settings (faz-19/02): the plain keys of app.yaml (name, roles, languages, currency,
 * company, reading offline) read from the file text and written back as patch ops.
 */
import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import type { Lang } from '../i18n.js';
import { labelOps, labelText, type LabelText, type PatchOp } from './object-editor.js';

/** Settings that are one text in the editor; roles and languages as `a, b`. */
export const APP_SETTINGS = [
  'description',
  'roles',
  'languages',
  'currency',
  'currencies',
  'rates',
  'timezone',
  'paper',
  'offline',
  'keep_deleted',
] as const;
/** Settings typed in a form of their own, by the form's name (studio-coverage.test.ts). */
export const APP_TEXT_FORMS: Record<string, string> = {
  roles: 'names',
  languages: 'languages',
  currency: 'currency',
  currencies: 'currency',
  logo: 'asset',
};
export const COMPANY_SETTINGS = ['name', 'address', 'logo'] as const;
export type AppSetting = (typeof APP_SETTINGS)[number];
export type CompanySetting = (typeof COMPANY_SETTINGS)[number];

/** Days `offline: true` stands for. */
const OFFLINE_DAYS = 7;

export interface AppSettings extends LabelText {
  /** Text by key, '' when unset; `offline` as days. */
  settings: Record<AppSetting, string>;
  company: Record<CompanySetting, string>;
  /** What people read for each role (D-376). */
  roles: Record<string, LabelText>;
}

const text = (n: unknown): string =>
  isScalar(n) && n.value !== null && n.value !== undefined ? String(n.value) : '';
const list = (n: unknown): string => (isSeq(n) ? n.items.map(text).filter(Boolean).join(', ') : '');

export function appSettings(source: string, lang: Lang = 'en'): AppSettings {
  const doc = parseDocument(source);
  const get = (k: string) => doc.get(k, true);
  const off = get('offline');
  const company = get('company');
  const names = get('role_labels');
  const roles = list(get('roles'));
  return {
    ...labelText(get('label'), lang),
    settings: {
      description: text(get('description')),
      roles,
      languages: list(get('languages')),
      currency: text(get('currency')),
      currencies: list(get('currencies')),
      rates: text(get('rates')),
      timezone: text(get('timezone')),
      paper: text(get('paper')).replace('A4', ''),
      offline: isMap(off)
        ? text(off.get('days', true))
        : text(off) === 'true'
          ? String(OFFLINE_DAYS)
          : '',
      keep_deleted: text(get('keep_deleted')),
    },
    company: Object.fromEntries(
      COMPANY_SETTINGS.map((k) => [k, isMap(company) ? text(company.get(k, true)) : '']),
    ) as Record<CompanySetting, string>,
    roles: Object.fromEntries(
      (roles ? roles.split(', ') : []).map((r) => [
        r,
        labelText(isMap(names) ? names.get(r, true) : undefined, lang),
      ]),
    ),
  };
}

/** Ops for what people read for a role; the last label takes the key with it. */
export function roleOps(cur: AppSettings, role: string, value: string, lang: Lang): PatchOp[] {
  const named = Object.keys(cur.roles).filter((r) => cur.roles[r]!.labelFallback);
  const own = cur.roles[role]!;
  if (!value.trim() && named.length === 1 && named[0] === role && own.label === own.labelFallback)
    return [{ at: 'role_labels', remove: true }];
  return labelOps(`role_labels.${role}`, own, value, lang);
}

/** Ops for one setting ('' removes it), or a one-line problem. */
export function appOps(
  cur: AppSettings,
  key: 'label' | AppSetting,
  value: string,
  lang: Lang = 'en',
): PatchOp[] | string {
  if (key === 'label') return labelOps('label', cur, value, lang);
  const v = value.trim();
  if (key === 'roles' || key === 'languages') {
    const items = [...new Set(v.split(/[\s,|]+/).filter(Boolean))];
    if (items.join(', ') === cur.settings[key]) return [];
    // A label of a role that is gone would be refused.
    const gone =
      key === 'roles'
        ? Object.keys(cur.roles).filter((r) => cur.roles[r]!.labelFallback && !items.includes(r))
        : [];
    return [
      items.length ? { at: key, set: items } : { at: key, remove: true },
      ...gone.map((r) => ({ at: `role_labels.${r}`, remove: true as const })),
    ];
  }
  if (key === 'currencies') {
    const items = [
      ...new Set(
        v
          .toUpperCase()
          .split(/[\s,|]+/)
          .filter(Boolean),
      ),
    ].filter((c) => c !== cur.settings.currency);
    if (items.join(', ') === cur.settings.currencies) return [];
    if (items.length) return [{ at: key, set: items }];
    // Rates are for other currencies only.
    return [
      { at: key, remove: true },
      ...(cur.settings.rates ? [{ at: 'rates', remove: true }] : []),
    ];
  }
  if (v === cur.settings[key]) return [];
  if (!v) return [{ at: key, remove: true }];
  if (key === 'offline' || key === 'keep_deleted') {
    if (!/^\d+$/.test(v)) return 'days must be a whole number';
    if (key === 'keep_deleted') return [{ at: key, set: Number(v) }];
    return [{ at: key, set: Number(v) === OFFLINE_DAYS ? true : { days: Number(v) } }];
  }
  return [{ at: key, set: key === 'currency' ? v.toUpperCase() : v }];
}

/** The object `rates` names, in the short form of a new object (D-248). */
export const rateFields = (currencies: string): string =>
  `currency:select=${currencies.split(', ').join('|')}!,date:date!,rate:decimal!`;

/** Ops for one company line; the company needs a name while it has anything else. */
export function companyOps(
  cur: AppSettings,
  key: CompanySetting,
  value: string,
): PatchOp[] | string {
  const v = value.trim();
  if (v === cur.company[key]) return [];
  const others = COMPANY_SETTINGS.filter((k) => k !== key && cur.company[k]);
  if (!v && !others.length) return [{ at: 'company', remove: true }];
  if (key === 'name' ? !v : !cur.company.name) return 'the company needs a name';
  if (!v) return [{ at: `company.${key}`, remove: true }];
  return cur.company.name
    ? [{ at: `company.${key}`, set: v }]
    : [{ at: 'company', set: { [key]: v } }];
}
