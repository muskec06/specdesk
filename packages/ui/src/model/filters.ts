// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * List query state as query-language text (D-031): filters, sort and paging are read from and
 * written to the same string the API, the URL and `render --text` use.
 */
import {
  FILTER_OPS,
  isListOp,
  filterRefs,
  daySpans,
  farField,
  filterField,
  linkFilterField,
  meetsSpans,
  parseGroupBy,
  resolveFilter,
  timeParts,
  type Field,
  type FilterContext,
  type FilterOp,
  type ListOp,
  type ObjectDef,
  type ViewDef,
} from '@specdesk/spec/browser';
import { t, type Lang } from '../i18n.js';

export { FILTER_OPS, type FilterOp };

export interface Filter {
  field: string;
  op: FilterOp | ListOp;
  /** As written in the query, e.g. `2027-01-01`, `draft,sent`, `true`. */
  value: string;
}

const RESERVED_KEYS = new Set(['sort', 'limit', 'offset', 'q']);
/** Not filters: paging, sort and view state of the page (`_at`, `_mode`, ...). */
const RESERVED = { has: (k: string) => RESERVED_KEYS.has(k) || k.startsWith('_') };
const ORDERED: FilterOp[] = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'null'];

/** Operators the filter bar offers for a field type (the API accepts the same ones). */
export function operatorsFor(type: Field['type']): FilterOp[] {
  switch (type) {
    case 'text':
    case 'longtext':
      return ['like', 'eq', 'ne', 'null'];
    case 'select':
      return ['eq', 'ne', 'in', 'null'];
    case 'multiselect':
      return ['has', 'null'];
    case 'bool':
      return ['eq'];
    case 'int':
    case 'decimal':
    case 'money':
    case 'date':
    case 'datetime':
      return ORDERED;
    default:
      return [];
  }
}

/** Fields the filter bar offers; links wait for the link picker (faz-3/07). */
export function filterableFields(def: ObjectDef): Field[] {
  return def.fields.filter((f) => !f.hidden && operatorsFor(f.type).length > 0);
}

/**
 * Fields over links the filter bar offers beside those of the record: the ones the view names
 * as a column, on its cards or as a group (D-355).
 */
export function farFilterFields(
  objects: readonly ObjectDef[],
  def: ObjectDef,
  view: ViewDef | undefined,
): Field[] {
  if (!view) return [];
  const v = view as Partial<Record<'columns' | 'card' | 'show' | 'group_by', unknown>> & {
    cards?: { show?: string[] };
  };
  const names = [v.columns, v.card, v.show, v.cards?.show, v.group_by]
    .flat()
    .map((x) => (typeof x === 'string' ? parseGroupBy(x).field : (x as { field?: string })?.field));
  return [...new Set(names)].flatMap((n) => {
    if (!n || !linkFilterField(objects, def, n)) return [];
    const { field } = farField(objects, def, n)!;
    return operatorsFor(field.type).length ? [field] : [];
  });
}

const params = (query: string) => new URLSearchParams(query.replace(/^\?/, ''));
const text = (p: URLSearchParams) =>
  p.toString().replace(/%2C/g, ',').replace(/%5B/g, '[').replace(/%5D/g, ']');

export function filterKey(f: Pick<Filter, 'field' | 'op'>): string {
  return f.op === 'eq' ? f.field : `${f.field}[${f.op}]`;
}

/** Filters in the order they were written. */
export function parseFilters(query: string): Filter[] {
  const out: Filter[] = [];
  for (const [key, value] of params(query)) {
    if (RESERVED.has(key)) continue;
    const m = /^([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){0,2})(?:\[([a-z]+)\])?$/.exec(key);
    const op = (m?.[2] ?? 'eq') as Filter['op'];
    if (m && (isListOp(op) || FILTER_OPS.includes(op))) out.push({ field: m[1]!, op, value });
  }
  return out;
}

/** Adds a filter and goes back to the first page. */
export function addFilter(query: string, f: Filter): string {
  const p = params(query);
  p.delete('offset');
  p.append(filterKey(f), f.value);
  return text(p);
}

/** Removes the `index`-th filter (as parseFilters lists them), or all with `index` undefined. */
export function removeFilter(query: string, index?: number): string {
  const p = params(query);
  const next = new URLSearchParams();
  let i = 0;
  for (const [k, v] of p) {
    if (k === 'offset') continue;
    if (!RESERVED.has(k) && (index === undefined || i++ === index)) continue;
    next.append(k, v);
  }
  return text(next);
}

/** The words of `q=` (faz-16/01b), as typed. */
export function searchOf(query: string): string {
  return params(query).get('q') ?? '';
}

/** Sets or clears `q=` and goes back to the first page; blanks only clear it. */
export function setSearch(query: string, words: string): string {
  const p = params(query);
  p.delete('offset');
  if (words.trim()) p.set('q', words.trim());
  else p.delete('q');
  return text(p);
}

/** The list shows only records with an open assignment for the user (`_assigned=me`). */
export function assignedToMe(query: string): boolean {
  return params(query).get('_assigned') === 'me';
}

/** Turns `_assigned=me` on or off and goes back to the first page. */
export function toggleAssigned(query: string): string {
  const p = params(query);
  p.delete('offset');
  if (p.get('_assigned') === 'me') p.delete('_assigned');
  else p.set('_assigned', 'me');
  return text(p);
}

