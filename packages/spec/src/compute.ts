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
  /** Child-row computed fields per table field, in dependency order. */
  rows: Map<string, Step[]>;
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

/** The computed-field plan of an object (cached; the spec checker has already passed). */
export function computePlan(def: ObjectDef): Plan {
  const cached = plans.get(def);
  if (cached) return cached;
  const rows = new Map<string, Step[]>();
  for (const f of def.fields) {
    if (f.type !== 'table') continue;
    const children = f.fields ?? [];
    const scope: ExprScope = { fields: typed(children), tables: new Map() };
    const steps = children
      .filter((c) => c.computed !== undefined)
      .map((c) => {
        const expr = parseExpr(c.computed!);
        checkExpr(expr, scope);
        return { field: c, expr };
      });
    if (steps.length)
      rows.set(
        f.name,
        ordered(steps, (r) => r),
      );
  }
  const scope = exprScope(def);
  const top = def.fields
    .filter((f) => f.computed !== undefined || f.worked !== undefined)
    .map((f): Step => {
      const expr = parseExpr(f.computed ?? f.worked!);
      checkExpr(expr, scope);
      return { field: f, expr, ...(f.computed === undefined ? { open: true } : {}) };
    });
  const plan = { top: ordered(top, (r) => r), rows };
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

/** Fills the computed fields of rows being written (mutates and returns them). */
export function computeRows(
  def: ObjectDef,
  table: string,
  rows: Record<string, unknown>[],
  now: Date,
): Record<string, unknown>[] {
  const steps = computePlan(def).rows.get(table);
  if (!steps) return rows;
  for (const row of rows)
    for (const s of steps)
      row[s.field.name] = store(
        s.field,
        evaluate(s.expr, { get: (n) => row[n], rows: () => [], now, timezone: def.timezone }),
      );
  return rows;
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
): unknown {
  const made = s.open ? doc['created_at'] : undefined;
  return store(
    s.field,
    evaluate(s.expr, {
      get,
      rows: (t) => (Array.isArray(doc[t]) ? (doc[t] as Record<string, unknown>[]) : []),
      // A start value is one of the day the record was made, also when it is asked for later.
      now: nothing(made) ? now : new Date(made as string),
      timezone: def.timezone,
    }),
  );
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

/** True when the object has any computed field (parent or child row). */
export function hasComputed(def: ObjectDef): boolean {
  const p = computePlan(def);
  return p.top.length > 0 || p.rows.size > 0;
}
