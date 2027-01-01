// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Values of linked records by path (`trainer.user`, `session.course.price`): what `fetch` copies
 * and row rules compare, over one or two links (D-278).
 */
import { filterField, ruleTerms, type FilterField } from './filter.js';
import type { ParsedField } from './load-fields.js';
import type { ObjectDef } from './model.js';

/** A path of a row rule, resolved by the loader so that a rule needs only its object. */
export interface LinkedField extends FilterField {
  app: string;
  /**
   * The objects on the way to the one with `rows` (`tour.tour_guide.guide.user`, faz-46/02): the
   * first one is where the link of the record leads; absent when its own rows are asked.
   */
  via?: string[];
  /** The objects on the way, after the rows; the last one has the field. */
  links: string[];
  /**
   * The path starts in a table, or in the records that belong to this one (`line.translator.user`):
   * one row of `table` whose `by` is the record (or the last of `via`) is enough (faz-45/03).
   */
  rows?: { table: string; by: string; parts?: { of: string; amend?: true } };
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

/** How a rule finds its way: a place `P` has the fields of an object or of the rows of a table. */
export interface RuleWays<P, F> {
  field: (at: P, name: string) => F | undefined;
  /** The object a link leads to. */
  to: (field: F) => string | undefined;
  object: (name: string) => P | undefined;
  /** The rows of a table of the place, or of the records that belong to it. */
  rows: (at: P, name: string) => P | undefined;
}

export interface RuleWalk<P, F> {
  /** The objects the links lead to. */
  hops: string[];
  /** The rows on the way, after `after` links. */
  rows?: { name: string; of: P; after: number };
  /** The fields on the way and the last one: who is limited by the rule learns of all of them. */
  passed: F[];
  field?: F;
  /** The part that leads nowhere: not there, no link, or `again`, rows of rows. */
  miss?: { name: string; at: P | undefined; object?: string; link: boolean; again?: true };
}

/** Follows the path of a row rule: links, and on the way once the rows of a record. */
export function walkRule<P, F>(path: string, start: P, ways: RuleWays<P, F>): RuleWalk<P, F> {
  const parts = path.split('.');
  const last = parts.pop()!;
  const out: RuleWalk<P, F> = { hops: [], passed: [] };
  let at: P | undefined = start;
  let object: string | undefined;
  const miss = (name: string, more: { link: boolean; again?: true }): RuleWalk<P, F> => ({
    ...out,
    miss: { name, at, ...(object === undefined ? {} : { object }), ...more },
  });
  for (const name of parts) {
    const f = at && ways.field(at, name);
    const to = f && ways.to(f);
    if (f) out.passed.push(f);
    if (to !== undefined) {
      out.hops.push(to);
      object = to;
      at = ways.object(to);
      continue;
    }
    const rows = at && ways.rows(at, name);
    if (!at || !rows || out.rows)
      return miss(name, { link: true, ...(rows ? { again: true } : {}) });
    out.rows = { name, of: at, after: out.hops.length };
    at = rows;
    object = undefined;
  }
  const field = at && ways.field(at, last);
  if (!field) return miss(last, { link: false });
  out.passed.push(field);
  return { ...out, field };
}

/** Links a rule may go over, and parts of a path that also asks rows. */
const RULE_LINKS = 2;
const RULE_PARTS = 4;

/** Why the path of a rule is longer than one may be, if so. */
export function ruleTooFar(path: string, rows: boolean): string | undefined {
  const parts = path.split('.').length;
  if (rows ? parts <= RULE_PARTS : parts <= RULE_LINKS + 1) return undefined;
  return rows
    ? `'${path}' goes too far: ${parts - 1} steps before its field, at most ${RULE_PARTS - 1}`
    : `'${path}' goes over ${parts - 1} links, at most ${RULE_LINKS}`;
}

/** A table of the object, or an object whose records belong to its own, as rows to ask. */
function rowsAt(
  def: ObjectDef,
  objects: readonly ObjectDef[],
  name: string,
): { of: ObjectDef; rows: NonNullable<LinkedField['rows']> } | undefined {
  const f = def.fields.find((x) => x.name === name);
  if (f)
    return f.type === 'table'
      ? {
          of: { ...def, fields: f.fields ?? [] },
          rows: { table: `${def.name}__${name}`, by: 'parent_id' },
        }
      : undefined;
  const part = objects.find((o) => o.name === name);
  const by = part?.fields.find((x) => x.belongs && x.to === def.name);
  return (
    part &&
    by && {
      of: part,
      rows: {
        table: name,
        by: by.name,
        parts: { of: def.name, ...(part.workflow?.amend ? { amend: true as const } : {}) },
      },
    }
  );
}

/** The paths the `where` rules of an object name, resolved; undefined without any. */
export function linkedFields(
  def: ObjectDef,
  objects: readonly ObjectDef[],
  app: string,
): Record<string, LinkedField> | undefined {
  const out: Record<string, LinkedField> = {};
  const ways: RuleWays<ObjectDef, FilterField> = {
    field: (at, name) => filterField(at, name),
    to: (f) => (f.type === 'link' ? f.to : undefined),
    object: (name) => objects.find((x) => x.name === name),
    rows: (at, name) => rowsAt(at, objects, name)?.of,
  };
  for (const p of Object.values(def.permissions))
    for (const t of ruleTerms(p.where ?? '')) {
      if (t.key === undefined || !t.field.includes('.') || out[t.field]) continue;
      const { field, hops, rows } = walkRule(t.field, def, ways);
      if (!field) continue;
      const after = rows?.after ?? 0;
      out[t.field] = {
        ...field,
        app,
        ...(after ? { via: hops.slice(0, after) } : {}),
        links: hops.slice(after),
        ...(rows ? { rows: rowsAt(rows.of, objects, rows.name)!.rows } : {}),
      };
    }
  return Object.keys(out).length ? out : undefined;
}
