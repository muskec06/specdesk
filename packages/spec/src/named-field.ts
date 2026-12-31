// SPDX-License-Identifier: AGPL-3.0-or-later
/** The fields a text about a record names: its own, or one of a record it links to (faz-39/05). */
import type { Field, ObjectDef } from './model.js';

export interface NamedField {
  field: Field;
  /** With `customer.name`: the link that leads there, and the object. */
  link?: Field;
  target?: ObjectDef;
}

/** What `status` or `customer.name` stands for on a record of `def`; undefined when it is no field. */
export function namedField(
  objects: readonly ObjectDef[],
  def: ObjectDef | undefined,
  name: string,
): NamedField | undefined {
  const dot = name.indexOf('.');
  if (dot < 0) {
    const field = def?.fields.find((f) => f.name === name);
    return field && { field };
  }
  const link = def?.fields.find((f) => f.name === name.slice(0, dot) && f.type === 'link');
  const target = link && objects.find((o) => o.name === link.to);
  const field = target?.fields.find((f) => f.name === name.slice(dot + 1));
  return field && { field, link: link!, target: target! };
}

/** Of values kept as `customer.name`, those of the record the name leads to, by their own names. */
export function besideIt(
  values: Readonly<Record<string, unknown>>,
  name: string,
): Record<string, unknown> {
  const dot = name.indexOf('.');
  if (dot < 0) return { ...values };
  const at = name.slice(0, dot + 1);
  return Object.fromEntries(
    Object.entries(values)
      .filter(([k]) => k.startsWith(at))
      .map(([k, v]) => [k.slice(at.length), v]),
  );
}
