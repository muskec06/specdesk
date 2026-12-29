// SPDX-License-Identifier: AGPL-3.0-or-later
import type { FilterContext, ObjectDef } from '@specdesk/spec';
import { FAR_LINKS, didYouMean, farField, parseGroupBy, tooFar } from '@specdesk/spec';
import {
  parseQuery,
  queryableFields,
  QUERY_CODES,
  type Condition,
  type QueryIssue,
} from './query.js';

export const AGGREGATE_FNS = ['count', 'sum', 'avg', 'min', 'max'] as const;
export type AggregateFn = (typeof AGGREGATE_FNS)[number];
export const DATE_UNITS = ['day', 'week', 'month', 'quarter', 'year'] as const;
export type DateUnit = (typeof DATE_UNITS)[number];
/** Parts of a date that come again (D-320): keys `1` (Monday) to `7`, and `00` to `23`. */
export const DATE_PARTS = ['weekday', 'hour'] as const;
export type DatePart = (typeof DATE_PARTS)[number];
const GROUP_BY: readonly string[] = [...DATE_UNITS, ...DATE_PARTS];

/** Report conditions (faz-10/02): `where` keeps matching rows, `minus` negates them. */
export interface MeasureConditions {
  where?: Condition[];
  minus?: Condition[];
}
export type Measure =
  | (({ fn: 'count' } | { fn: Exclude<AggregateFn, 'count'>; field: string }) & MeasureConditions)
  /** Percent (one decimal) of the `of` rows that match `where`; null without such rows (D-200). */
  | { fn: 'share'; where: Condition[]; of?: Condition[]; minus?: never };

/** A group: a field, also of a linked record (`session.course.name`, D-285), or (reports) several sides of the row, `sign -1` negating sums. */
export interface AggregateGroup {
  field: string;
  by?: DateUnit | DatePart;
  sides?: { field: string; sign: 1 | -1 }[];
}

/** Counts and sums over the permitted rows of an object, optionally per group (D-059). */
export interface AggregateQuery {
  where?: Condition[];
  group?: { field: string; by?: DateUnit | DatePart };
  /** What each group is made of (D-307): the largest parts, the others together. */
  stack?: { field: string };
  /** How many records were ever in each state of this field, by the history (D-321). */
  reached?: string;
  /**
   * With `reached`: these states in their order. Each also has how many records got no further
   * along them, first those that can still go on, then those in a final state.
   */
  steps?: string[];
  /** Two numbers of each record, the newest first; the measures name them. */
  points?: true;
  /** Only the largest groups by the first measure; counts and sums of the others in one row. */
  top?: number;
  /** Several groups (reports, D-108); takes the place of `group`. */
  groups?: AggregateGroup[];
  /** Sides without grouping by them (the total row of an a|-b report). */
  sides?: AggregateGroup['sides'];
  measures: Measure[];
  /** Only records with an open assignment of the caller, like in a list. */
  assignedToMe?: boolean;
  /** Only these values of the first group. */
  only?: (string | null)[];
  /** Most groups returned (default AGGREGATE_GROUPS). */
  limit?: number;
}

export interface AggregateRow {
  /** Group value as text (date groups: first day, YYYY-MM-DD); null = no value / no group. */
  key: string | null;
  /** With `groups` (`_across`): one key per group. */
  keys?: (string | null)[];
  /** With `points`: what the record is called; `key` is its id. */
  title?: string;
  /** With `top`: all other groups together. */
  others?: true;
  /** With `stack`: the part; null = no value, or the others together (`rest`). */
  stack?: string | null;
  rest?: true;
  /** One value per measure: count as a number, the others as decimal text (null when empty). */
  values: (number | string | null)[];
}

/** At most this many groups come back (largest keys dropped). */
export const AGGREGATE_GROUPS = 200;

/** At most this many parts of a stack; beyond it the last one is all others together. */
export const STACK_PARTS = 8;

/** At most this many cells of two groups (`_across`). */
export const ACROSS_CELLS = 5000;

/** At most this many points; one more comes back to say that there are more. */
export const POINTS = 1000;

const NUMERIC = new Set(['int', 'decimal', 'money']);
const GROUPABLE = new Set(['text', 'select', 'bool', 'uuid', 'int', 'date', 'datetime']);
/** A unit, or a part, that a field of type `t` has; only a time has an hour. */
const fits = (by: string, t: string): boolean =>
  GROUP_BY.includes(by) && (t === 'datetime' || (t === 'date' && by !== 'hour'));
/** Measures one query may ask for; a report has far fewer. */
const MEASURES = 40;
const KEYS = new Set([
  'group',
  'by',
  '_stack',
  '_top',
  '_across',
  '_reached',
  '_steps',
  '_points',
  ...AGGREGATE_FNS,
]);

/**
 * Aggregate query from URL parameters: `group`, `by`, `count`, `sum=f` (repeatable, in
 * order) and filters in the list query language. Sort and paging are not accepted.
 */
