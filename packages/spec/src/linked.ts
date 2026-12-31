// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Values of linked records by path (`trainer.user`, `session.course.price`): what `fetch` copies
 * and row rules compare, over one or two links (D-278).
 */
import { filterField, filterTerms, type FilterField } from './filter.js';
import type { ParsedField } from './load-fields.js';
import type { ObjectDef } from './model.js';

/** A path of a row rule, resolved by the loader so that a rule needs only its object. */
export interface LinkedField extends FilterField {
  app: string;
  /** The objects on the way; the last one has the field. */
  links: string[];
}

export interface Walk<F> {
  /** The links on the way with the objects they lead to. */
  hops: { name: string; to: string }[];
  field?: F;
  /** The part that is not there, or no link; `object` is absent on the record itself. */
  miss?: { name: string; object?: string; link: boolean };
}

/** Follows a path; `get` finds a field of an object, or of the record itself. */
export function walkPath<F>(
  path: string,
  get: (object: string | undefined, name: string) => F | undefined,
  linkOf: (field: F) => string | undefined,
): Walk<F> {
  const parts = path.split('.');
  const last = parts.pop()!;
  const hops: Walk<F>['hops'] = [];
  let object: string | undefined;
  const miss = (name: string, link: boolean): Walk<F> => ({
    hops,
    miss: { name, ...(object === undefined ? {} : { object }), link },
  });
  for (const name of parts) {
    const f = get(object, name);
    const to = f && linkOf(f);
    if (to === undefined) return miss(name, true);
    hops.push({ name, to });
    object = to;
  }
  const field = get(object, last);
  return field ? { hops, field } : miss(last, false);
}

/** Follows a path over the fields of the files (`at`: those of an object, or of the record). */
export const walkFields = (
  path: string,
  at: (object: string | undefined) => readonly ParsedField[],
): Walk<ParsedField> =>
  walkPath(
    path,
    (object, name) => at(object).find((x) => x.name === name),
    (f) => (f.def.type === 'link' ? f.def.to : undefined),
  );

/** The paths the `where` rules of an object name, resolved; undefined without any. */
export function linkedFields(
  def: ObjectDef,
  objects: readonly ObjectDef[],
  app: string,
): Record<string, LinkedField> | undefined {
  const out: Record<string, LinkedField> = {};
  for (const p of Object.values(def.permissions))
    for (const t of filterTerms(p.where ?? '')) {
      if (t.key === undefined || !t.field.includes('.') || out[t.field]) continue;
      const w = walkPath(
        t.field,
        (object, name) => {
          const o = object === undefined ? def : objects.find((x) => x.name === object);
          return o && filterField(o, name);
        },
        (f) => (f.type === 'link' ? f.to : undefined),
      );
      if (w.field) out[t.field] = { ...w.field, app, links: w.hops.map((h) => h.to) };
    }
  return Object.keys(out).length ? out : undefined;
}
