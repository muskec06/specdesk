// SPDX-License-Identifier: AGPL-3.0-or-later
/** A saved query after its fields or options went from the spec (D-394). */
import type { FilterContext, ObjectDef, SpecModel } from '@specdesk/spec';
import { parseQuery } from './query.js';

export interface Fitted {
  /** The query with what the app still knows. */
  query: string;
  /** Conditions left out, as `state=open`: without them it finds more. */
  gone: string[];
}

/** Values that may be several: one that went leaves the others. */
const SEVERAL = /^(sort|_totals|.*\[(in|has|was|never)\])$/;
/** Order and totals: without them the same records are found. */
const HARMLESS = new Set(['sort', '_totals', '_group']);

/** Read with the whole spec: what a person may not see stays a refusal, not something that went. */
export function fitQuery(
  model: SpecModel,
  object: string,
  query: string,
  ctx: FilterContext = {},
): Fitted {
  const def: ObjectDef | undefined = model.objects.find((o) => o.name === object);
  const all = [...new URLSearchParams(query)];
  if (!def) return { query, gone: [] };
  const fits = (key: string, value: string) =>
    !Array.isArray(parseQuery(def, new URLSearchParams([[key, value]]), ctx, model.objects));
  if (all.every(([k, v]) => fits(k, v))) return { query, gone: [] };
  const out = new URLSearchParams();
  const gone: string[] = [];
  for (const [key, value] of all) {
    const parts = SEVERAL.test(key) ? value.split(',') : [value];
    const kept = parts.filter((v) => fits(key, v));
    if (kept.length) out.append(key, kept.join(','));
    const lost = parts.filter((v) => !kept.includes(v));
    if (lost.length && !HARMLESS.has(key)) gone.push(`${key}=${lost.join(',')}`);
  }
  return { query: out.toString(), gone };
}
