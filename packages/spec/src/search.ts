// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ObjectDef } from './model.js';
import type { FieldType } from './schema.js';

/** Field types `q=` can search. */
export const SEARCH_TYPES: readonly FieldType[] = ['text', 'longtext', 'select', 'multiselect'];

/**
 * Columns `q=` searches (faz-16/01): the spec's `search`, else the title field, the record name
 * (when the object has a naming rule) and the short text fields, in that order. The first
 * one ranks the hits (D-186).
 */
export function searchFields(def: ObjectDef): string[] {
  if (def.search) return [...def.search];
  const out: string[] = [];
  const title = def.fields.find((f) => f.name === def.title_field);
  if (title && SEARCH_TYPES.includes(title.type)) out.push(title.name);
  if (def.naming !== undefined) out.push('record_name');
  for (const f of def.fields) if (f.type === 'text' && !out.includes(f.name)) out.push(f.name);
  return out;
}
