// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Diagnostic code catalog. Every code has a short title and a one-line default hint.
 * A diagnostic may carry a more specific hint (e.g. "did you mean ...").
 */
export const CODES = {
  SD001: { title: 'YAML syntax error', hint: 'fix the YAML syntax at this line' },
  SD002: {
    title: 'unknown spec file kind',
    hint: "start the file with 'app: <name>' or 'object: <name>'",
  },
  SD010: { title: 'unknown key', hint: 'remove the key or fix its spelling' },
  SD011: { title: 'missing required key', hint: 'add the key' },
  SD012: { title: 'wrong value type', hint: 'change the value to the expected type' },
  SD013: { title: 'value not allowed', hint: 'use one of the allowed values' },
  SD014: {
    title: 'invalid name',
    hint: 'use snake_case: a lowercase letter, then lowercase letters, digits or _ (max 63)',
  },
  SD015: { title: 'value out of range', hint: 'change the value to fit the limit' },
  SD020: {
    title: 'unknown field type',
    hint: 'types: text, longtext, int, decimal, money, bool, date, datetime, select, link, table, attachment',
  },
  SD030: { title: 'link target not found', hint: "set 'to' to the name of an existing object" },
  SD031: { title: 'duplicate object name', hint: 'give each object a unique name' },
  SD032: { title: 'reserved name', hint: 'rename it; the platform defines this name itself' },
  SD033: { title: 'duplicate key or option', hint: 'remove or rename the duplicate' },
  SD034: { title: 'default not in options', hint: 'set default to one of the select options' },
  SD035: {
    title: 'invalid naming pattern',
    hint: 'tokens: {YYYY} {YY} {MM} {DD} {####} or {<field>}, e.g. "PO-{YYYY}-{####}"',
  },
  SD036: { title: 'undeclared role', hint: "add the role to 'roles' in app.yaml" },
  SD037: { title: 'nested table', hint: 'a table field cannot contain another table field' },
  SD038: {
    title: 'object name does not match file name',
    hint: 'name the file <object>.yaml or change the object name',
  },
  SD039: { title: 'inconsistent limits', hint: 'make min <= max and scale <= precision' },
  SD040: {
    title: 'app file missing or repeated',
    hint: 'keep exactly one app.yaml in the app root',
  },
} as const;

export type Code = keyof typeof CODES;
