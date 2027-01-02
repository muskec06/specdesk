// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Filters and conditions as field, comparison and value (faz-19/03c, D-211). Two texts are read
 * and written: query text (`status=open&due[lt]=$now`) and the expression of a transition's `if`
 * (`total > 0 and status = "open"`). What does not fit this form stays text.
 *
 * A value is query text in both: `$user`, `$today-7d`, `{field}` for another field of the record.
 */
import {
  FILTER_OPS,
  filterRef,
  filterTerms,
  humanize,
  parseExpr,
  timeParts,
  type Expr,
  type FilterOp,
  type ObjectDef,
  type SignalDef,
} from '@specdesk/spec/browser';
import { label as i18nLabel, type Lang } from '../i18n.js';
import type { FieldRow } from './object-editor.js';
import { fieldOf } from './views.js';

export type Syntax = 'query' | 'expr';

export interface Condition {
  field: string;
  op: FilterOp;
  value: string;
  /** The text as it was read; a condition nobody touched is written back as it was. */
  raw?: string;
}

/** What the editor knows about a field. */
export interface CondField {
  name: string;
  label: string;
  type: string;
  options?: { value: string; label: string }[];
  to?: string;
  /** Typed in percent (D-414). */
  percent?: true;
}

const NUMBERS = ['int', 'decimal', 'money'];
const OPTIONS = ['select', 'multiselect'];
const DATES = ['date', 'datetime'];

/** Fields of an object a condition can name; tables and attachments cannot be compared. */
export function condFields(rows: FieldRow[], lang: Lang, system = true): CondField[] {
  const optionOf = (o: unknown) => {
    if (typeof o !== 'object' || o === null)
      return { value: String(o), label: humanize(String(o)) };
    const x = o as { value: unknown; label?: Parameters<typeof i18nLabel>[0] | undefined };
    return {
      value: String(x.value),
      label: x.label ? i18nLabel(x.label, lang) : humanize(String(x.value)),
    };
  };
  const own = rows
    .filter((r) => r.type && r.type !== 'table' && r.type !== 'attachment')
    .map((r) => ({
      name: r.name,
      label: r.label || r.labelFallback || humanize(r.name),
      type: r.type,
      ...(OPTIONS.includes(r.type) ? { options: r.optionItems.map(optionOf) } : {}),
      ...(r.settings['to'] ? { to: r.settings['to'] } : {}),
      ...(r.settings['format'] === 'percent' ? { percent: true as const } : {}),
    }));
  if (!system) return own;
  const extra = ['created_at', 'created_by', 'updated_at', 'updated_by'].flatMap((n) => {
    if (own.some((x) => x.name === n)) return [];
    const f = fieldOf({ fields: [] } as unknown as ObjectDef, n, lang);
    return [
      { name: n, label: i18nLabel(f.label, lang), type: f.type, ...(f.to ? { to: f.to } : {}) },
    ];
  });
  return [...own, ...extra];
}

/**
 * Fields of linked records for a row rule (D-278): one link away, and people two links away
 * (`session.trainer.user`), as a list of everything two links away is too long.
 */
export function linkedCondFields(rows: FieldRow[], objects: ObjectDef[], lang: Lang): CondField[] {
  const of = (
    object: string | undefined,
    name: string,
    label: string,
    deep: boolean,
  ): CondField[] =>
    (objects.find((o) => o.name === object)?.fields ?? []).flatMap((f) => {
      if (f.type === 'table' || f.type === 'attachment') return [];
      const x = {
        name: `${name}.${f.name}`,
        label: `${label} → ${i18nLabel(f.label, lang)}`,
        type: f.type,
        ...(f.options
          ? { options: f.options.map((o) => ({ value: o.value, label: i18nLabel(o.label, lang) })) }
          : {}),
        ...(f.to ? { to: f.to } : {}),
      };
      return [
        ...(deep || f.to === 'user' ? [x] : []),
        ...(deep && f.type === 'link' && f.to !== 'user' ? of(f.to, x.name, x.label, false) : []),
      ];
    });
  return rows
    .filter((r) => r.type === 'link' && r.settings['to'] !== 'user')
    .flatMap((r) =>
      of(r.settings['to'], r.name, r.label || r.labelFallback || humanize(r.name), true),
    );
}

