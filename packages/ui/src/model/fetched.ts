// SPDX-License-Identifier: AGPL-3.0-or-later
/** Values that come from a linked record, known before the save (faz-47/02c). */
import type { Field, SpecModel } from '@specdesk/spec/browser';
import type { DataSource } from './source.js';

/** A value to read from another record; `known`: what stands here, if that one cannot be read. */
export interface Fetched {
  to: string;
  id: string;
  path: string[];
  known: unknown;
}

const made = new WeakSet<object>();
export const isFetched = (v: unknown): v is Fetched =>
  typeof v === 'object' && v !== null && made.has(v);

const empty = (v: unknown) => v === null || v === undefined || v === '';

/**
 * What a filter's `{field}` stands for in a record with the values `get`: the value, or where it
 * comes from when the field copies one the record does not have yet. `name` may be `<link>.<field>`.
 */
export function refValue(
  fields: readonly Field[],
  name: string,
  get: (name: string) => unknown,
): unknown {
  const f = fields.find((x) => x.name === name);
  const path = name.includes('.') ? name : f?.fetch;
  const known = f ? get(name) : undefined;
  if (path === undefined || (f && !f.live && !empty(known))) return f ? known : get(name);
  const [linkName = '', ...rest] = path.split('.');
  const link = fields.find((x) => x.name === linkName);
  const id = link && get(linkName);
  if (!link?.to) return known;
  // Nothing is linked: there is nothing to go by.
  if (typeof id !== 'string' || !id) return undefined;
  const v: Fetched = { to: link.to, id, path: rest, known };
  made.add(v);
  return v;
}

/** The value at the end of `path` (links, then a field) from a record on. */
export async function linkedValue(
  source: DataSource,
  model: SpecModel,
  to: string,
  id: string,
  path: readonly string[],
): Promise<unknown> {
  const [name = '', ...rest] = path;
  const v = (await source.get(to, id))?.[name];
  if (!rest.length) return v;
  const next = model.objects.find((o) => o.name === to)?.fields.find((f) => f.name === name)?.to;
  return next && typeof v === 'string' ? linkedValue(source, model, next, v, rest) : undefined;
}
