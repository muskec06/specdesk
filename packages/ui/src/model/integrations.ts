// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The integrations screen (faz-11/03b): shared by the admin page and
 * `render --text /admin/integrations`. It never holds a key's secret.
 */
import { t } from '../i18n-more.js';
import type { ObjectDef } from '@specdesk/spec';
import { label, type Lang, type MessageKey } from '../i18n.js';
import { roleLabel, type RoleNames } from './role-label.js';
import type { IntegrationItem } from './source.js';

export interface IntegrationRow {
  name: string;
  roles: string;
  objects: string;
  rate: string;
  lastUsed: string;
  uses: number;
  active: boolean;
  status: string;
}

export interface IntegrationsViewModel {
  kind: 'integrations';
  title: string;
  columns: string[];
  rows: IntegrationRow[];
  empty: string;
}

/** UTC minutes, the same in every locale: 2026-12-16 09:30 UTC. */
const when = (iso: string): string => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

type Names = { objects: readonly ObjectDef[]; app?: RoleNames };

function objectsText(o: IntegrationItem['objects'], lang: Lang, names: Names): string {
  if (!o) return t('integrations.allObjects', lang);
  const said = (all: readonly string[]) =>
    all
      .map((x) => {
        const def = names.objects.find((d) => d.name === x);
        return def ? label(def.label, lang) : x;
      })
      .join(', ');
  const parts: string[] = [];
  if (o.read?.length) parts.push(`${t('integrations.read', lang)}: ${said(o.read)}`);
  if (o.write?.length) parts.push(`${t('integrations.write', lang)}: ${said(o.write)}`);
  return parts.join(' · ') || t('integrations.allObjects', lang);
}

export function integrationsView(
  items: IntegrationItem[],
  lang: Lang,
  names: Names,
): IntegrationsViewModel {
  return {
    kind: 'integrations',
    title: t('integrations.title', lang),
    columns: ['name', 'roles', 'objects', 'rate', 'lastUsed', 'uses', 'status'].map((c) =>
      t(`integrations.col.${c}` as MessageKey, lang),
    ),
    empty: t('integrations.empty', lang),
    rows: items.map((i) => ({
      name: i.name,
      roles: i.roles.map((r) => roleLabel(r, names.app, lang)).join(', '),
      objects: objectsText(i.objects, lang, names),
      rate: i.rate_limit
        ? t('integrations.perMinute', lang, { n: i.rate_limit })
        : t('integrations.noLimit', lang),
      lastUsed: i.last_used_at ? when(i.last_used_at) : t('integrations.never', lang),
      uses: Number(i.use_count),
      active: i.key_id !== null,
      status: t(i.key_id !== null ? 'integrations.active' : 'integrations.revoked', lang),
    })),
  };
}
