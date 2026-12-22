// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  LIST_PARAMS,
  didYouMean,
  searchFields,
  type FieldType,
  type ObjectDef,
} from '@specdesk/spec';
import { isUuid } from './uuid.js';

/** Operators of the query language (D-031). `eq` is the plain `field=value` form. */
export const FILTER_OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'like', 'null'] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

export type Scalar = string | number | boolean;

/** One condition; conditions are combined with AND. */
export type Condition =
  | { field: string; op: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte'; value: Scalar }
  | { field: string; op: 'in'; value: Scalar[] }
  /** Case-insensitive; `*` is the wildcard, no `*` means "contains". */
  | { field: string; op: 'like'; value: string }
  /** true: IS NULL, false: IS NOT NULL. */
  | { field: string; op: 'null'; value: boolean }
  /** `q=` (faz-16/01): every word is in one of `fields` (case-insensitive contains). */
  | { field: typeof SEARCH_FIELD; op: 'search'; value: string[]; fields: string[] };

/** Field name of the search condition; never a real field. */
export const SEARCH_FIELD = '$q';
/** At most this many words of `q=` are used, each at most SEARCH_WORD_MAX long. */
export const SEARCH_WORDS = 8;
const SEARCH_WORD_MAX = 100;

export interface SortKey {
  field: string;
  dir?: 'asc' | 'desc';
}

export interface ListQuery {
  /** Equality filters; null means IS NULL. */
  filter?: Record<string, Scalar | null>;
  where?: Condition[];
  sort?: SortKey | SortKey[];
  limit?: number;
  offset?: number;
  /** Only records with an open assignment of the caller (`_assigned=me`, faz-15/02a). */
  assignedToMe?: boolean;
}

export const LIST_LIMIT = { default: 50, max: 500 } as const;

export const QUERY_CODES = {
  QL001: { title: 'unknown field', hint: "filter and sort on fields listed by 'specdesk schema'" },
  QL002: { title: 'unknown operator', hint: `operators: ${FILTER_OPS.join(' ')}` },
  QL003: { title: 'operator not allowed for this field', hint: 'like works on text fields only' },
  QL004: { title: 'invalid value', hint: 'give a value of the field type' },
  QL005: { title: 'invalid paging', hint: `limit 1..${LIST_LIMIT.max}, offset >= 0` },
  QL006: {
    title: 'invalid aggregate',
    hint: 'group=<field>[&by=day|week|month|quarter|year]&count&sum|avg|min|max=<number field>',
  },
  QL007: { title: 'nothing to search', hint: "add 'search: [fields]' to the object" },
} as const;
export type QueryCode = keyof typeof QUERY_CODES;

/** A problem in a query string parameter; `target` is the parameter as written. */
export interface QueryIssue {
  target: string;
  code: QueryCode;
  message: string;
  hint: string;
}

export function formatQueryIssue(i: QueryIssue): string {
  return `${i.target} ${i.code} ${i.message}\n  hint: ${i.hint}`;
}

/** Type of each queryable column: system columns plus scalar fields. */
type ValueKind = FieldType | 'uuid';
const SYSTEM: Record<string, ValueKind> = {
  id: 'uuid',
  record_name: 'text',
  created_at: 'datetime',
  created_by: 'uuid',
  updated_at: 'datetime',
  updated_by: 'uuid',
  version: 'int',
};
const TEXTUAL = new Set<ValueKind>(['text', 'longtext', 'select']);
const RESERVED_PARAMS = new Set<string>(LIST_PARAMS);

/** Fields a list may filter and sort on, with their value kind. */
export function queryableFields(object: ObjectDef): Map<string, ValueKind> {
  const out = new Map<string, ValueKind>(Object.entries(SYSTEM));
  for (const f of object.fields) {
    if (f.type === 'table' || f.type === 'attachment') continue;
    out.set(f.name, f.type === 'link' ? 'uuid' : f.type);
  }
  return out;
}

const DECIMAL = /^-?\d+(\.\d+)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Converts query text to the field's value type; undefined when invalid. */
function typed(kind: ValueKind, raw: string, options?: string[]): Scalar | undefined {
  switch (kind) {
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
    case 'uuid':
      return isUuid(raw) ? raw : undefined;
    case 'select':
      return !options || options.includes(raw) ? raw : undefined;
    default:
      return raw;
  }
}

const EXPECT: Partial<Record<ValueKind, string>> = {
  int: 'an integer',
  decimal: 'a number like 12.50',
  money: 'a number like 12.50',
  bool: 'true or false',
  date: 'a date YYYY-MM-DD',
  datetime: 'a UTC time like 2026-01-31T09:00:00Z',
  uuid: 'an id (UUID)',
};

/**
 * Parses query string parameters (D-031): `field=v`, `field[op]=v`, `sort=-a,b`,
 * `limit`, `offset`, `_assigned=me`. Returns the query, or every issue found.
 */
export function parseQuery(
  object: ObjectDef,
  params: URLSearchParams | Record<string, string | string[]>,
): ListQuery | QueryIssue[] {
  const fields = queryableFields(object);
  const options = new Map(
    object.fields.flatMap((f) => (f.options ? [[f.name, f.options.map((o) => o.value)]] : [])),
  );
  const entries: [string, string][] =
    params instanceof URLSearchParams
      ? [...params.entries()]
      : Object.entries(params).flatMap(([k, v]) =>
          (Array.isArray(v) ? v : [v]).map((x): [string, string] => [k, x]),
        );
  const issues: QueryIssue[] = [];
  const where: Condition[] = [];
  const query: ListQuery = {};
  const issue = (target: string, code: QueryCode, message: string, hint?: string): void => {
    issues.push({ target, code, message, hint: hint ?? QUERY_CODES[code].hint });
  };
  const unknownField = (target: string, name: string): void =>
    issue(target, 'QL001', `unknown field '${name}'`, didYouMean(name, [...fields.keys()]));

  for (const [key, raw] of entries) {
    if (key === 'q') {
      const words = raw.split(/\s+/).filter(Boolean).slice(0, SEARCH_WORDS);
      const fields = searchFields(object);
      if (!words.length) continue;
      if (!fields.length)
        issue(
          key,
          'QL007',
          `${object.name} has no fields to search`,
          "add 'search: [fields]' to the object",
        );
      else if (words.some((w) => w.length > SEARCH_WORD_MAX))
        issue(key, 'QL004', `a word in q is longer than ${SEARCH_WORD_MAX} characters`);
      else where.push({ field: SEARCH_FIELD, op: 'search', value: words, fields });
      continue;
    }
    if (key === '_assigned') {
      if (raw === 'me') query.assignedToMe = true;
      else issue(key, 'QL004', `'${raw}' is not valid for _assigned`, 'use _assigned=me');
      continue;
    }
    if (RESERVED_PARAMS.has(key)) {
      if (key === 'sort') {
        const keys: SortKey[] = [];
        for (const part of raw.split(',').filter(Boolean)) {
          const desc = part.startsWith('-');
          const name = desc ? part.slice(1) : part;
          if (!fields.has(name)) unknownField(key, name);
          else keys.push(desc ? { field: name, dir: 'desc' } : { field: name, dir: 'asc' });
        }
        query.sort = keys;
      } else {
        const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
        const max = key === 'limit' ? LIST_LIMIT.max : Number.MAX_SAFE_INTEGER;
        const min = key === 'limit' ? 1 : 0;
        if (!(n >= min && n <= max)) issue(key, 'QL005', `invalid ${key} '${raw}'`);
        else query[key as 'limit' | 'offset'] = n;
      }
      continue;
    }
    const m = /^([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)?)(?:\[([a-z]*)\])?$/.exec(key);
    const name = m?.[1] ?? key;
    const op = m?.[2] ?? 'eq';
    if (!m || !fields.has(name)) {
      unknownField(key, name);
      continue;
    }
    if (!(FILTER_OPS as readonly string[]).includes(op)) {
      issue(key, 'QL002', `unknown operator '${op}'`, didYouMean(op, FILTER_OPS));
      continue;
    }
    const kind = fields.get(name)!;
    const value = (text: string): Scalar | undefined => {
      const v = typed(kind, text, options.get(name));
      if (v === undefined) {
        const opts = options.get(name);
        issue(
          key,
          'QL004',
          `'${text}' is not valid for ${name}`,
          opts ? `options: ${opts.join(', ')}` : `expected ${EXPECT[kind] ?? 'text'}`,
        );
      }
      return v;
    };
    switch (op as FilterOp) {
      case 'null':
        if (raw !== 'true' && raw !== 'false') {
          issue(key, 'QL004', `'${raw}' is not valid for [null]`, 'use true or false');
        } else where.push({ field: name, op: 'null', value: raw === 'true' });
        break;
      case 'like':
        if (!TEXTUAL.has(kind)) {
          issue(key, 'QL003', `like is not allowed on ${kind} field '${name}'`);
        } else where.push({ field: name, op: 'like', value: raw });
        break;
      case 'in': {
        const vals = raw.split(',').map(value);
        if (vals.every((v) => v !== undefined)) {
          where.push({ field: name, op: 'in', value: vals as Scalar[] });
        }
        break;
      }
      default: {
        if (kind === 'bool' && op !== 'eq' && op !== 'ne') {
          issue(key, 'QL003', `${op} is not allowed on bool field '${name}'`, 'use eq or ne');
          break;
        }
        const v = value(raw);
        if (v !== undefined) where.push({ field: name, op: op as 'eq', value: v });
      }
    }
  }
  if (issues.length) return issues;
  if (where.length) query.where = where;
  return query;
}
