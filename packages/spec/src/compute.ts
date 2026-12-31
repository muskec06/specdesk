// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stored computed fields (D-063, D-066): per object a plan of parsed, typed expressions in
 * dependency order — child-row fields first, then parent fields. Values are stored as
 * plain text (decimals) rounded to the field's places.
 */
import {
  checkExpr,
  evaluate,
  exprRefs,
  exprTypeOf,
  parseExpr,
  plainValue,
  type Expr,
  type ExprScope,
  type ExprType,
} from './expr.js';
import type { Field, ObjectDef } from './model.js';

interface Step {
  field: Field;
  expr: Expr;
  /** `default: = <expression>`: only while nobody typed another value (D-382). */
  open?: true;
}

interface Plan {
  /** Parent computed fields, and defaults that are worked out, in dependency order. */
  top: Step[];
  /** The same of child rows, per table field. */
  rows: Map<string, Step[]>;
  /** Fields of the record the rows of a table read (`<object>.<field>`). */
  reads: Map<string, string[]>;
}

export const SYSTEM_EXPR: [string, ExprType][] = [
  ['id', 'string'],
  ['record_name', 'string'],
  ['created_by', 'string'],
  ['updated_by', 'string'],
  ['created_at', 'datetime'],
  ['updated_at', 'datetime'],
];

const plans = new WeakMap<ObjectDef, Plan>();

export function typed(fields: readonly Field[]): Map<string, ExprType | 'table'> {
  const out = new Map<string, ExprType | 'table'>();
  for (const f of fields) {
    const t = exprTypeOf(f.type);
    if (t) out.set(f.name, t);
  }
  return out;
}

/** Orders steps so every computed field comes after the computed fields it reads. */
function ordered(steps: Step[], key: (ref: string) => string): Step[] {
  const by = new Map(steps.map((s) => [s.field.name, s]));
  const out: Step[] = [];
  const seen = new Set<string>();
  const visit = (s: Step) => {
    if (seen.has(s.field.name)) return;
    seen.add(s.field.name);
    for (const r of exprRefs(s.expr)) {
      const dep = by.get(key(r));
      if (dep) visit(dep);
    }
    out.push(s);
  };
  steps.forEach(visit);
  return out;
}

/** What a formula of the object can read: its fields, those of its tables, the system's. */
export function exprScope(def: ObjectDef): ExprScope {
  return {
    fields: new Map([...SYSTEM_EXPR, ...typed(def.fields)]),
    tables: new Map(
      def.fields
        .filter((f) => f.type === 'table')
        .map((f) => [f.name, typed(f.fields ?? []) as Map<string, ExprType>]),
    ),
  };
}

/** The record as its lines read it: what is typed or fetched, not what is worked out after them. */
export function recordScope(
  name: string,
  all: Map<string, ExprType | 'table'>,
  worked: ReadonlySet<string>,
): NonNullable<ExprScope['record']> {
  const fields = new Map<string, ExprType>();
  for (const [k, t] of all) if (t !== 'table' && !worked.has(k)) fields.set(k, t);
  return { name, fields, worked };
}

const worksOut = (f: Field) => f.computed !== undefined || f.worked !== undefined;

function stepOf(f: Field, scope: ExprScope): Step {
  const expr = parseExpr(f.computed ?? f.worked!);
  checkExpr(expr, scope);
  return { field: f, expr, ...(f.computed === undefined ? { open: true } : {}) };
}

