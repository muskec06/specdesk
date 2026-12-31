// SPDX-License-Identifier: AGPL-3.0-or-later
/** A saved query after its fields or options went from the spec (D-394). */
import { parseGroupBy, type FilterContext, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { parseQuery } from './query.js';
import { reportDef } from './report.js';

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
/** More values than this stay or go together: nobody picks so many by hand. */
const ONE_BY_ONE = 500;

/** Read with the whole spec: what a person may not see stays a refusal, not something that went. */
export function fitQuery(
  model: SpecModel,
  object: string,
  query: string,
  ctx: FilterContext = {},
  /** Of a report: it filters by the rows of tables too (`lines.qty`). */
  report = false,
): Fitted {
  const plain = model.objects.find((o) => o.name === object);
  const def: ObjectDef | undefined = plain && report ? reportDef(plain) : plain;
  const all = [...new URLSearchParams(query)];
  if (!def) return { query, gone: [] };
  const reads = (key: string, value: string) =>
    !Array.isArray(parseQuery(def, new URLSearchParams([[key, value]]), ctx, model.objects));
  // A list looks for the field of its groups only when it loads them.
  const fits = (key: string, value: string) =>
    reads(key, value) && (key !== '_group' || reads(`${parseGroupBy(value).field}[null]`, 'true'));
  if (all.every(([k, v]) => fits(k, v))) return { query, gone: [] };
  const out = new URLSearchParams();
  const gone: string[] = [];
  for (const [key, value] of all) {
    const each = SEVERAL.test(key) ? value.split(',') : [];
    const parts = each.length && each.length <= ONE_BY_ONE ? each : [value];
    const kept = parts.filter((v) => fits(key, v));
    if (kept.length) out.append(key, kept.join(','));
    const lost = parts.filter((v) => !kept.includes(v));
    if (lost.length && !HARMLESS.has(key)) gone.push(`${key}=${lost.join(',')}`);
  }
  return { query: out.toString(), gone };
}