/** Fields of this record a link filter can compare with: not worked out on save, same kind of value. */
export const refFields = (rows: FieldRow[], self: string, lang: Lang): CondField[] =>
  condFields(
    rows.filter(
      (r) =>
        r.name !== self &&
        !r.settings['computed'] &&
        !String(r.settings['fetch'] ?? '').startsWith(`${self}.`),
    ),
    lang,
    false,
  );

const kind = (type: string) =>
  NUMBERS.includes(type)
    ? 'number'
    : DATES.includes(type) || type === 'link' || type === 'multiselect'
      ? type
      : 'text';

/** Those of `refs` whose value fits `f`. */
export const fittingRefs = (f: CondField, refs: CondField[]): CondField[] =>
  refs.filter(
    (r) =>
      r.name !== f.name &&
      r.type !== 'multiselect' &&
      kind(r.type) === kind(f.type) &&
      r.to === f.to,
  );

/** Comparisons offered for a field; `now` stays in the list even if it is an unusual one. */
export function condOps(
  f: CondField | undefined,
  o: { syntax: Syntax; like: boolean; refs: CondField[] },
  now?: FilterOp,
): FilterOp[] {
  const pick = (): FilterOp[] => {
    if (!f) return ['eq', 'ne', 'null'];
    if (f.type === 'bool') return ['eq'];
    if (f.type === 'multiselect') return o.syntax === 'query' ? ['has', 'null'] : ['null'];
    if (NUMBERS.includes(f.type) || DATES.includes(f.type))
      return ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'null'];
    if (f.type === 'link')
      // A record's id differs in every database, so a spec rarely names one.
      return f.to === 'user' || fittingRefs(f, o.refs).length ? ['eq', 'ne', 'null'] : ['null'];
    if (f.type === 'select')
      return o.syntax === 'query' ? ['eq', 'ne', 'in', 'null'] : ['eq', 'ne', 'null'];
    return o.syntax === 'query' && o.like ? ['eq', 'ne', 'like', 'null'] : ['eq', 'ne', 'null'];
  };
  const ops = pick();
  return now && !ops.includes(now) ? [...ops, now] : ops;
}

/** The value a new condition starts with; '' while the person has to give one. */
export function firstValue(f: CondField | undefined, op: FilterOp): string {
  if (op === 'null') return 'true';
  if (f?.type === 'bool') return 'true';
  return f?.type === 'link' && f.to === 'user' ? '$user' : '';
}

/** Conditions of a text; undefined when it says more than a list of them can. */
export function parseConditions(text: string, syntax: Syntax): Condition[] | undefined {
  if (!text.trim()) return [];
  return syntax === 'query' ? parseQuery(text) : parseExpression(text);
}

function parseQuery(text: string): Condition[] | undefined {
  const out: Condition[] = [];
  for (const x of filterTerms(text)) {
    if (x.key === undefined || !(FILTER_OPS as readonly string[]).includes(x.op)) return undefined;
    // A plus in a query is a space; in `$now+4h` it is meant as written.
    const value = timeParts(x.value) ? x.value.replace(' ', '+') : x.value;
    out.push({ field: x.field, op: x.op as FilterOp, value, raw: x.text });
  }
  return out;
}

const EXPR_OPS: Partial<Record<FilterOp, string>> = {
  eq: '=',
  ne: '!=',
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
};

function parseExpression(text: string): Condition[] | undefined {
  try {
    const cuts: number[] = [];
    let e: Expr = parseExpr(text);
    while (e.k === 'bin' && e.op === 'and') {
      cuts.unshift(e.pos);
      e = e.l;
    }
    const parts = [0, ...cuts.map((c) => c + 3)].map((from, i) =>
      text.slice(from, cuts[i] ?? text.length).trim(),
    );
    const out: Condition[] = [];
    for (const raw of parts) {
      const c = exprCondition(parseExpr(raw));
      if (!c) return undefined;
      out.push({ ...c, raw });
    }
    return out;
  } catch {
    return undefined;
  }
}

