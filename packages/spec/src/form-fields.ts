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
  Partial<
    Pick<Field, 'to' | 'hidden' | 'readonly' | 'computed' | 'fetch' | 'unique' | 'read' | 'write'>
  >;

/** Why a field cannot be on a form or in its `set`; undefined when it can. */
export function formRefusal(
  f: Rules,
  role: string,
  isStatus: boolean,
  /** The form says which of the linked records are public (`offer`, D-280). */
  offered = false,
): FormRefusal | undefined {
  // People are never on offer.
  if (f.type === 'link' && (!offered || f.to === 'user')) return 'link';
  if (f.type === 'table') return 'table';
  if (f.hidden || f.readonly || isStatus) return 'untyped';
  if (f.computed !== undefined || f.fetch !== undefined) return 'computed';
  if (f.unique) return 'unique';
  if (!mayWriteField(f, [role])) return 'role';
  return undefined;
}

/** Why a field of a linked record cannot be shown to everybody. */
export const OFFER_REFUSALS = {
  link: 'it names another record',
  long: 'it is too long for a choice',
  table: 'it is no single value',
  hidden: 'it is hidden',
  personal: 'it is personal data',
  limited: 'only some roles may read it',
} as const;
export type OfferRefusal = keyof typeof OFFER_REFUSALS;

/** Why a field of a linked record cannot be in `offer.<link>.show`; undefined when it can. */
export function offerRefusal(
  f: Pick<Field, 'type'> & Partial<Pick<Field, 'hidden' | 'personal' | 'read'>>,
): OfferRefusal | undefined {
  if (f.type === 'link') return 'link';
  if (f.type === 'longtext') return 'long';
  if (f.type === 'table' || f.type === 'attachment') return 'table';
  if (f.hidden) return 'hidden';
  if (f.personal) return 'personal';
  return f.read ? 'limited' : undefined;
}

/** What a new offer shows of a record: its title, else its first field that can be shown. */
export const offerFirst = (def: Pick<ObjectDef, 'fields' | 'title_field'>): string | undefined => {
  const can = def.fields.filter((f) => !offerRefusal(f));
  return (can.find((f) => f.name === def.title_field) ?? can[0])?.name;
};

/** The `{...}` parts of a record number. */
export const namingTokens = (naming: string | undefined): string[] =>
  [...(naming ?? '').matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]!);

/** A record's name is unique: without a counter a refusal tells that it is taken. */
export const namesClash = (naming: string | undefined): boolean =>
  naming !== undefined && !namingTokens(naming).some((t) => /^#+$/.test(t));

/** Names of the fields a new record cannot do without, which a form must ask or set. */
export function neededFields(
  fields: readonly (Pick<Field, 'name'> &
    Partial<Pick<Field, 'required' | 'computed' | 'worked' | 'default'>>)[],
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
        f.worked === undefined &&
        workflow?.field !== f.name,
    )
    .map((f) => f.name);
}
