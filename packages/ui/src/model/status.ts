// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How many records are where (faz-32/01): the counts of a select field, above a list and as a
 * block of a page. The number of a part is that of the list behind it.
 */
import type { SpecModel } from '@specdesk/spec/browser';
import { label, t } from '../i18n.js';
import { addFilter, filterKey, parseFilters } from './filters.js';
import { isListOp } from '@specdesk/spec/browser';
import type { DataSource } from './source.js';
import { AS, fieldOf, objectDef, type ViewOptions } from './views.js';
import { tonesOf, type StateTone } from './workflow.js';

export interface StripPart {
  /** null: records without a value. */
  value: string | null;
  label: string;
  count: number;
  /** Of all that are counted, in percent. */
  percent: number;
  /** What the value means, and its place among those that mean the same. */
  tone?: StateTone;
  nth?: number;
  /** Its place among the options, where not all of them have a tone. */
  color: number;
  /** The list has only these. */
  chosen?: true;
  /** Where a click leads. */
  href: string;
}

export interface StripModel {
  field: string;
  /** What is counted by: `Status`. */
  label: string;
  total: number;
  parts: StripPart[];
}

const PAGING = new Set(['sort', 'limit', 'offset', AS]);

/** The query with its filters on `field` and its paging taken out. */
function without(query: string, field: string, sorted: boolean): string {
  const own = new Set(
    parseFilters(query)
      // What a record once was narrows the strip; it chooses none of its parts.
      .filter((f) => f.field === field && !isListOp(f.op))
      .map(filterKey),
  );
  const p = new URLSearchParams(query);
  for (const k of [...p.keys()])
    if (own.has(k) || k === 'offset' || (!sorted && PAGING.has(k))) p.delete(k);
  return p.toString();
}

/**
 * Counts by `field` under `fixed` (the view's or the block's own filter) and `query` (what the
 * person asks for). A choice of the field itself does not count: the others stay to be chosen.
 */
export async function loadStrip(
  source: DataSource,
  model: SpecModel,
  object: string,
  field: string,
  o: ViewOptions,
  /** `to`: what stands before the query of a part. */
  at: { fixed?: string | undefined; query?: string; to: string },
): Promise<StripModel> {
  const def = objectDef(model, object);
  const f = fieldOf(def, field, o.lang);
  const options = f.options ?? [];
  const query = at.query ?? '';
  const rows = await source.aggregate(
    object,
    [at.fixed, without(query, field, false), `group=${field}`, 'count'].filter(Boolean).join('&'),
  );
  const counts = new Map(rows.map((r) => [r.key, Number(r.values[0] ?? 0)]));
  const own = parseFilters(query).filter((x) => x.field === field);
  const chosen = (value: string | null): boolean =>
    own.some((x) =>
      value === null
        ? x.op === 'null' && x.value !== 'false'
        : (x.op === 'eq' && x.value === value) ||
          (x.op === 'in' && x.value.split(',').includes(value)),
    );
  const tones = tonesOf(def, f);
  const toned = options.every((x) => tones?.[x.value]);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  const rest = without(query, field, true);
  const seen = new Map<string, number>();
  const part = (value: string | null, name: string, color: number): StripPart => {
    const count = counts.get(value) ?? 0;
    const on = chosen(value);
    const next = on
      ? rest
      : addFilter(
          rest,
          value === null ? { field, op: 'null', value: 'true' } : { field, op: 'eq', value },
        );
    return {
      value,
      label: name,
      count,
      percent: total ? Math.round((100 * count) / total) : 0,
      color,
      ...(on ? { chosen: true as const } : {}),
      href: at.to + next,
    };
  };
  const parts = options.map((x, i): StripPart => {
    const tone = toned ? tones![x.value]! : undefined;
    const nth = tone ? (seen.get(tone) ?? 0) : 0;
    if (tone) seen.set(tone, nth + 1);
    return {
      ...part(x.value, label(x.label, o.lang), i),
      ...(tone ? { tone, ...(nth ? { nth } : {}) } : {}),
    };
  });
  // Records without a value; there are none where it is required.
  parts.push({
    ...part(null, t('dash.none', o.lang), parts.length),
    ...(toned ? { tone: 'neutral' as const, nth: 1 + (seen.get('neutral') ?? 0) } : {}),
  });
  return {
    field,
    label: label(f.label, o.lang),
    total,
    parts: parts.filter((p) => p.count || p.chosen),
  };
}
