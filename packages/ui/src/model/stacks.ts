// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the bars and areas of a chart are made of (faz-31/06a, D-307). Only a page with such a chart
 * loads this file. The server has already put the small parts together (`rest`).
 */
import type { Block, SpecModel } from '@specdesk/spec/browser';
import { label, t } from '../i18n.js';
import type { ChartModel, ChartPoint } from './dashboard-models.js';
import { tonesOf } from './workflow.js';
import type { AggregateRow, DataSource } from './source.js';
import { fieldAt, fmtOf, groupText, loadTitles, objectDef, type ViewOptions } from './views.js';

/** Bars side by side stay readable up to this many. */
const BESIDE = 4;

const number = (r: AggregateRow) => Number(r.values[0] ?? 0);
/** Sums of cents without the dust of floating numbers. */
const exact = (n: number) => String(Number(n.toFixed(6)));
/** Two parts can have no value of their own: records without one, and the small parts together. */
const partOf = (r: AggregateRow) => (r.rest ? 'rest' : r.stack == null ? 'none' : `=${r.stack}`);

/** `others` are all groups after the first ones; `none` the records without a value. */
const groupOf = (r: { key: string | null; others?: true; rest?: true }, others = r.others) =>
  others ? 'others' : r.key === null ? 'none' : `=${r.key}`;

/** One row per group again: all its parts together. */
export function folded(rows: readonly AggregateRow[]): AggregateRow[] {
  const sums = new Map<string, { row: AggregateRow; sum: number }>();
  for (const r of rows) {
    const id = groupOf(r);
    const known = sums.get(id);
    sums.set(id, { row: known?.row ?? r, sum: (known?.sum ?? 0) + number(r) });
  }
  return [...sums.values()].map(({ row, sum }) => ({
    key: row.key,
    ...(row.others ? { others: true as const } : {}),
    values: [exact(sum)],
  }));
}

/** The largest parts and one for the others, when there are more than `most`. */
function fewer(rows: readonly AggregateRow[], most: number): readonly AggregateRow[] {
  const sums = new Map<string, number>();
  for (const r of rows) sums.set(partOf(r), (sums.get(partOf(r)) ?? 0) + number(r));
  if (sums.size <= most) return rows;
  const kept = new Set(
    [...sums]
      .filter(([id]) => id !== 'rest')
      .sort(([, x], [, y]) => y - x)
      .slice(0, most - 1)
      .map(([id]) => id),
  );
  const out: AggregateRow[] = [];
  const others = new Map<string, number>();
  for (const r of rows)
    if (kept.has(partOf(r))) out.push(r);
    else {
      const at = others.get(groupOf(r));
      if (at === undefined) others.set(groupOf(r), out.push({ ...r, stack: null, rest: true }) - 1);
      else out[at] = { ...out[at]!, values: [exact(number(out[at]!) + number(r))] };
    }
  return out;
}

/** The chart with its parts, named and in one order for all groups. */
export async function withParts(
  source: DataSource,
  model: SpecModel,
  b: Extract<Block, { kind: 'chart' }>,
  o: ViewOptions,
  chart: ChartModel,
  counted: readonly AggregateRow[],
  text: (value: string) => string,
): Promise<ChartModel> {
  const def = objectDef(model, b.object);
  const field = fieldAt(model, def, (b.stack ?? b.beside)!, o.lang);
  const rows = b.beside ? fewer(counted, BESIDE) : counted;
  const all = new Map<string, { key: string | null; rest: boolean; sum: number }>();
  const at = new Map<string, number>();
  for (const r of rows) {
    const id = partOf(r);
    const p = all.get(id) ?? { key: r.stack ?? null, rest: r.rest === true, sum: 0 };
    p.sum += number(r);
    all.set(id, p);
    at.set(`${groupOf(r)}\n${id}`, number(r));
  }
  const options = field.options?.map((x) => x.value);
  // The order of the choices, else the largest first; without a value and the others at the end.
  const place = (p: { key: string | null; rest: boolean; sum: number }) =>
    p.rest ? 2 : p.key === null ? 1 : 0;
  const ids = [...all].sort(
    ([, x], [, y]) =>
      place(x) - place(y) ||
      (options && x.key !== null
        ? options.indexOf(x.key) - options.indexOf(y.key!)
        : y.sum - x.sum),
  );
  const keys = ids.flatMap(([, p]) => (p.key === null ? [] : [p.key]));
  const titles = await loadTitles(
    source,
    model,
    new Map(
      field.type === 'link' && field.to && field.to !== 'user' ? [[field.to, new Set(keys)]] : [],
    ),
  );
  const fmt = fmtOf(model, o, titles);
  const tones = tonesOf(def, field);
  // Three shades of a tone can be told apart; with more the parts that are shown share them out.
  const shades = new Map<string, number>();
  const used = new Map<string, number>();
  for (const x of tones ? (options ?? []) : []) {
    const tone = tones![x];
    if (!tone) continue;
    shades.set(x, used.get(tone) ?? 0);
    used.set(tone, (used.get(tone) ?? 0) + 1);
  }
  const fixed = [...used.values()].every((n) => n <= 3);
  const parts = ids.map(([id, p], i) => {
    const option = options && options.length <= 8 && p.key !== null ? options.indexOf(p.key) : i;
    return {
      id,
      label: p.rest ? t('chart.others', o.lang) : groupText(field, p.key, undefined, fmt, o.lang),
      ...(place(p) ? { plain: p.rest ? ('rest' as const) : ('none' as const) } : { color: option }),
      ...(p.key !== null && tones?.[p.key]
        ? { tone: tones[p.key]!, ...(fixed ? { nth: shades.get(p.key)! } : {}) }
        : {}),
    };
  });
  const points = chart.points.map((point): ChartPoint => {
    const own = parts.map((p) => {
      const value = at.get(`${groupOf(point, point.rest)}\n${p.id}`);
      return value === undefined ? undefined : { value, text: text(exact(value)) };
    });
    return {
      ...point,
      parts: own,
      detail: own.flatMap((p, i) => (p ? `${parts[i]!.label} ${p.text}` : [])).join(', '),
    };
  });
  return {
    ...chart,
    points,
    stack: { label: label(field.label, o.lang), parts, ...(b.beside ? { beside: true } : {}) },
  };
}
