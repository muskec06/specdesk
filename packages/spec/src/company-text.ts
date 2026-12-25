// SPDX-License-Identifier: AGPL-3.0-or-later
/** `{company.tax_no}` in the footer of a print (faz-25/04): a detail of the organisation. */
export const COMPANY_KEYS = ['name', 'address', 'tax_no', 'phone', 'email', 'website'] as const;
export const COMPANY_TEXT = /\{company\.([a-z_]+)\}/g;