/** The computed-field plan of an object (cached; the spec checker has already passed). */
export function computePlan(def: ObjectDef): Plan {
  const cached = plans.get(def);
  if (cached) return cached;
  const rows = new Map<string, Step[]>();
  const reads = new Map<string, string[]>();
  const later = def.fields.filter((f) => worksOut(f) || f.rollup || f.live).map((f) => f.name);
  const record = recordScope(def.name, typed(def.fields), new Set(later));
  for (const f of def.fields) {
    if (f.type !== 'table') continue;
    const children = f.fields ?? [];
    const scope: ExprScope = { fields: typed(children), tables: new Map(), record };
    const steps = children.filter(worksOut).map((c) => stepOf(c, scope));
    if (steps.length)
      rows.set(
        f.name,
        ordered(steps, (r) => r),
      );
    const own = steps.flatMap((s) => exprRefs(s.expr)).filter((r) => r.includes('.'));
    if (own.length) reads.set(f.name, [...new Set(own.map((r) => r.split('.')[1]!))]);
  }
  const scope = exprScope(def);
  const top = def.fields.filter(worksOut).map((f) => stepOf(f, scope));
  const plan = { top: ordered(top, (r) => r), rows, reads };
  plans.set(def, plan);
  return plan;
}

/** Places a computed value keeps: int 0, money 2 (minor unit, D-066), decimal its scale. */
export function placesOf(f: Field): number | undefined {
  if (f.type === 'int') return 0;
  if (f.type === 'money') return 2;
  if (f.type === 'decimal') return f.scale ?? 6;
  return undefined;
}

export function store(f: Field, v: ReturnType<typeof evaluate>): unknown {
  const plain = plainValue(v, placesOf(f));
  return f.type === 'int' && typeof plain === 'string' ? Number(plain) : plain;
}

const nothing = (v: unknown) => v === null || v === undefined || v === '';

/** Whether two values of a field are one, however they are written. */
function alike(f: Field, a: unknown, b: unknown): boolean {
  if (nothing(a) || nothing(b)) return nothing(a) && nothing(b);
  if (exprTypeOf(f.type) === 'number') return Number(a) === Number(b);
  if (f.type === 'datetime')
    return new Date(a as string).getTime() === new Date(b as string).getTime();
  return String(a) === String(b);
}

function valueOf(
  def: ObjectDef,
  s: Step,
  doc: Record<string, unknown>,
  now: Date,
  get = (n: string): unknown => doc[n],
  start: unknown = doc['created_at'],
  record?: Record<string, unknown>,
): unknown {
  const made = s.open ? start : undefined;
  return store(
    s.field,
    evaluate(s.expr, {
      get,
      rows: (t) => (Array.isArray(doc[t]) ? (doc[t] as Record<string, unknown>[]) : []),
      record,
      // A start value is one of the day the record was made, also when it is asked for later.
      now: nothing(made) ? now : new Date(made as string),
      timezone: def.timezone,
    }),
  );
}

/** What is known of the rows of a table before they are written. */
export interface EarlierRows {
  /** The rows as they were; without an id they are those at the same place. */
  rows?: readonly Record<string, unknown>[] | undefined;
  /** Their record as it was. */
  was?: Record<string, unknown> | undefined;
  /** Leave alone what is worked out unless typed. */
  stored?: true;
}

/**
 * Fills the computed fields of rows being written, and the defaults that are worked out (mutates
 * and returns them). Rows are written whole, so a value alone does not tell that somebody typed
 * it: one as it was in `earlier`, where it was worked out, follows (D-383). `record` is the one
 * they are in, as it will be.
 */
export function computeRows(
  def: ObjectDef,
  table: string,
  rows: Record<string, unknown>[],
  now: Date,
  record: Record<string, unknown>,
  earlier: EarlierRows = {},
): Record<string, unknown>[] {
  const steps = computePlan(def).rows.get(table);
  if (!steps) return rows;
  const { rows: old = [], was: before = record, stored } = earlier;
  const made = record['created_at'] ?? before['created_at'];
  const byId = new Map(old.flatMap((r) => (nothing(r['id']) ? [] : [[r['id'], r] as const])));
  for (const [i, row] of rows.entries()) {
    const at = nothing(row['id']) ? old[i] : byId.get(row['id']);
    const was = at && nothing(row['id']) !== nothing(at['id']) ? undefined : at;
    for (const s of steps) {
      if (s.open && stored) continue;
      const { name, required } = s.field;
      const value = (doc: Record<string, unknown>, of = record) =>
        valueOf(def, s, doc, now, undefined, made, of);
      const has = row[name];
      if (s.open && !nothing(has)) {
        if (!was || !alike(s.field, has, was[name]) || !alike(s.field, has, value(was, before)))
          continue;
        const next = value(row);
        if (!nothing(next) || !required) row[name] = next;
      } else row[name] = value(row);
    }
  }
  return rows;
}

