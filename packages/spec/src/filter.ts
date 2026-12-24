// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Values of the list query language (D-031), shared by `specdesk check`, the API and the
 * screens, so a filter means the same everywhere. Browser-safe.
 *
 * Besides literals a value can be dynamic (D-194): `$user` (the acting user) on links to user,
 * `$now` on datetimes and `$today` on dates and datetimes, both with an offset in hours, days
 * or weeks (`$now-4h`, `$today+7d`; days of the app's time zone). A link field's own filter also takes `{field}`: the
 * value of that field in the record being edited.
 */
import { dayStart, localDate, shiftDate } from './zone.js';
import type { ObjectDef } from './model.js';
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

/** Who asks and when; without a user `$user` matches nobody. */
export interface FilterContext {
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

/** The parts of a dynamic time (`$now-4h`), for showing it in words. */
export function timeParts(
  raw: string,
): { base: 'now' | 'today'; sign?: '+' | '-'; n?: number; unit?: 'h' | 'd' | 'w' } | undefined {
  const m = TIME.exec(raw);
  if (!m) return undefined;
  const base = m[1] as 'now' | 'today';
  if (!m[4]) return { base };
  return { base, sign: m[2] === '-' ? '-' : '+', n: Number(m[3]), unit: m[4] as 'h' | 'd' | 'w' };
}

/** A dynamic value as a literal; other text comes back unchanged, undefined when it does not fit. */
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
  const day = shiftDate(today, off / UNIT_MS.d);
  return f.type === 'date' ? day : iso(dayStart(day, ctx.timezone), 0);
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
      return DATE.test(raw) && !Number.isNaN(Date.parse(`${raw}T00:00:00Z`)) ? raw : undefined;
    case 'datetime': {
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
      return 'expected a date YYYY-MM-DD, or $today, $today-7d, $today+2w';
    case 'datetime':
      return 'expected a UTC time like 2026-01-31T09:00:00Z, or $now, $now-4h, $today+7d';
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

const TERM = /^([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)?)(?:\[([a-z]*)\])?$/;

/** The terms of a filter text; `undefined` stands for one that is not `field[op]=value`. */
export function filterTerms(filter: string): (FilterTerm | { text: string; key?: undefined })[] {
  return filter
    .split('&')
    .filter(Boolean)
    .map((text) => {
      const [entry] = [...new URLSearchParams(text)];
      const m = text.includes('=') && entry ? TERM.exec(entry[0]) : null;
      return m
        ? { text, key: entry![0], field: m[1]!, op: m[2] ?? 'eq', value: entry![1] }
        : { text };
    });
}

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
  if (!f) return SYSTEM_FILTER_FIELDS[name];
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
