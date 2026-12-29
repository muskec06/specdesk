// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Marks on a number (D-298): limits that say what it means, and a small bar. The worst limit
 * that holds wins. Pure, safe for the browser.
 */
export const MARK_TONES = ['danger', 'warning', 'success'] as const;
export type MarkTone = (typeof MARK_TONES)[number];

/** `danger: '>1000'`; `bar`: how much of the largest number in its column. */
export type Marks = Partial<Record<MarkTone, string>> & {
  bar?: true;
  /** `20%`: a warning that far from the median of the numbers beside it; reports only (D-338). */
  below_peers?: string;
  above_peers?: string;
};

/** Before a marked number, so that color never says it alone. */
export const MARK_SIGNS: Record<MarkTone, string> = { danger: '!!', warning: '!', success: '✓' };

export interface Limit {
  /** Values above it, else below it. */
  above: boolean;
  /** The number itself is in too. */
  equal: boolean;
  n: number;
}

export const LIMIT = /^([<>])(=?) ?(-?\d{1,15}(?:\.\d{1,6})?)$/;

export function parseLimit(text: string): Limit | undefined {
  const m = LIMIT.exec(text.trim());
  return m ? { above: m[1] === '>', equal: m[2] === '=', n: Number(m[3]) } : undefined;
}

/** `>max_temperature`: the limit is a number field of the record a live value is of (D-344). */
export const FIELD_LIMIT = /^([<>]=?) ?([a-z][a-z0-9_]*)$/;
export function limitField(text: string | undefined): { op: string; field: string } | undefined {
  const m = FIELD_LIMIT.exec(text?.trim() ?? '');
  return m ? { op: m[1]!, field: m[2]! } : undefined;
}

/** A limit with the number of a record in place of its field; undefined: it has none. */
export function limitOf(text: string, value: (field: string) => unknown): string | undefined {
  const f = limitField(text);
  if (!f) return text;
  const v = value(f.field);
  const n = v === null || v === undefined || v === '' ? NaN : Number(v);
  // As many places as a limit may have; a record may hold more.
  return Number.isFinite(n) ? `${f.op}${Number(n.toFixed(6))}` : undefined;
}

export const withinLimit = (l: Limit, x: number) =>
  (l.equal && x === l.n) || (l.above ? x > l.n : x < l.n);

/** What a number means by its limits; undefined: nothing. */
export function markOf(marks: Marks | undefined, value: number | null): MarkTone | undefined {
  if (!marks || value === null) return undefined;
  return MARK_TONES.find((tone) => {
    const l = marks[tone] === undefined ? undefined : parseLimit(marks[tone]);
    return l && withinLimit(l, value);
  });
}

export const PEERS = /^(\d{1,3}(?:\.\d)?) ?%$/;
/** Fewer numbers than this say nothing of what is usual. */
export const PEERS_LEAST = 5;

export const medianOf = (values: readonly number[]): number => {
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
};

/** The medians of the pools that hold enough numbers to compare; those without a value do not count. */
export function peerMedians(
  cells: readonly { value: number | null; pool: string }[],
): Map<string, number> {
  const pools = new Map<string, number[]>();
  for (const { value, pool } of cells)
    if (value !== null) pools.set(pool, [...(pools.get(pool) ?? []), value]);
  const medians = new Map<string, number>();
  for (const [pool, values] of pools)
    if (values.length >= PEERS_LEAST) medians.set(pool, medianOf(values));
  return medians;
}

/**
 * Which rows of a report are peers: those of the same column of a cross table, else with two
 * groups those under the same first one, else all.
 */
export function peerPool(
  view: { group_by: readonly { field: string }[]; columns?: string | undefined },
  keys: readonly (string | null)[],
): string {
  const across =
    view.columns === undefined ? -1 : view.group_by.findIndex((g) => g.field === view.columns);
  if (across >= 0) return JSON.stringify(keys[across] ?? null);
  return view.group_by.length > 1 ? JSON.stringify(keys[0]) : '';
}

/** On which side a number stands out from the median of its peers; undefined: on none. */
export function unlikePeers(
  marks: Marks,
  value: number,
  median: number,
): 'below_peers' | 'above_peers' | undefined {
  // Nothing is a share of zero.
  if (!median) return undefined;
  const off = (value - median) / Math.abs(median);
  const far = (key: 'below_peers' | 'above_peers', by: number) => {
    const m = PEERS.exec(marks[key] ?? '');
    return m !== null && by > 0 && by * 100 >= Number(m[1]) - 1e-9;
  };
  return far('below_peers', -off)
    ? 'below_peers'
    : far('above_peers', off)
      ? 'above_peers'
      : undefined;
}

/** Two limits that contradict each other, worse one first, and why; undefined: none do. */
export function limitClash(
  marks: Marks,
): { worse: MarkTone; other: MarkTone; why: 'never' | 'both' } | undefined {
  for (const [i, worse] of MARK_TONES.entries())
    for (const other of MARK_TONES.slice(i + 1)) {
      const a = parseLimit(marks[worse] ?? '');
      const b = parseLimit(marks[other] ?? '');
      if (!a || !b) continue;
      if (a.above === b.above) {
        // `>50` beside a worse `>100` is a step before it; good news is no such step.
        const inside = a.n === b.n ? a.equal || !b.equal : a.above ? b.n > a.n : b.n < a.n;
        if (inside) return { worse, other, why: 'never' };
        if (other === 'success') return { worse, other, why: 'both' };
      } else {
        const [low, high] = a.above ? [a, b] : [b, a];
        if (low.n < high.n || (low.n === high.n && low.equal && high.equal))
          return { worse, other, why: 'both' };
      }
    }
  return undefined;
}
