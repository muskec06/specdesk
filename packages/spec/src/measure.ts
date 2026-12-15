// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Report measure and group text (faz-10/02), shared by the spec checks, the database
 * aggregate and the UI so all three read `sum:qty where kind=receipt minus kind=issue` alike.
 */

export const MEASURE_FNS = ['count', 'sum', 'avg', 'min', 'max'] as const;
export type MeasureFn = (typeof MEASURE_FNS)[number];

export interface MeasureParts {
  fn: MeasureFn;
  /** The field (`qty` or `lines.qty`); absent for count. */
  field?: string;
  /** Only rows matching this filter (query language) count. */
  where?: string;
  /** Rows matching this filter count negative (sum and count). */
  minus?: string;
}

const FIELD = '[a-z][a-z0-9_]*(?:\\.[a-z][a-z0-9_]*)?';
const MEASURE_RE = new RegExp(
  `^(count|sum|avg|min|max)(?::(${FIELD}))?(?: where (\\S+?))?(?: minus (\\S+))?$`,
);

/** `count`, `<fn>:<field>`, then optional ` where <filter>` and ` minus <filter>`. */
export function parseMeasure(text: string): MeasureParts | undefined {
  const m = MEASURE_RE.exec(text.trim());
  if (!m) return undefined;
  const fn = m[1] as MeasureFn;
  if ((fn === 'count') !== (m[2] === undefined)) return undefined;
  const out: MeasureParts = { fn };
  if (m[2] !== undefined) out.field = m[2];
  if (m[3] !== undefined) out.where = m[3];
  if (m[4] !== undefined) out.minus = m[4];
  return out;
}

export interface Side {
  field: string;
  /** -1: sums of this side count negative. */
  sign: 1 | -1;
}

/**
 * A group over several fields of the row (`to_warehouse|-from_warehouse`): each row counts
 * once per side that has a value; `-` makes that side's sums negative. Undefined for a
 * plain group field.
 */
export function parseSides(field: string): Side[] | undefined {
  if (!field.includes('|')) return undefined;
  return field.split('|').map((s) => {
    const neg = s.startsWith('-');
    return { field: neg ? s.slice(1) : s, sign: neg ? -1 : 1 };
  });
}
