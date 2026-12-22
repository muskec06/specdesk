// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Report measure and group text (faz-10/02), shared by the spec checks, the database
 * aggregate and the UI so all three read `sum:qty where kind=receipt minus kind=issue` and
 * `share where in_time=true of done=true` (D-200) alike.
 */

export const MEASURE_FNS = ['count', 'sum', 'avg', 'min', 'max', 'share'] as const;
export type MeasureFn = (typeof MEASURE_FNS)[number];

export interface MeasureParts {
  fn: MeasureFn;
  /** The field (`qty` or `lines.qty`); absent for count and share. */
  field?: string;
  /** Only rows matching this filter (query language) count. */
  where?: string;
  /** Rows matching this filter count negative (sum and count). */
  minus?: string;
  /** share: percent among the rows matching this filter (default: all rows). */
  of?: string;
}

const FIELD = '[a-z][a-z0-9_]*(?:\\.[a-z][a-z0-9_]*)?';
const MEASURE_RE = new RegExp(
  `^(${MEASURE_FNS.join('|')})(?::(${FIELD}))?(?: where (\\S+?))?(?: of (\\S+?))?(?: minus (\\S+))?$`,
);

/**
 * `count`, `<fn>:<field>`, then optional ` where <filter>` and ` minus <filter>`; or
 * `share where <filter>[ of <filter>]`.
 */
export function parseMeasure(text: string): MeasureParts | undefined {
  const m = MEASURE_RE.exec(text.trim());
  if (!m) return undefined;
  const fn = m[1] as MeasureFn;
  const share = fn === 'share';
  if ((fn === 'count' || share) !== (m[2] === undefined)) return undefined;
  // A share needs its condition; only a share has `of`, and it has no signs.
  if (share ? m[3] === undefined || m[5] !== undefined : m[4] !== undefined) return undefined;
  const out: MeasureParts = { fn };
  if (m[2] !== undefined) out.field = m[2];
  if (m[3] !== undefined) out.where = m[3];
  if (m[4] !== undefined) out.of = m[4];
  if (m[5] !== undefined) out.minus = m[5];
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