export function parseAggregate(
  object: ObjectDef,
  params: URLSearchParams,
  ctx: FilterContext = {},
  /** The app as the caller sees it, for a group over links (`session.course.name`, D-285). */
  objects: readonly ObjectDef[] = [],
): AggregateQuery | QueryIssue[] {
  const fields = queryableFields(object);
  const typeOf = (name: string): string | undefined => {
    const far = farField(objects, object, name)?.field.type;
    return far === 'link' ? 'uuid' : (far ?? fields.get(name));
  };
  const issues: QueryIssue[] = [];
  const bad = (target: string, message: string, hint?: string) =>
    issues.push({ target, code: 'QL006', message, hint: hint ?? QUERY_CODES.QL006.hint });
  const rest = new URLSearchParams();
  const q: AggregateQuery = { measures: [] };
  let across: AggregateGroup | undefined;
  let points: string[] | undefined;
  for (const [k, v] of params) {
    if (!KEYS.has(k)) {
      if (k === 'sort' || k === 'limit' || k === 'offset') bad(k, `'${k}' does not apply here`);
      else rest.append(k, v);
      continue;
    }
    if (k === '_reached') {
      if (object.workflow?.field !== v || !fields.has(v))
        bad(k, `'${v.slice(0, 60)}' is not the field of a workflow`);
      else q.reached = v;
    } else if (k === '_steps') {
      const states = object.fields.find((f) => f.name === object.workflow?.field)?.options;
      const all = v.split(',');
      const no = all.find((s, i) => !states?.some((x) => x.value === s) || all.indexOf(s) !== i);
      if (no !== undefined) bad(k, `'${no.slice(0, 60)}' is no state, or is named twice`);
      else q.steps = all;
    } else if (k === '_points') {
      const two = v.split(',');
      const no = two.find((f) => !NUMERIC.has(fields.get(f) ?? ''));
      if (two.length !== 2) bad(k, 'two number fields: _points=<x>,<y>');
      else if (no !== undefined) bad(k, `'${no.slice(0, 60)}' is not a number field`);
      else points = two;
    } else if (k === '_across') {
      const { field, by } = parseGroupBy(v);
      const t = tooFar(field) ? undefined : typeOf(field);
      if (!t)
        bad(k, `unknown field '${field.slice(0, 60)}'`, didYouMean(field, [...fields.keys()]));
      else if (!GROUPABLE.has(t)) bad(k, `cannot group by a ${t} field`);
      else if (by !== undefined && !fits(by, t)) bad(k, `no unit '${by}' of a ${t}`);
      else across = { field, ...(by ? { by } : {}) };
    } else if (k === 'group' || k === '_stack') {
      const t = tooFar(v) ? undefined : typeOf(v);
      if (tooFar(v)) bad(k, `'${v.slice(0, 60)}' goes over more than ${FAR_LINKS} links`);
      else if (!t) bad(k, `unknown field '${v}'`, didYouMean(v, [...fields.keys()]));
      else if (!GROUPABLE.has(t)) bad(k, `cannot group by a ${t} field`);
      else if (k === '_stack') q.stack = { field: v };
      else q.group = { ...q.group, field: v };
    } else if (k === '_top') {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 50)
        bad(k, `'${v.slice(0, 20)}' is no number from 1 to 50`);
      else q.top = n;
    } else if (k === 'by') {
      if (!GROUP_BY.includes(v)) bad('by', `unknown unit '${v}'`, `units: ${GROUP_BY.join(', ')}`);
      else q.group = { field: q.group?.field ?? '', by: v as DateUnit | DatePart };
    } else if (k === 'count') q.measures.push({ fn: 'count' });
    else {
      const t = fields.get(v);
      if (!t || !NUMERIC.has(t))
        bad(k, t ? `'${v}' is not a number field` : `unknown field '${v}'`);
      else q.measures.push({ fn: k as Exclude<AggregateFn, 'count'>, field: v });
    }
  }
  if (q.group?.by && !q.group.field) bad('by', 'by needs group=<date field>');
  else if (q.group?.by && !tooFar(q.group.field) && !fits(q.group.by, typeOf(q.group.field) ?? ''))
    bad('by', `'${q.group.field}' is not a ${q.group.by === 'hour' ? 'datetime' : 'date'} field`);
  if (q.measures.length > MEASURES)
    bad('count', `${q.measures.length} measures; at most ${MEASURES} at once`);
  if ((q.reached || points) && (q.group || q.measures.length || across || q.stack || q.top))
    bad(points ? '_points' : '_reached', 'goes without groups and measures, only with filters');
  if (q.steps && !q.reached) bad('_steps', '_steps needs _reached=<field of the workflow>');
  if (points) {
    q.points = true;
    q.measures = points.map((field) => ({ fn: 'sum', field }));
  }
  if (!q.measures.length) q.measures.push({ fn: 'count' });
  if (q.top && !q.group?.field) bad('_top', '_top needs group=<field>');
  if (q.stack && !q.group?.field) bad('_stack', '_stack needs group=<field>');
  else if (q.stack && q.measures.some((m) => m.fn !== 'count' && m.fn !== 'sum'))
    bad('_stack', 'only count and sum have parts that add up');
  if (across && (q.stack || q.top)) bad('_across', '_across goes without _stack and _top');
  else if (across && !q.group?.field) bad('_across', '_across needs group=<field>');
  else if (across && q.group) {
    q.groups = [q.group, across];
    q.limit = ACROSS_CELLS;
  }
  const list = parseQuery(object, rest, ctx, objects);
  if (Array.isArray(list)) issues.push(...list);
  else if (list.assignedToMe) q.assignedToMe = true;
  if (!Array.isArray(list) && (list.where?.length || list.filter)) {
    q.where = [
      ...Object.entries(list.filter ?? {}).map(([field, value]): Condition =>
        value === null ? { field, op: 'null', value: true } : { field, op: 'eq', value },
      ),
      ...(list.where ?? []),
    ];
  }
  return issues.length ? issues : q;
}
