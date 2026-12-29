// SPDX-License-Identifier: AGPL-3.0-or-later
/** Fields of linked records in views and forms, by path: `course.name`, `session.course.name` (D-285). */
import { walkPath } from './linked.js';
import type { FilterField } from './filter.js';
import type { DateUnit, Field, ObjectDef } from './model.js';
import { optionTones } from './tone.js';

/** Links a view, report or query may go over (D-285). */
export const FAR_LINKS = 2;

/** Whether a path somebody asks for is longer than that: each link is one more join or read. */
export const tooFar = (path: string): boolean => path.split('.').length > FAR_LINKS + 1;

export interface FarField {
  /** The field as the view shows it: named by its path, with a label that says what it is. */
  field: Field;
  /** The links on the way with the objects they lead to. */
  links: { name: string; to: string }[];
}

/**
 * The field a path leads to; undefined for a field of the record itself, of a child table, or
 * one that is not there (or, in a model made for some roles, not theirs).
 */
export function farField(
  objects: readonly ObjectDef[],
  def: ObjectDef,
  path: string,
): FarField | undefined {
  if (!path.includes('.')) return undefined;
  const object = (name: string | undefined) =>
    name === undefined ? def : objects.find((o) => o.name === name);
  const { hops, field } = walkPath(
    path,
    (o, name) => object(o)?.fields.find((f) => f.name === name),
    (f) => (f.type === 'link' ? f.to : undefined),
  );
  if (!field || !hops.length) return undefined;
  const target = object(hops.at(-1)!.to)!;
  const before = object(hops.at(-2)?.to);
  const link = before?.fields.find((f) => f.name === hops.at(-1)!.name);
  // The name of a course is "Course" here, not "Name"; any other field says itself.
  const label = field.name === target.title_field && link ? link.label : field.label;
  const way = path.slice(0, path.lastIndexOf('.'));
  // A component of the field needs the record it is on; the colours of its states go along.
  const plain = { ...field };
  delete plain.widget;
  const tones = field.options && optionTones(field, target.workflow);
  return {
    field: {
      ...plain,
      ...(tones
        ? {
            options: field.options!.map((x) => {
              const tone = tones[x.value];
              return tone ? { ...x, tone } : x;
            }),
          }
        : {}),
      name: path,
      label,
      ...(field.currency_field ? { currency_field: `${way}.${field.currency_field}` } : {}),
    },
    links: hops,
  };
}

/** A field of the record, or one it leads to over links. */
export const nearOrFar = (
  objects: readonly ObjectDef[],
  def: ObjectDef,
  path: string,
): Field | undefined =>
  def.fields.find((f) => f.name === path) ?? farField(objects, def, path)?.field;

/**
 * The field a filter asks for over one link (`machine.hall=north`, D-355); undefined for any other
 * path. `objects` are those of the model as the caller sees it.
 */
export function linkFilterField(
  objects: readonly ObjectDef[],
  def: ObjectDef,
  path: string,
): (FilterField & { link: string; object: string }) | undefined {
  const far = path.split('.').length === 2 ? farField(objects, def, path) : undefined;
  if (!far || far.field.type === 'table' || far.field.type === 'attachment') return undefined;
  const { type, options, to } = far.field;
  const { name, to: object } = far.links[0]!;
  return { type, options: options?.map((o) => o.value), to, link: name, object };
}

/** `-starts_at:month` in its parts: the field, the unit of a date, and the last group first. */
export function parseGroupBy(text: string): { field: string; by?: DateUnit; desc?: true } {
  const [name = '', by] = text.replace(/^-/, '').split(':');
  return {
    field: name,
    ...(by === undefined ? {} : { by: by as DateUnit }),
    ...(text.startsWith('-') ? { desc: true } : {}),
  };
}

type Doc = Readonly<Record<string, unknown>>;

/**
 * Copies of the records with the values behind `paths`, under their paths. `lookup` reads as the
 * caller: of a linked record it does not give, there is no value.
 */
export async function fillFar<T extends Doc>(
  objects: readonly ObjectDef[],
  def: ObjectDef,
  docs: readonly T[],
  paths: readonly string[],
  lookup: (object: string, ids: string[]) => Promise<readonly Doc[]>,
): Promise<T[]> {
  const far = paths.flatMap((p) => farField(objects, def, p) ?? []);
  if (!far.length || !docs.length) return [...docs];
  const out = docs.map((d): Record<string, unknown> => ({ ...d }));
  /** The records at the end of a way of links, per record; each way is read once. */
  const ways = new Map<string, Promise<(Doc | undefined)[]>>();
  const at = (links: FarField['links']): Promise<(Doc | undefined)[]> => {
    const key = links.map((l) => l.name).join('.');
    const known = ways.get(key);
    if (known) return known;
    const read = (async () => {
      const last = links.at(-1)!;
      const from = links.length > 1 ? await at(links.slice(0, -1)) : docs;
      const ids = from.map((d) => d?.[last.name]);
      const all = [...new Set(ids.filter((x): x is string => typeof x === 'string'))];
      const found = new Map<unknown, Doc>();
      for (let i = 0; i < all.length; i += LOOKUP)
        for (const d of await lookup(last.to, all.slice(i, i + LOOKUP))) found.set(d['id'], d);
      return ids.map((id) => found.get(id));
    })();
    ways.set(key, read);
    return read;
  };
  await Promise.all(
    far.map(async ({ field, links }) => {
      const ends = await at(links);
      for (const path of [field.name, field.currency_field])
        if (path !== undefined) {
          const name = path.slice(path.lastIndexOf('.') + 1);
          ends.forEach((d, i) => (out[i]![path] = d?.[name] ?? null));
        }
    }),
  );
  return out as T[];
}
/** The most records one lookup gives. */
const LOOKUP = 500;
