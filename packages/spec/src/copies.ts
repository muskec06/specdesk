// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Copies that follow (D-284): a field with `fetch: session.course.name` and `live: true` holds
 * what the linked record says now. Without `live` a copy stays as it was, as a price must.
 */
import { walkFields, walkPath } from './linked.js';
import type { ParsedField, ParsedObject } from './load-fields.js';
import type { Field, ObjectDef, SpecModel } from './model.js';
import { behind, isRollup, rollupInput } from './rollup.js';

export interface LiveCopy {
  field: Field;
  /** The links on the way (one or two) with the objects they lead to. */
  links: { name: string; to: string }[];
  /** The field of the last object that is copied. */
  from: string;
}

/** What a change of one object may change on the copying records of another. */
export interface CopyGroup {
  def: ObjectDef;
  items: {
    copy: LiveCopy;
    /** How many links stand before the changed object, counted from the copying record. */
    hop: 1 | 2;
    /** The field of the changed object the copy reads: the value, or the next link. */
    reads: string;
  }[];
}

const cache = new WeakMap<
  SpecModel,
  { own: Map<string, LiveCopy[]>; over: Map<string, CopyGroup[]> }
>();

function copiesIn(model: SpecModel) {
  let all = cache.get(model);
  if (all) return all;
  all = { own: new Map(), over: new Map() };
  for (const def of model.objects)
    for (const field of def.fields) {
      if (!field.live || field.fetch === undefined) continue;
      const { hops } = walkPath(
        field.fetch,
        (object, name) =>
          (object === undefined ? def : model.objects.find((o) => o.name === object))?.fields.find(
            (f) => f.name === name,
          ),
        (f) => f.to,
      );
      const copy: LiveCopy = { field, links: hops, from: field.fetch.split('.').at(-1)! };
      all.own.set(def.name, [...(all.own.get(def.name) ?? []), copy]);
      hops.forEach(({ to }, i) => {
        const list = all!.over.get(to) ?? [];
        all!.over.set(to, list);
        let g = list.find((x) => x.def === def);
        if (!g) list.push((g = { def, items: [] }));
        const reads = hops[i + 1]?.name ?? copy.from;
        g.items.push({ copy, hop: i === 0 ? 1 : 2, reads });
      });
    }
  cache.set(model, all);
  return all;
}

/** The copies of an object that follow their source. */
export const liveCopies = (model: SpecModel, object: string): LiveCopy[] =>
  copiesIn(model).own.get(object) ?? [];

/** What a change of a record of `object` may change elsewhere. */
export const copiesOver = (model: SpecModel, object: string): CopyGroup[] =>
  copiesIn(model).over.get(object) ?? [];

/** Whether a copy can hold every value of the source as it is. */
function fits(from: ParsedField, to: ParsedField): boolean {
  const a = from.def as { type: string; to?: string; options?: unknown[] };
  const b = to.def as typeof a;
  const values = (d: typeof a) =>
    (d.options ?? []).map((o) => (typeof o === 'string' ? o : (o as { value: string }).value));
  if (b.type === 'select' || b.type === 'multiselect')
    return a.type === b.type && values(a).every((v) => values(b).includes(v));
  if (b.type === 'link') return a.type === 'link' && a.to === b.to;
  if (b.type === 'text' || b.type === 'longtext')
    return ['text', 'longtext', 'select'].includes(a.type);
  return a.type === b.type || (b.type === 'decimal' && a.type === 'int');
}

/** Keys that say something about a value somebody gives; the source has them for a copy. */
const NOT_WITH_LIVE = [
  'required',
  'default',
  'unique',
  'pattern',
  'write',
  'filter',
  'min',
  'max',
  'gt',
  'lt',
  'max_length',
  'format',
];

/** SD057: what `live: true` cannot go with. The path itself is SD045. */
export function checkLiveCopies(o: ParsedObject, byName: Map<string, ParsedObject>): void {
  const currency = o.def.currency?.field;
  for (const f of [...o.fields, ...o.fields.flatMap((x) => x.children)]) {
    const d = f.def as Record<string, unknown>;
    if (d['live'] !== true) continue;
    const bad = (key: string, msg: string, hint?: string) =>
      (f.src ?? o.src).diag('SD057', [...f.path, key], msg, { hint });
    if (d['fetch'] === undefined) {
      bad('live', `'${f.name}' copies nothing`, 'fetch: <link>.<field> says what it follows');
      continue;
    }
    if (!o.fields.includes(f)) {
      bad(
        'live',
        'a table row keeps what it copied',
        'leave live out, or put the field on the record',
      );
      continue;
    }
    for (const k of NOT_WITH_LIVE)
      // `percent` says how it reads, not what fits.
      if (d[k] !== undefined && d[k] !== false && d[k] !== 'percent')
        bad(k, `'${f.name}' always says what its source says`, `remove ${k}`);
    if (f.name === currency)
      bad('live', `'${f.name}' says what the amounts of the record are in`, 'leave live out');
    if (o.def.workflow?.field === f.name)
      bad('live', `'${f.name}' is the state of the workflow`, 'leave live out');
    const at = (object: string | undefined) =>
      object === undefined ? o.fields : (byName.get(object)?.fields ?? []);
    const path = String(d['fetch']);
    const { hops, field: from, miss } = walkFields(path, at);
    if (miss?.object === 'user') {
      bad('fetch', 'people have no fields to copy', 'link to an object that has their names');
      continue;
    }
    if (!from) continue; // SD045
    const source = `${hops.at(-1)!.to}.${from.name}`;
    // One step only: a copy of a copy, or of a count, would have to go on and on.
    const moved = (x: ParsedField) => isRollup(x) || (x.def as { live?: boolean }).live === true;
    const names = path.split('.');
    const follows = names
      .map((name, i) => {
        const object = i === 0 ? undefined : hops[i - 1]!.to;
        const hit = behind(at(object), name, moved);
        return hit === undefined ? undefined : { object, hit };
      })
      .find((x) => x !== undefined);
    if (follows) {
      const { object, hit } = follows;
      const x = at(object).find((y) => y.name === hit)!;
      const label = object === undefined ? `'${hit}'` : `${object}.${hit}`;
      if (isRollup(x)) bad('fetch', `${label} is a count: it changes with other records`);
      else {
        const on = (rollupInput(x).fetch ?? '').split('.');
        const whole = [...hops.slice(0, object === undefined ? 0 : 1).map((h) => h.name), ...on];
        bad(
          'fetch',
          `${label} follows another record itself`,
          object !== undefined && names.length === 2 && whole.length <= 3 && hit === from.name
            ? `go to where it stands: fetch: ${whole.join('.')}`
            : 'copy from where the value stands, over two links at most',
        );
      }
      continue;
    }
    if (!fits(from, f)) {
      const type = (x: ParsedField) => x.def.type;
      bad(
        'fetch',
        type(from) === type(f)
          ? `'${f.name}' cannot hold every value of ${source}`
          : `${source} is ${type(from)}, '${f.name}' is ${type(f)}`,
        type(f) === 'select' ? 'give it the same options, or make it text' : 'use the same type',
      );
    }
    const mixed = (x: ParsedObject, y: ParsedField) =>
      y.def.type === 'money' && y.def.currency !== 'app' && x.def.currency !== undefined;
    const target = byName.get(hops.at(-1)!.to);
    if (target && (mixed(o, f) || mixed(target, from)))
      bad(
        'live',
        `'${f.name}' may be in another currency than its source`,
        'leave live out, or keep both in one currency (currency: app)',
      );
  }
}
