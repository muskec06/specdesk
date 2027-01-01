// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  FILTER_OPS,
  LIST_OPS,
  isListOp,
  listOpProblem,
  LIST_PARAMS,
  parseGroupBy,
  type DatePart,
  type DateUnit,
  linkFilterField,
  systemFilterFields,
  didYouMean,
  filterField,
  filterProblem,
  daySpans,
  filterValue,
  searchFields,
  type FieldType,
  type FilterField,
  type Span,
  type FilterContext,
  type FilterOp,
  type ObjectDef,
} from '@specdesk/spec';

export { FILTER_OPS, type FilterOp };

export type Scalar = string | number | boolean;

/** One condition; conditions are combined with AND. */
export type Condition =
  | { field: string; op: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte'; value: Scalar }
  | { field: string; op: 'in'; value: Scalar[] }
  /** A multiselect that holds any of them. */
  | { field: string; op: 'has'; value: string[] }
  /** Case-insensitive; `*` is the wildcard, no `*` means "contains". */
  | { field: string; op: 'like'; value: string }
  /** Datetimes on days (D-246): in one of them, or with `not` in none. */
  | { field: string; op: 'days'; value: Span[]; not?: boolean }
  /** States the record was ever in by its history, or with `not` in none of them (D-347). */
  | { field: string; op: 'was'; value: string[]; not?: boolean }
  /** Parts of a date as the groups of charts have them, on the clock of `zone`. */
  | { field: string; op: 'part'; part: DatePart; value: string[]; zone?: string }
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
  /** Without the parts of records a corrected one replaced (`_current=true`, faz-45/01c). */
  current?: boolean;
  /** Deleted records instead, last deleted first, for who may delete them (faz-21/02a). */
  deleted?: boolean;
  /**
   * One level of a tree (faz-22/04): the records whose link `field` is `under`, or without it
   * those that stand at the top: no parent, or one that this query does not show.
   */
  tree?: { field: string; under?: string };
  /** In groups, each with its number of records (`_group=-starts_at:month`, faz-29/03c). */
  group?: { field: string; by?: DateUnit; desc?: true };
  /** Number fields to add up over all records of the query, and in each group (`_totals=a,b`). */
  totals?: string[];
}

export const LIST_LIMIT = { default: 50, max: 500 } as const;