function exprCondition(e: Expr): Condition | undefined {
  if (e.k === 'ref' && !e.table) return { field: e.name, op: 'eq', value: 'true' };
  if (e.k === 'not')
    return e.e.k === 'ref' && !e.e.table
      ? { field: e.e.name, op: 'eq', value: 'false' }
      : undefined;
  if (e.k !== 'bin' || e.l.k !== 'ref' || e.l.table || e.l.name.startsWith('$')) return undefined;
  const op = (Object.keys(EXPR_OPS) as FilterOp[]).find((k) => EXPR_OPS[k] === e.op);
  if (!op) return undefined;
  const field = e.l.name;
  if (e.r.k === 'null')
    return op === 'eq' || op === 'ne'
      ? { field, op: 'null', value: String(op === 'eq') }
      : undefined;
  const value = exprValue(e.r);
  return value === undefined ? undefined : { field, op, value };
}

function exprValue(e: Expr): string | undefined {
  switch (e.k) {
    case 'num':
    case 'bool':
      return String(e.v);
    case 'str':
      // A text that would read as something else here stays in the text form.
      return /^[${]/.test(e.v) || !e.v ? undefined : e.v;
    case 'neg':
      return e.e.k === 'num' ? `-${e.e.v}` : undefined;
    case 'ref':
      return e.table ? undefined : e.name.startsWith('$') ? e.name : `{${e.name}}`;
    case 'call':
      return !e.args.length && (e.fn === 'now' || e.fn === 'today') ? `$${e.fn}` : undefined;
    default:
      return undefined;
  }
}

/** The text of a list of conditions; the untouched ones keep theirs. */
export function conditionsText(list: Condition[], syntax: Syntax, fields: CondField[]): string {
  const one = (c: Condition) =>
    c.raw ??
    (syntax === 'query'
      ? `${c.field}${c.op === 'eq' ? '' : `[${c.op}]`}=${queryValue(c.value)}`
      : exprText(
          c,
          fields.find((f) => f.name === c.field),
        ));
  return list.map(one).join(syntax === 'query' ? '&' : ' and ');
}

const queryValue = (v: string) =>
  timeParts(v) ? v : v.replace(/[%&+#]/g, (c) => encodeURIComponent(c));

function exprText(c: Condition, f: CondField | undefined): string {
  if (c.op === 'null') return `${c.field} ${c.value === 'true' ? '=' : '!='} null`;
  if (f?.type === 'bool') return c.value === 'true' ? c.field : `not ${c.field}`;
  const ref = filterRef(c.value);
  const time = /^\$(now|today)$/.exec(c.value);
  const literal =
    ref ??
    (time
      ? `${time[1]}()`
      : c.value === '$user' || NUMBERS.includes(f?.type ?? '')
        ? c.value
        : c.value.includes('"')
          ? `'${c.value}'`
          : `"${c.value}"`);
  return `${c.field} ${EXPR_OPS[c.op]} ${literal}`;
}

/** Whether a condition says everything: an empty value would find nothing (or is refused). */
export const isComplete = (c: Condition): boolean =>
  c.op === 'null' || (Boolean(c.field) && c.value.split(',').every((v) => v.trim() !== ''));

/** Signed number of units of a dynamic time: `$now-4h` → -4 `h`. */
export function offsetOf(value: string): { base: string; n: number; unit: 'h' | 'd' | 'w' | '' } {
  const p = timeParts(value);
  return {
    base: `$${p?.base ?? 'today'}`,
    n: (p?.n ?? 0) * (p?.sign === '-' ? -1 : 1),
    // `$month-1` counts months.
    unit: p?.unit ?? (p && p.base !== 'now' && p.base !== 'today' ? '' : 'd'),
  };
}
export const withOffset = (base: string, n: number, unit: string): string =>
  n ? `${base}${n < 0 ? '-' : '+'}${Math.abs(Math.trunc(n))}${unit}` : base;

/** Object a page block's filter is about: its `object`, or the one of its `<object>/<view>`. */
export const blockObject = (
  settings: Record<string, string>,
  objects: ObjectDef[],
  signals: readonly SignalDef[] = [],
): ObjectDef | undefined => {
  const name =
    signals.find((s) => s.name === settings['signal'])?.of ||
    settings['object'] ||
    (settings['view'] ?? '').split('/')[0];
  return objects.find((o) => o.name === name);
};

/** Word of a comparison: dates come before and after, numbers are less and more. */
export function opKey(op: FilterOp | 'notnull', type: string | undefined) {
  if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
    if (DATES.includes(type ?? '')) return `cond.date.${op}` as const;
    if (NUMBERS.includes(type ?? '')) return `cond.number.${op}` as const;
  }
  return `op.${op}` as const;
}
