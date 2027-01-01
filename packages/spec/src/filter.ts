// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Values of the list query language (D-031), shared by `specdesk check`, the API and the
 * screens, so a filter means the same everywhere. Browser-safe.
 *
 * Besides literals a value can be dynamic (D-194): `$user` (the acting user) on links to user,
 * `$now` on datetimes and `$today` on dates and datetimes, both with an offset in hours, days
 * or weeks (`$now-4h`, `$today+7d`; days of the app's time zone). `$week`, `$month`, `$quarter` and
 * `$year` are the first day of the period today is in, `$month-1` that of the one before (D-362). A day on a datetime
 * (`2026-01-31`, `$today`) is that whole day of the app's clock (D-246). A link field's own filter also takes `{field}`: the
 * value of that field in the record being edited.
 */
import { dayStart, localDate, shiftDate } from './zone.js';
import type { DateUnit, ObjectDef } from './model.js';
import { addPeriods, periodStart } from './over-time.js';
import type { FieldType } from './schema.js';

export const FILTER_OPS = [
  'eq',
  'ne',
  'gt',
  'gte',
  'lt',
  'lte',
  'in',
  'has',
  'like',
  'null',
] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

/**
 * Operators of lists and counts only, so that a part of a chart leads to its records (D-347): the
 * states a record was ever in or never, and parts of a date that come again. They ask the history
 * or the clock of the app, so no rule, condition or view has them.
 */
export const LIST_OPS = ['was', 'never', 'weekday', 'hour'] as const;
export type ListOp = (typeof LIST_OPS)[number];
export const isListOp = (op: string): op is ListOp => (LIST_OPS as readonly string[]).includes(op);

/** Why `name[op]=text` with such an operator cannot work, if so. */
export function listOpProblem(
  def: Pick<ObjectDef, 'workflow'>,
  name: string,
  f: FilterField,
  op: ListOp,
  text: string,
): FilterProblem | undefined {
  const states = op === 'was' || op === 'never';
  if (
    states
      ? def.workflow?.field !== name
      : f.type !== 'datetime' && (op === 'hour' || f.type !== 'date')
  )
    return {
      kind: 'op',
      message: `${op} is not allowed on ${f.type} field '${name}'`,
      hint: states
        ? `${op} asks the history of a workflow's field`
        : `${op} is a part of a ${op === 'hour' ? 'datetime' : 'date'}`,
    };
  const fits = (v: string) =>
    states
      ? !!f.options?.includes(v)
      : op === 'weekday'
        ? /^[1-7]$/.test(v)
        : /^([01]\d|2[0-3])$/.test(v);
  const bad = text.split(',').find((v) => !fits(v));
  if (bad === undefined) return undefined;
  return {
    kind: 'value',
    message: `'${bad}' is not valid for ${name}[${op}]`,
    hint: states
      ? expectedValue(f)
      : op === 'weekday'
        ? '1 (Monday) to 7, more than one with commas'
        : '00 to 23, more than one with commas',
  };
}

/** Who asks and when; without a user `$user` matches nobody. */
export interface FilterContext {
  /**
   * Whether a rule over a link counts as met on a record without the linked value: only for what
   * a screen offers, as the server decides.
   */
  assumeLinked?: boolean | undefined;
  userId?: string | undefined;
  now?: Date | undefined;
  /** Time zone of `$today`; default UTC. */
  timezone?: string | undefined;
}

/** What a filter needs to know about a field (`to` for links). */
export interface FilterField {
  type: FieldType;
  options?: readonly string[] | undefined;
  to?: string | undefined;
}

const NOBODY = '00000000-0000-0000-0000-000000000000';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECIMAL = /^-?\d+(\.\d+)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A `+` in a URL query arrives as a space, so both are a plus. */
const TIME = /^\$(now|today)(?:([+\- ])(\d{1,5})([hdw]))?$/;
/** The first day of a period, `n` periods away; no other offset, as `$month+7d` is no start. */
const START = /^\$(week|month|quarter|year)(?:([+\- ])(\d{1,3}))?$/;
/** Periods whose first day a filter can name. */
export const START_UNITS = ['week', 'month', 'quarter', 'year'] as const;
export type StartUnit = (typeof START_UNITS)[number];
const UNIT_MS = { h: 3_600_000, d: 86_400_000, w: 604_800_000 } as const;
const TEXTUAL = new Set<FieldType>(['text', 'longtext', 'select']);

/** System columns of every record, as filter fields. */
export const SYSTEM_FILTER_FIELDS: Readonly<Record<string, FilterField>> = {
  id: { type: 'link' },
  record_name: { type: 'text' },
  created_at: { type: 'datetime' },
  created_by: { type: 'link', to: 'user' },
  updated_at: { type: 'datetime' },
  updated_by: { type: 'link', to: 'user' },
  version: { type: 'int' },
};

/** What a record with `workflow.amend` holds besides (D-250): the one it corrects, the one that corrects it. */
export const AMEND_FIELDS = ['amends', 'replaced_by'] as const;

/** The columns the platform keeps on every record of an object, as filter fields. */
export const systemFilterFields = (
  def: Pick<ObjectDef, 'name' | 'workflow'>,
): Readonly<Record<string, FilterField>> =>
  def.workflow?.amend
    ? {
        ...SYSTEM_FILTER_FIELDS,
        ...Object.fromEntries(
          AMEND_FIELDS.map((f): [string, FilterField] => [f, { type: 'link', to: def.name }]),
        ),
      }
    : SYSTEM_FILTER_FIELDS;

/** A filter without the parts of records a corrected one replaced, unless it asks for those of one. */
export function currentParts(def: Partial<Pick<ObjectDef, 'fields'>>, filter: string): string {
  const part = def.fields?.find((f) => f.revisable)?.name;
  if (!part || new RegExp(`(^|&)(${part}=|_current=)`).test(filter)) return filter;
  return [filter, '_current=true'].filter(Boolean).join('&');
}

/**
 * A filter without the records a corrected one replaced, unless it asks about them itself: what
 * reports, tiles and boards show (D-250).
 */
export function currentOnly(
  def: Pick<ObjectDef, 'workflow'> & Partial<Pick<ObjectDef, 'fields'>>,
  filter: string,
): string {
  filter = currentParts(def, filter);
  if (!def.workflow?.amend || /(^|&)replaced_by(\[|=|%5B)/i.test(filter)) return filter;
  return [filter, 'replaced_by[null]=true'].filter(Boolean).join('&');
}

/** The parts of a dynamic time (`$now-4h`; `$month-1`, without a unit), for showing it in words. */
export function timeParts(raw: string):
  | {
      base: 'now' | 'today' | StartUnit;
      sign?: '+' | '-';
      n?: number;
      unit?: 'h' | 'd' | 'w';
    }
  | undefined {
  const s = START.exec(raw);
  if (s)
    return {
      base: s[1] as StartUnit,
      ...(s[3] ? { sign: s[2] === '-' ? '-' : '+', n: Number(s[3]) } : {}),
    };
  const m = TIME.exec(raw);
  if (!m) return undefined;
  const base = m[1] as 'now' | 'today';
  if (!m[4]) return { base };
  return { base, sign: m[2] === '-' ? '-' : '+', n: Number(m[3]), unit: m[4] as 'h' | 'd' | 'w' };
}

/** A dynamic value as a literal (`$today` is a day, on datetimes too); other text comes back unchanged, undefined when it does not fit. */
export function resolveValue(
  f: FilterField,
  raw: string,
  ctx: FilterContext = {},
): string | undefined {
  if (!raw.startsWith('$')) return raw;
  if (f.type === 'link')
    return raw === '$user' && f.to === 'user' ? (ctx.userId ?? NOBODY) : undefined;
  if (f.type !== 'date' && f.type !== 'datetime') return raw;
  const p = timeParts(raw);
  if (!p || (f.type === 'date' && (p.base === 'now' || p.unit === 'h'))) return undefined;
  const now = ctx.now ?? new Date();
  const off = p.unit ? (p.sign === '-' ? -1 : 1) * p.n! * UNIT_MS[p.unit] : 0;
  const iso = (start: Date, ms: number) => new Date(start.getTime() + ms).toISOString();
  if (p.base === 'now') return iso(now, off);
  const today = localDate(now, ctx.timezone);
  if (p.unit === 'h') return iso(dayStart(today, ctx.timezone), off);
  // Days of the calendar: one with a clock change is not 24 hours long.
  if (p.base === 'today') return shiftDate(today, off / UNIT_MS.d);
  const start = periodStart(new Date(`${today}T00:00:00Z`), p.base satisfies DateUnit);
  const n = (p.n ?? 0) * (p.sign === '-' ? -1 : 1);
  return addPeriods(start, p.base, n).toISOString().slice(0, 10);
}

const isDay = (text: string) => DATE.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`));

/** From a time up to another one, without it; without `to` that one moment. */
export interface Span {
  from: string;
  to?: string;
}

/**
 * The spans a filter on a datetime names when one of its values is a day (D-246): that day on
 * the app's clock, 23 or 25 hours long when it changes. Undefined when no value is a day.
 */
export function daySpans(
  f: FilterField,
  values: readonly string[],
  ctx: FilterContext = {},
): Span[] | undefined {
  if (f.type !== 'datetime') return undefined;
  const raw = values.map((v) => resolveValue(f, v, ctx) ?? '');
  if (!raw.some(isDay)) return undefined;
  const start = (day: string) => dayStart(day, ctx.timezone).toISOString();
  return raw.map((v) =>
    isDay(v)
      ? { from: start(v), to: start(shiftDate(v, 1)) }
      : { from: Number.isNaN(Date.parse(v)) ? v : new Date(v).toISOString() },
  );
}

/** Whether a time (undefined: empty) meets `op` with such spans, as the database decides. */
export function meetsSpans(at: string | undefined, op: string, spans: readonly Span[]): boolean {
  const time = at === undefined ? NaN : Date.parse(at);
  const from = Date.parse(spans[0]!.from);
  const to = Date.parse(spans[0]!.to ?? spans[0]!.from);
  const within = () =>
    spans.some((s) => {
      const start = Date.parse(s.from);
      return s.to ? time >= start && time < Date.parse(s.to) : time === start;
    });
  switch (op) {
    case 'eq':
    case 'in':
      return within();
    case 'ne':
      return !within();
    case 'gt':
      return time >= to;
    case 'gte':
      return time >= from;
    case 'lt':
      return time < from;
    case 'lte':
      return time < to;
    default:
      return false;
  }
}

/** Converts query text to the field's value type; undefined when invalid. */
export function filterValue(
  f: FilterField,
  text: string,
  ctx: FilterContext = {},
): string | number | boolean | undefined {
  const raw = resolveValue(f, text, ctx);
  if (raw === undefined) return undefined;
  switch (f.type) {
    case 'int':
      return /^-?\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : undefined;
    case 'decimal':
    case 'money':
      return DECIMAL.test(raw) ? raw : undefined;
    case 'bool':
      return raw === 'true' ? true : raw === 'false' ? false : undefined;
    case 'date':
      return isDay(raw) ? raw : undefined;
    case 'datetime': {
      if (isDay(raw)) return dayStart(raw, ctx.timezone).toISOString();
      const t = Date.parse(raw);
      return /^\d{4}-\d{2}-\d{2}/.test(raw) && !Number.isNaN(t)
        ? new Date(t).toISOString()
        : undefined;
    }
    case 'link':
      return UUID.test(raw) ? raw : undefined;
    case 'select':
    case 'multiselect':
      return !f.options || f.options.includes(raw) ? raw : undefined;
    default:
      return raw;
  }
}

/** What a field's filter value looks like, for hints. */
export function expectedValue(f: FilterField): string {
  if (f.options) return `options: ${f.options.join(', ')}`;
  switch (f.type) {
    case 'int':
      return 'expected an integer';
    case 'decimal':
    case 'money':
      return 'expected a number like 12.50';
    case 'bool':
      return 'expected true or false';
    case 'date':
      return 'expected a date YYYY-MM-DD, or $today, $today-7d, $today+2w; first days: $week, $month, $quarter, $year, $month-1';
    case 'datetime':
      return 'expected a day like 2026-01-31, a UTC time like 2026-01-31T09:00:00Z, or $now, $now-4h, $today+7d; first days: $week, $month, $quarter, $year, $month-1';
    case 'link':
      return f.to === 'user' ? 'expected an id (UUID) or $user' : 'expected an id (UUID)';
    default:
      return 'expected text';
  }
}

export interface FilterProblem {
  /** `op`: the operator does not fit the field; `value`: the value does not. */
  kind: 'op' | 'value';
  message: string;
  hint: string;
}

/** Why `name[op]=text` cannot work on a field, if so; the operator itself is a known one. */
export function filterProblem(
  name: string,
  f: FilterField,
  op: FilterOp,
  text: string,
): FilterProblem | undefined {
  if (op === 'null')
    return text === 'true' || text === 'false'
      ? undefined
      : {
          kind: 'value',
          message: `'${text}' is not valid for [null]`,
          hint: 'use true or false',
        };
  if (op === 'like')
    return TEXTUAL.has(f.type)
      ? undefined
      : {
          kind: 'op',
          message: `like is not allowed on ${f.type} field '${name}'`,
          hint: 'like works on text fields only',
        };
  if ((op === 'has') !== (f.type === 'multiselect'))
    return op === 'has'
      ? {
          kind: 'op',
          message: `has is not allowed on ${f.type} field '${name}'`,
          hint: 'has works on multiselect fields; use eq or in',
        }
      : {
          kind: 'op',
          message: `${op} is not allowed on multiselect field '${name}'`,
          hint: `use ${name}[has]=a,b (any of them) or ${name}[null]=true`,
        };
  if (f.type === 'bool' && !['eq', 'ne', 'in'].includes(op))
    return {
      kind: 'op',
      message: `${op} is not allowed on bool field '${name}'`,
      hint: 'use eq or ne',
    };
  for (const v of op === 'in' || op === 'has' ? text.split(',') : [text])
    if (filterValue(f, v) === undefined)
      return {
        kind: 'value',
        message: `'${v}' is not valid for ${name}`,
        hint: v === '' ? `${name}[null]=true finds empty values` : expectedValue(f),
      };
  return undefined;
}

export interface FilterTerm {
  /** The term as written. */
  text: string;
  key: string;
  field: string;
  op: string;
  value: string;
}

const TERM = /^([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){0,2})(?:\[([a-z]*)\])?$/;

/** As far as somebody may write in a row rule: how far it may go is told by the check (SD047). */
const RULE_TERM = /^([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*)(?:\[([a-z]*)\])?$/;

/** The terms of a filter text; `undefined` stands for one that is not `field[op]=value`. */
export function filterTerms(
  filter: string,
  term = TERM,
): (FilterTerm | { text: string; key?: undefined })[] {
  return filter
    .split('&')
    .filter(Boolean)
    .map((text) => {
      const [entry] = [...new URLSearchParams(text)];
      const m = text.includes('=') && entry ? term.exec(entry[0]) : null;
      return m
        ? { text, key: entry![0], field: m[1]!, op: m[2] ?? 'eq', value: entry![1] }
        : { text };
    });
}

/** The terms of a row rule, whose paths may be longer than those of other filters. */
export const ruleTerms = (where: string) => filterTerms(where, RULE_TERM);

/** Replaces the dynamic values of query parameters with literals (for in-memory lists). */
export function resolveFilter(
  def: ObjectDef,
  params: URLSearchParams,
  ctx: FilterContext,
): URLSearchParams {
  const out = new URLSearchParams();
  const at = { timezone: def.timezone, ...ctx };
  for (const [k, v] of params) {
    const name = TERM.exec(k)?.[1];
    const f = name ? filterField(def, name) : undefined;
    out.append(
      k,
      f && v.includes('$')
        ? v
            .split(',')
            .map((x) => resolveValue(f, x, at) ?? x)
            .join(',')
        : v,
    );
  }
  return out;
}

/** The filter field `name` of an object (system columns included). */
export function filterField(def: ObjectDef, name: string): FilterField | undefined {
  const f = def.fields.find((x) => x.name === name);
  if (!f) return systemFilterFields(def)[name];
  return { type: f.type, options: f.options?.map((o) => o.value), to: f.to };
}

const REF = /^\{([a-z][a-z0-9_]*)\}$/;

/** The field a link filter's value refers to (`{customer}` → `customer`). */
export function filterRef(value: string): string | undefined {
  return REF.exec(value)?.[1];
}

/** All fields of the record a link filter refers to. */
export function filterRefs(filter: string | undefined): string[] {
  if (!filter?.includes('{')) return [];
  return filterTerms(filter).flatMap((t) => {
    const r = t.key === undefined ? undefined : filterRef(t.value);
    return r ? [r] : [];
  });
}

/**
 * A link filter for one record: `{field}` becomes that field's value. While the field is
 * empty its term is left out, so the link can also be picked first.
 */
export function fillFilter(filter: string, value: (field: string) => unknown): string {
  if (!filter.includes('{')) return filter;
  return filterTerms(filter)
    .flatMap((t) => {
      const r = t.key === undefined ? undefined : filterRef(t.value);
      if (!r || t.key === undefined) return [t.text];
      const v = value(r);
      return v === null || v === undefined || v === ''
        ? []
        : [`${t.key}=${encodeURIComponent(String(v))}`];
    })
    .join('&');
}
