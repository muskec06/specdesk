// SPDX-License-Identifier: AGPL-3.0-or-later
/** What numbers mean where they stand (D-298, D-299): in rows of a report and of a list. */
import {
  markOf,
  MARK_SIGNS,
  medianOf,
  PEERS_LEAST,
  unlikePeers,
  type Marks,
  type MarkTone,
} from '@specdesk/spec/browser';

export interface Mark {
  tone?: MarkTone;
  /** Length of the bar, 0..1 of the largest number beside it. */
  bar?: number;
  /** The median it stands out from, as a text (D-338). */
  median?: string;
}

/** The marks of numbers that are compared with each other; undefined where one has none. */
export function marksFor(marks: Marks, values: (number | null)[]): (Mark | undefined)[] {
  const most = marks.bar ? values.reduce<number>((a, v) => Math.max(a, Math.abs(v ?? 0)), 0) : 0;
  return values.map((v) => {
    const tone = markOf(marks, v);
    if (!tone && !(most && v)) return undefined;
    return { ...(tone ? { tone } : {}), ...(most && v ? { bar: Math.abs(v) / most } : {}) };
  });
}

/**
 * Marks the numbers that stand out from their peers: those of the same `pool`, when they are
 * enough. A limit that says something worse goes first. Gives back the medians, by pool.
 */
export function markPeers(
  marks: Marks,
  cells: { value: number | null; pool: string }[],
  out: (Mark | undefined)[],
  text: (median: number) => string,
): Map<string, number> {
  const pools = new Map<string, number[]>();
  for (const { value, pool } of cells)
    if (value !== null) pools.set(pool, [...(pools.get(pool) ?? []), value]);
  const medians = new Map<string, number>();
  for (const [pool, values] of pools)
    if (values.length >= PEERS_LEAST) medians.set(pool, medianOf(values));
  cells.forEach(({ value, pool }, i) => {
    const median = medians.get(pool);
    const tone = out[i]?.tone;
    if (value === null || median === undefined || tone === 'danger' || tone === 'warning') return;
    if (unlikePeers(marks, value, median))
      out[i] = { ...out[i], tone: 'warning', median: text(median) };
  });
  return medians;
}

/** A number for a text: its sign first. */
export const signed = (text: string, mark: Mark | undefined): string =>
  mark?.tone ? `${MARK_SIGNS[mark.tone]} ${text}` : text;
