// SPDX-License-Identifier: AGPL-3.0-or-later
/** The details of the organisation as its admins fill them in (faz-25/04). */
import { t } from '../i18n-more.js';
import { type Lang } from '../i18n.js';
import type { Organisation, OrganisationText } from './source.js';

export const ORGANISATION_FIELDS = [
  'name',
  'address',
  'tax_no',
  'phone',
  'email',
  'website',
] as const satisfies readonly OrganisationText[];

export interface OrganisationViewModel {
  title: string;
  rows: { field: OrganisationText; label: string; text: string }[];
  logo: boolean;
}

export const organisationView = (o: Organisation, lang: Lang): OrganisationViewModel => ({
  title: t('organisation.title', lang),
  rows: ORGANISATION_FIELDS.map((field) => ({
    field,
    label: t(`organisation.${field}`, lang),
    text: o[field] ?? '',
  })),
  logo: o.logo !== null,
});
