// SPDX-License-Identifier: AGPL-3.0-or-later
import type { I18nText } from '@specdesk/spec';
import { label, type Lang } from '../i18n.js';

/** The app, for the names it gives its roles (D-376). */
export interface RoleNames {
  role_labels?: Record<string, I18nText>;
}

/** The label the app gives the role, else its name in words: `purchase_manager` → `Purchase manager`. */
export const roleLabel = (role: string, app?: RoleNames, lang: Lang = 'en'): string => {
  const own = app?.role_labels && Object.hasOwn(app.role_labels, role) && app.role_labels[role];
  if (own) return label(own, lang);
  if (role === 'admin' && lang === 'tr') return 'Yönetici';
  const s = role.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
