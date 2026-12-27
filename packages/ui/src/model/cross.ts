// SPDX-License-Identifier: AGPL-3.0-or-later
/** Which columns a cross table has (D-295): in order, gaps of a calendar filled, not too many. */
import type { DateUnit } from '@specdesk/spec/browser';
import { addPeriods } from './periods.js';

/** Columns of a cross table at most, a month of days; the rest is one more column. */
export const CROSS_COLUMNS = 31;

export interface CrossColumns {
  keys: (string | null)[];
  /** Keys that share the last column; of dates the oldest, else the smallest. */
  rest: (string | null)[];
}

export function crossColumns(
  /** Keys as they come, each with what it weighs. */
  all: readonly { key: string | null; size: number }[],
  o: {
    by?: DateUnit | undefined;
    /** A date without a unit is in order too, but has no gaps to fill. */
    date: boolean;
    desc: boolean;
    options?: readonly string[] | undefined;
    text: (key: string) => string;
    lang: string;
  },
): CrossColumns {
  const none = all.some((c) => c.key === null) ? [null] : [];
  const known = all.flatMap((c) => (c.key === null ? [] : [{ key: c.key, size: c.size }]));
  const cut = known.length > CROSS_COLUMNS;
  let keys: string[];
  if (o.date) {
    keys = known
      .map((c) => c.key)
      .sort()
      .slice(-CROSS_COLUMNS);
    // One date far away would push everything else out, so a longer stretch keeps its gaps.
    if (o.by && !cut && keys.length) {
      const full: string[] = [];
      const last = keys.at(-1)!;
      for (
        let d = new Date(`${keys[0]!}T00:00:00Z`);
        full.length <= CROSS_COLUMNS && d.toISOString().slice(0, 10) <= last;
        d = addPeriods(d, o.by, 1)
      )
        full.push(d.toISOString().slice(0, 10));
      if (full.length <= CROSS_COLUMNS) keys = full;
    }
  } else {
    const rank = (k: string) => {
      const i = o.options?.indexOf(k) ?? -1;
      return i < 0 ? Infinity : i;
    };
    keys = (cut ? known.sort((a, b) => b.size - a.size).slice(0, CROSS_COLUMNS) : known)
      .map((c) => c.key)
      .sort(
        (a, b) =>
          (o.options ? rank(a) - rank(b) || 0 : 0) ||
          o.text(a).localeCompare(o.text(b), o.lang, { numeric: true }),
      );
  }
  if (o.desc) keys.reverse();
  const shown = new Set(keys);
  return {
    keys: [...keys, ...none],
    rest: known.filter((c) => !shown.has(c.key)).map((c) => c.key),
  };
}