export type SortDir = 'asc' | 'desc';

/** Direction of `field` in the sort, if it sorts by it. */
export function sortOf(query: string, field: string): SortDir | undefined {
  for (const key of (params(query).get('sort') ?? '').split(',')) {
    if (key === field) return 'asc';
    if (key === `-${field}`) return 'desc';
  }
  return undefined;
}

/**
 * Header click: ascending, then descending, then no sort; one column at a time. With
 * `none: false` (a view has a default sort) it only flips between ascending and descending.
 */
export function toggleSort(query: string, field: string, none = true): string {
  const p = params(query);
  p.delete('offset');
  const now = (p.get('sort') ?? '').split(',')[0];
  if (now === field) p.set('sort', `-${field}`);
  else if (now === `-${field}` && none) p.delete('sort');
  else p.set('sort', field);
  return text(p);
}

/** The query sorted by one key (`field` or `-field`); '' goes back to the default order. */
export function setSort(query: string, key: string): string {
  const p = params(query);
  p.delete('offset');
  if (key) p.set('sort', key);
  else p.delete('sort');
  return text(p);
}

/** The query at another page offset (0 drops the parameter). */
export function pageQuery(query: string, offset: number): string {
  const p = params(query);
  if (offset > 0) p.set('offset', String(offset));
  else p.delete('offset');
  return text(p);
}

/** The user's query with a view's default sort and page size where the user gave none. */
export function withDefaults(query: string, d: { sort?: string; limit?: number }): string {
  const p = params(query);
  if (d.sort && !p.has('sort')) p.set('sort', d.sort);
  if (d.limit && !p.has('limit')) p.set('limit', String(d.limit));
  return text(p);
}

/** A dynamic filter value (D-194) in words: `$user` → "me", `$now-4h` → "now − 4 h". */
export function dynamicText(value: string, lang: Lang): string {
  if (value === '$user') return t('value.me', lang);
  const p = timeParts(value);
  if (!p) return value;
  if (p.base !== 'now' && p.base !== 'today') {
    const back = p.sign === '-' && p.n === 1;
    const period = t(`period.${back ? 'last' : 'this'}_${p.base}`, lang).toLocaleLowerCase(lang);
    const start = t('value.start', lang, { period });
    return back || !p.n ? start : `${start} ${p.sign === '-' ? '−' : '+'} ${p.n}`;
  }
  const base = t(p.base === 'now' ? 'value.now' : 'value.today', lang);
  if (!p.unit) return base;
  return `${base} ${p.sign === '-' ? '−' : '+'} ${p.n} ${t(`unit.${p.unit}`, lang)}`;
}

const NUMBERS = new Set(['int', 'decimal', 'money']);

/** Whether a record's values meet a filter (form rules, D-052); same operators as the API. */
export function matches(
  filter: string,
  values: Record<string, unknown>,
  def?: ObjectDef,
  ctx: FilterContext = {},
): boolean {
  const at = { timezone: def?.timezone, ...ctx };
  const literal = def ? resolveFilter(def, params(filter), ctx).toString() : filter;
  return parseFilters(literal).every((f) => {
    const v = values[f.field];
    const empty = v === undefined || v === null || String(v) === '';
    const s = empty ? '' : String(v);
    const type = def && filterField(def, f.field);
    const spans = type && daySpans(type, f.value.split(','), at);
    // `300` and `300.0000` are one amount, as in the database.
    const same = (x: string) =>
      s === x ||
      (!empty && x !== '' && NUMBERS.has(String(type && type.type)) && Number(s) === Number(x));
    if (spans) return meetsSpans(empty ? undefined : s, f.op, spans);
    switch (f.op) {
      case 'null':
        return empty === (f.value === 'true');
      case 'eq':
        return same(f.value);
      case 'ne':
        return !same(f.value);
      case 'in':
        return f.value.split(',').some(same);
      case 'has':
        return Array.isArray(v) && f.value.split(',').some((x) => v.includes(x));
      // Asked of the server only: a record alone does not know its history.
      case 'was':
      case 'never':
      case 'weekday':
      case 'hour':
        return false;
      case 'like':
        return s.toLowerCase().includes(f.value.replace(/\*/g, '').toLowerCase());
      default: {
        if (empty) return false;
        const a = Number(s);
        const b = Number(f.value);
        const c = Number.isNaN(a) || Number.isNaN(b) ? s.localeCompare(f.value) : a - b;
        return f.op === 'gt' ? c > 0 : f.op === 'gte' ? c >= 0 : f.op === 'lt' ? c < 0 : c <= 0;
      }
    }
  });
}

/**
 * Links to empty when `name` changes to `value`: their filter names that field (`{customer}`),
 * so what was picked before no longer fits (the server would refuse it, DV013).
 */
export function clearedLinks(
  fields: readonly Field[],
  name: string,
  value: unknown,
  values: Record<string, unknown>,
): Record<string, null> {
  if (value === values[name]) return {};
  return Object.fromEntries(
    fields
      .filter((f) => f.type === 'link' && f.name !== name && values[f.name])
      .filter((f) => {
        // A copy comes with its link.
        const by = (n: string) =>
          n === name || fields.find((x) => x.name === n)?.fetch?.startsWith(`${name}.`);
        return filterRefs(f.filter).some(by);
      })
      .map((f) => [f.name, null]),
  );
}