/** The record before a write, for the values that are worked out unless typed. */
export interface Earlier {
  doc: Record<string, unknown>;
  /** Fields the write gives a value: those are typed, also when it is the one from before. */
  typed?: ReadonlySet<string>;
}

/**
 * Parent computed values for a whole record (child rows must already carry their
 * computed fields). Returns only the computed fields, and the defaults that are worked out
 * (D-382): an empty one gets its value; one that is what its expression gave for the record as it
 * was (`earlier`) follows; any other was typed and stays. With `stored` those are left alone.
 */
export function computeTop(
  def: ObjectDef,
  doc: Record<string, unknown>,
  now: Date,
  earlier?: Earlier | 'stored',
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const get = (n: string) => (Object.hasOwn(out, n) ? out[n] : doc[n]);
  for (const s of computePlan(def).top) {
    const { name, required } = s.field;
    if (s.open) {
      if (earlier === 'stored') continue;
      const has = doc[name];
      if (!nothing(has)) {
        const follows =
          earlier &&
          !earlier.typed?.has(name) &&
          alike(s.field, earlier.doc[name], valueOf(def, s, earlier.doc, now));
        const next = follows ? valueOf(def, s, doc, now, get) : has;
        out[name] = nothing(next) && required ? has : next;
        continue;
      }
    }
    out[name] = valueOf(def, s, doc, now, get);
  }
  return out;
}

/**
 * What the expression of a default gives for the record as it stands, and whether that is what the
 * field says; undefined for every other field.
 */
export function workedOut(
  def: ObjectDef,
  name: string,
  doc: Record<string, unknown>,
  now: Date,
): { value: unknown; same: boolean } | undefined {
  const s = computePlan(def).top.find((x) => x.open && x.field.name === name);
  if (!s) return undefined;
  const value = valueOf(def, s, doc, now);
  return { value, same: alike(s.field, doc[name], value) };
}

/** `workedOut` for each such field of one row of `record`. */
export function rowWorkedOut(
  def: ObjectDef,
  table: string,
  row: Record<string, unknown>,
  now: Date,
  record: Record<string, unknown>,
): Map<string, { value: unknown; same: boolean }> {
  const out = new Map<string, { value: unknown; same: boolean }>();
  for (const s of computePlan(def).rows.get(table) ?? []) {
    if (!s.open) continue;
    const value = valueOf(def, s, row, now, undefined, record['created_at'], record);
    out.set(s.field.name, { value, same: alike(s.field, row[s.field.name], value) });
  }
  return out;
}

/** The rows without the values that are worked out: what is left was typed. */
const bareRows = (
  def: ObjectDef,
  table: string,
  rows: readonly Record<string, unknown>[],
  now: Date,
  record: Record<string, unknown>,
): Record<string, unknown>[] =>
  rows.map((row) => ({
    ...row,
    ...Object.fromEntries(
      [...rowWorkedOut(def, table, row, now, record)].flatMap(([k, w]) =>
        w.same ? [[k, null]] : [],
      ),
    ),
  }));

/** The record without the values that are worked out, for one that starts from it. */
export function bareDoc(def: ObjectDef, doc: Record<string, unknown>): Record<string, unknown> {
  const now = new Date();
  const out = { ...doc };
  for (const f of def.fields) {
    const v = doc[f.name];
    if (f.type === 'table' && Array.isArray(v))
      out[f.name] = bareRows(def, f.name, v as Record<string, unknown>[], now, doc);
    else if (workedOut(def, f.name, doc, now)?.same) out[f.name] = null;
  }
  return out;
}

/** True when the object has any computed field (parent or child row). */
export function hasComputed(def: ObjectDef): boolean {
  const p = computePlan(def);
  return p.top.length > 0 || p.rows.size > 0;
}
