// SPDX-License-Identifier: AGPL-3.0-or-later
/** `{company.tax_no}` in the footer of a print (faz-25/04): a detail of the organisation. */
export const COMPANY_KEYS = ['name', 'address', 'tax_no', 'phone', 'email', 'website'] as const;
export const COMPANY_TEXT = /\{company\.([a-z_]+)\}/g;
/** `{field}`, `{link.field}` or `{company.name}` in the subject and text of `send` (faz-25/05). */
export const SEND_REF = /\{([a-z_][a-z0-9_]*(?:\.[a-z0-9_]+){0,2})\}/g;
/** Addresses of one message. */
export const SEND_TO_MAX = 5;
