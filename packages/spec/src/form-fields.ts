// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a public form can ask (D-232), shared by the check and the studio's form editor. */
import { mayWriteField } from './field-access.js';
import type { Field, ObjectDef } from './model.js';

/** Why a form cannot ask a field, by key; the studio has its own words for each. */
export const FORM_REFUSALS = {
  link: 'a link would show other records',
  table: 'a form has no tables',
  untyped: 'nobody types it',
  computed: 'its value is worked out',
  unique: 'a refused value would tell that a record has it',
  role: 'the role may not write it',
} as const;
export type FormRefusal = keyof typeof FORM_REFUSALS;

type Rules = Pick<Field, 'type'> &
  Partial<Pick<Field, 'hidden' | 'readonly' | 'computed' | 'fetch' | 'unique' | 'read' | 'write'>>;

/** Why a field cannot be on a form or in its `set`; undefined when it can. */
export function formRefusal(f: Rules, role: string, isStatus: boolean): FormRefusal | undefined {
  if (f.type === 'link') return 'link';
  if (f.type === 'table') return 'table';
  if (f.hidden || f.readonly || isStatus) return 'untyped';
  if (f.computed !== undefined || f.fetch !== undefined) return 'computed';
  if (f.unique) return 'unique';
  if (!mayWriteField(f, [role])) return 'role';
  return undefined;
}

/** The `{...}` parts of a record number. */
export const namingTokens = (naming: string | undefined): string[] =>
  [...(naming ?? '').matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]!);

/** A record's name is unique: without a counter a refusal tells that it is taken. */
export const namesClash = (naming: string | undefined): boolean =>
  naming !== undefined && !namingTokens(naming).some((t) => /^#+$/.test(t));

/** Names of the fields a new record cannot do without, which a form must ask or set. */
export function neededFields(
  fields: readonly (Pick<Field, 'name'> &
    Partial<Pick<Field, 'required' | 'computed' | 'default'>>)[],
  naming: string | undefined,
  workflow: Pick<NonNullable<ObjectDef['workflow']>, 'field'> | undefined,
): string[] {
  const tokens = namingTokens(naming);
  return fields
    .filter(
      (f) =>
        (f.required || tokens.includes(f.name)) &&
        f.computed === undefined &&
        f.default === undefined &&
        workflow?.field !== f.name,
    )
    .map((f) => f.name);
}
