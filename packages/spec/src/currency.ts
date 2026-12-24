// SPDX-License-Identifier: AGPL-3.0-or-later
/** Amounts in the currency of their record (D-248). */
import type { Field } from './model.js';

/** Fields of the object `app.yaml rates` names: 1 `currency` is `rate` of the app's currency. */
export const RATE_FIELDS = { currency: 'select', date: 'date', rate: 'decimal' } as const;

/**
 * The currency of an amount of `doc` (of the record, also for its child rows): the app's `base`,
 * or what the record says; a record without one is in the app's. Undefined when the record is not
 * known or its currency may not be read: better no sign than a wrong one.
 */
export function currencyOf(
  field: Pick<Field, 'currency_field'>,
  doc: object | undefined,
  base: string | undefined,
): string | undefined {
  if (field.currency_field === undefined) return base;
  const v = (doc as Record<string, unknown> | undefined)?.[field.currency_field];
  return v === null || v === '' ? base : typeof v === 'string' ? v : undefined;
}

/** The field as a sum over records has it: in the app's currency. */
export function inAppCurrency(field: Field): Field {
  if (field.currency_field === undefined) return field;
  const out = { ...field };
  delete out.currency_field;
  return out;
}
