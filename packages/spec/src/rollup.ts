// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Fields that count or sum the records that link here (D-279): `count: booking`,
 * `sum: payment.amount`, with `where` for some of them and `via` when they link here more than
 * once. The value is stored, so lists sort and filter by it and formulas read it.
 */
import { exprRefs, parseExpr, workedText, ExprError } from './expr.js';
import { filterTerms } from './filter.js';
import type { ParsedField } from './load-fields.js';
import type { Field, ObjectDef, SpecModel } from './model.js';

export interface Rollup {
  /** The object whose records are counted. */
  object: string;
  /** Its link field that leads here. */
  link: string;
  /** The field that is summed; records are counted when absent. */
  field?: string;
  /** Only the records that meet this filter. */
  where?: string;
}

interface RollupInput {
  type: string;
  count?: string;
  sum?: string;
  via?: string;
  where?: string;
  computed?: string;
  fetch?: string;
}

export const rollupInput = (f: ParsedField): RollupInput => f.def as unknown as RollupInput;
export const isRollup = (f: ParsedField): boolean =>
  rollupInput(f).count !== undefined || rollupInput(f).sum !== undefined;

/** `count(booking.session?status=confirmed)`: for people, and to see that the rule changed. */
export const rollupText = (r: Rollup): string =>
  `${r.field === undefined ? 'count' : 'sum'}(${r.object}.${r.link}${r.field === undefined ? '' : ` ${r.field}`}${r.where === undefined ? '' : `?${r.where}`})`;

/** The object, the summed field and the links that lead to `self`, as far as they are there. */
export function rollupParts(f: ParsedField, self: string, at: (object: string) => ParsedField[]) {
  const d = rollupInput(f);
  const [object = '', field] = (d.sum ?? d.count ?? '').split('.');
  const fields = at(object);
  const links = fields.filter((x) => x.def.type === 'link' && x.def.to === self).map((x) => x.name);
  const link = d.via ?? (links.length === 1 ? links[0] : undefined);
  return { object, field, fields, links, link };
}

/** The count a field is or, as a formula, reads. */
export const countBehind = (fields: readonly ParsedField[], name: string): string | undefined =>
  behind(fields, name, isRollup);

/** The field that meets `is`: the named one, or one its formula reads. */
export function behind(
  fields: readonly ParsedField[],
  name: string,
  is: (f: ParsedField) => boolean,
  seen = new Set<string>(),
): string | undefined {
  const f = fields.find((x) => x.name === name);
  if (!f || seen.has(name)) return undefined;
  seen.add(name);
  if (is(f)) return name;
  const text = rollupInput(f).computed ?? workedText(f);
  if (text === undefined) return undefined;
  try {
    for (const r of exprRefs(parseExpr(text))) {
      const hit = behind(fields, r, is, seen);
      if (hit) return hit;
    }
  } catch (e) {
    if (!(e instanceof ExprError)) throw e; // told at the formula
  }
  return undefined;
}

/** The counts of one object over one link of another. */
export interface RollupGroup {
  parent: ObjectDef;
  link: string;
  fields: (Field & { rollup: Rollup })[];
  /** Fields of the counted record a change of which changes a count. */
  reads: string[];
}

const cache = new WeakMap<SpecModel, Map<string, RollupGroup[]>>();

/** What a change of a record of `object` may change elsewhere. */
export function rollupsOver(model: SpecModel, object: string): RollupGroup[] {
  let all = cache.get(model);
  if (!all) {
    all = new Map();
    for (const parent of model.objects)
      for (const f of rollupsOf(parent)) {
        const list = all.get(f.rollup.object) ?? [];
        all.set(f.rollup.object, list);
        let g = list.find((x) => x.parent === parent && x.link === f.rollup.link);
        if (!g) list.push((g = { parent, link: f.rollup.link, fields: [], reads: [] }));
        g.fields.push(f);
        const reads = filterTerms(f.rollup.where ?? '').flatMap((t) =>
          t.key === undefined ? [] : [t.field],
        );
        g.reads.push(...reads, ...(f.rollup.field === undefined ? [] : [f.rollup.field]));
      }
    for (const list of all.values())
      list.sort((a, b) =>
        a.parent.name < b.parent.name ? -1 : a.parent.name > b.parent.name ? 1 : 0,
      );
    cache.set(model, all);
  }
  return all.get(object) ?? [];
}

/** The fields of an object that count or sum other records. */
export const rollupsOf = (def: ObjectDef): (Field & { rollup: Rollup })[] =>
  def.fields.filter((f): f is Field & { rollup: Rollup } => f.rollup !== undefined);