export const QUERY_CODES = {
  QL001: { title: 'unknown field', hint: "filter and sort on fields listed by 'specdesk schema'" },
  QL002: {
    title: 'unknown operator',
    hint: `operators: ${[...FILTER_OPS, ...LIST_OPS].join(' ')}`,
  },
  QL003: { title: 'operator not allowed for this field', hint: 'like works on text fields only' },
  QL004: { title: 'invalid value', hint: 'give a value of the field type' },
  QL005: { title: 'invalid paging', hint: `limit 1..${LIST_LIMIT.max}, offset >= 0` },
  QL006: {
    title: 'invalid aggregate',
    hint: 'group=<field>[&by=day|week|month|quarter|year|weekday|hour][&_stack=<field>][&_top=<n>][&_across=<field>[:<unit>]]&count&sum|avg|min|max=<number field>; or _reached=<workflow field>, or _points=<x>,<y>',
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

type ValueKind = FieldType | 'uuid';
const RESERVED_PARAMS = new Set<string>(LIST_PARAMS);

/** Fields a list may filter and sort on, with their value kind. */
export function queryableFields(object: ObjectDef): Map<string, ValueKind> {
  const out = new Map<string, ValueKind>(
    Object.entries(systemFilterFields(object)).map(([k, f]) => [
      k,
      f.type === 'link' ? 'uuid' : f.type,
    ]),
  );
  for (const f of object.fields) {
    if (f.type === 'table' || f.type === 'attachment') continue;
    out.set(f.name, f.type === 'link' ? 'uuid' : f.type);
  }
  return out;
}

/**
 * Parses query string parameters (D-031): `field=v`, `field[op]=v`, `sort=-a,b`,
 * `limit`, `offset`, `_assigned=me`, `_group=status`,
 * `_totals=amount`. `ctx` gives `$user` and `$now` their values (D-194).
 * Returns the query, or every issue found.
 */
export function parseQuery(
  object: ObjectDef,
  params: URLSearchParams | Record<string, string | string[]>,
  ctx: FilterContext = {},
  /**
   * `rule`: a row rule, over links as the object has them (D-278). Else the objects of the app as
   * the caller sees them, for filters over links (D-355); none: fields of the object only.
   */
  over: 'rule' | readonly ObjectDef[] = [],
): ListQuery | QueryIssue[] {
  const fields = queryableFields(object);
  const rule = over === 'rule';
  const objects = over === 'rule' ? [] : over;
  const linked: Record<string, FilterField> = { ...(rule ? object.linked : {}) };
  for (const [path, l] of Object.entries(linked))
    fields.set(path, l.type === 'link' ? 'uuid' : (l.type as ValueKind));
  const entries: [string, string][] =
    params instanceof URLSearchParams
      ? [...params.entries()]
      : Object.entries(params).flatMap(([k, v]) =>
          (Array.isArray(v) ? v : [v]).map((x): [string, string] => [k, x]),
        );
  const issues: QueryIssue[] = [];
  const where: Condition[] = [];
  const query: ListQuery = {};
  const at = { timezone: object.timezone, ...ctx };
  const issue = (target: string, code: QueryCode, message: string, hint?: string): void => {
    issues.push({ target, code, message, hint: hint ?? QUERY_CODES[code].hint });
  };
  /** A link takes the id; by name it is a question to the record behind it. */
  const byName = (name: string, op: string, raw: string, to?: string): string | undefined => {
    const target = to === undefined ? undefined : objects.find((o) => o.name === to);
    if (!target) return undefined;
    const title = target.fields.find((f) => f.name === target.title_field)?.name;
    if (!title || name.split('.').length > 2) return `a link takes the id of the ${target.name}`;
    const value = /[&#%+]/.test(raw) ? encodeURIComponent(raw) : raw;
    return `a link takes an id; by name: ${name}.${title}${op === 'eq' ? '' : `[${op}]`}=${value}`;
  };
  const unknownField = (target: string, name: string): void => {
    const way = rule ? [] : name.split('.').slice(0, -1);
    const other = way.reduce<ObjectDef | undefined>((at, link) => {
      const to = at?.fields.find((f) => f.name === link && f.type === 'link')?.to;
      return objects.find((o) => o.name === to);
    }, object);
    const names =
      way.length && other
        ? other.fields
            .map((f) => `${way.join('.')}.${f.name}`)
            .filter((p) => linkFilterField(objects, object, p))
        : [...fields.keys()];
    issue(target, 'QL001', `unknown field '${name}'`, didYouMean(name, names));
  };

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
    if (key === '_current') {
      if (!object.workflow?.amend && !object.fields.some((f) => f.revisable))
        issue(key, 'QL004', `no record of ${object.name} is ever replaced`, 'leave it out');
      else if (raw === 'true') query.current = true;
      else issue(key, 'QL004', `'${raw}' is not valid for _current`, 'use _current=true');
      continue;
    }
    if (key === '_assigned') {
      if (raw === 'me') query.assignedToMe = true;
      else issue(key, 'QL004', `'${raw}' is not valid for _assigned`, 'use _assigned=me');
      continue;
    }
    if (key === '_group') {
      const g = parseGroupBy(raw);
      if (/^-?[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,2}(:(day|week|month|quarter|year))?$/.test(raw))
        query.group = g;
      else
        issue(
          key,
          'QL004',
          `'${raw}' is not valid for _group`,
          'use a field, or a date as due:month',
        );
      continue;
    }
    if (key === '_totals') {
      const names = [...new Set(raw.split(',').filter(Boolean))];
      for (const name of names) {
        const type = fields.get(name);
        if (!type) unknownField(key, name);
        else if (type !== 'int' && type !== 'decimal' && type !== 'money')
          issue(key, 'QL003', `'${name}' is not a number field`, 'totals add up number fields');
      }
      if (names.length) query.totals = names;
      continue;
    }
    if (RESERVED_PARAMS.has(key)) {
      if (key === 'sort') {
        const keys: SortKey[] = [];
        for (const part of raw.split(',').filter(Boolean)) {
          const desc = part.startsWith('-');
          const name = desc ? part.slice(1) : part;
          if (!fields.has(name)) unknownField(key, name);
          else if (fields.get(name) === 'multiselect')
            issue(
              key,
              'QL003',
              `cannot sort by multiselect field '${name}'`,
              'sort by another field',
            );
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
    // The rules of a role may go further than filters people write.
    const m = (
      rule
        ? /^([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*)(?:\[([a-z]*)\])?$/
        : /^([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){0,2})(?:\[([a-z]*)\])?$/
    ).exec(key);
    const name = m?.[1] ?? key;
    const op = m?.[2] ?? 'eq';
    const far = m && !fields.has(name) ? linkFilterField(objects, object, name) : undefined;
    if (far) linked[name] = far;
    if (!m || !(far || fields.has(name))) {
      unknownField(key, name);
      continue;
    }
    // A row rule is also asked of a single record, without its history.
    if (!rule && isListOp(op)) {
      const problem = listOpProblem(object, name, far ?? filterField(object, name)!, op, raw);
      const value = raw.split(',');
      if (problem)
        issue(key, problem.kind === 'op' ? 'QL003' : 'QL004', problem.message, problem.hint);
      else if (op === 'was' || op === 'never')
        where.push({ field: name, op: 'was', value, ...(op === 'never' ? { not: true } : {}) });
      else
        where.push({
          field: name,
          op: 'part',
          part: op,
          value,
          ...(at.timezone ? { zone: at.timezone } : {}),
        });
      continue;
    }
    if (!(FILTER_OPS as readonly string[]).includes(op)) {
      issue(key, 'QL002', `unknown operator '${op}'`, didYouMean(op, FILTER_OPS));
      continue;
    }
    const field = linked[name] ?? filterField(object, name)!;
    const problem = filterProblem(name, field, op as FilterOp, raw);
    if (problem) {
      const hint = problem.kind === 'op' || !raw ? problem.hint : byName(name, op, raw, field.to);
      issue(key, problem.kind === 'op' ? 'QL003' : 'QL004', problem.message, hint ?? problem.hint);
      continue;
    }
    const value = (text: string): Scalar => filterValue(field, text, at)!;
    const spans =
      op === 'null' ? undefined : daySpans(field, op === 'in' ? raw.split(',') : [raw], at);
    if (spans) {
      const { from, to } = spans[0]!;
      if (op === 'gte' || op === 'lt') where.push({ field: name, op, value: from });
      else if (op === 'gt') where.push({ field: name, op: 'gte', value: to! });
      else if (op === 'lte') where.push({ field: name, op: 'lt', value: to! });
      else
        where.push({
          field: name,
          op: 'days',
          value: spans,
          ...(op === 'ne' ? { not: true } : {}),
        });
      continue;
    }
    switch (op as FilterOp) {
      case 'null':
        where.push({ field: name, op: 'null', value: raw === 'true' });
        break;
      case 'like':
        where.push({ field: name, op: 'like', value: raw });
        break;
      case 'in':
        where.push({ field: name, op: 'in', value: raw.split(',').map(value) });
        break;
      case 'has':
        where.push({ field: name, op: 'has', value: raw.split(',') });
        break;
      default:
        where.push({ field: name, op: op as 'eq', value: value(raw) });
    }
  }
  if (issues.length) return issues;
  if (where.length) query.where = where;
  return query;
}
