// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Workflow transitions at run time (D-073): which transitions a user may run on a record
 * now, why the others are blocked, and what a transition writes. Browser-safe: the
 * server enforces with it and the UI shows the same answers.
 */
import { store, SYSTEM_EXPR, typed } from './compute.js';
import { checkExpr, evaluate, parseExpr, type Expr, type ExprScope, type Value } from './expr.js';
import type { Approvals, ObjectDef, Transition } from './model.js';

/** Why a transition cannot run: wrong state, role, false condition, missing field. */
export interface Blocker {
  kind: 'state' | 'role' | 'if' | 'require' | 'approval';
  /** The field it is about (state: the workflow field). */
  field?: string;
  message: string;
}

/** Who runs it; `roles` undefined = trusted code (any transition). */
export interface Actor {
  userId?: string | undefined;
  roles?: string[] | undefined;
}

const parsed = new WeakMap<Transition, { if?: Expr; approvals?: Expr; set: [string, Expr][] }>();

function exprsOf(def: ObjectDef, t: Transition) {
  let p = parsed.get(t);
  if (p) return p;
  const tables = new Map(
    def.fields.filter((f) => f.type === 'table').map((f) => [f.name, typed(f.fields ?? [])]),
  );
  const scope: ExprScope = {
    fields: new Map([...SYSTEM_EXPR, ...typed(def.fields), ['$user', 'string']]),
    tables: tables as ExprScope['tables'],
  };
  const parse = (text: string) => {
    const e = parseExpr(text);
    checkExpr(e, scope);
    return e;
  };
  p = { set: Object.entries(t.set ?? {}).map(([k, v]) => [k, parse(v)] as [string, Expr]) };
  if (t.if !== undefined) p.if = parse(t.if);
  if (t.approvals?.if !== undefined) p.approvals = parse(t.approvals.if);
  parsed.set(t, p);
  return p;
}

function run(
  def: ObjectDef,
  e: Expr,
  doc: Record<string, unknown>,
  actor: Actor,
  now: Date,
): Value {
  return evaluate(e, {
    get: (n) => (n === '$user' ? (actor.userId ?? null) : doc[n]),
    rows: (t) => (Array.isArray(doc[t]) ? (doc[t] as Record<string, unknown>[]) : []),
    now,
    timezone: def.timezone,
  });
}

const empty = (v: unknown) =>
  v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

/** A corrected record took this one's place (D-250). */
export const isReplaced = (doc: Record<string, unknown>): boolean => !empty(doc['replaced_by']);

/** Its state lets nobody change or delete it (D-253). */
export function isLocked(def: ObjectDef, doc: Record<string, unknown>): boolean {
  const wf = def.workflow;
  const state = wf && doc[wf.field];
  return typeof state === 'string' && !!wf?.locked?.includes(state);
}

const REPLACED: Blocker = { kind: 'state', message: 'a corrected record replaced this one' };

/** What stops `actor` from replacing `doc` with a corrected record (D-250); undefined = nothing. */
export function amendBlocker(
  def: ObjectDef,
  doc: Record<string, unknown>,
  actor: Actor,
): Blocker | undefined {
  const wf = def.workflow;
  const rule = wf?.amend;
  if (!rule) return { kind: 'state', message: `${def.name} has no workflow.amend` };
  if (actor.roles && !actor.roles.some((r) => rule.roles.includes(r)))
    return { kind: 'role', message: `a correction needs role ${rule.roles.join(' or ')}` };
  if (isReplaced(doc)) return REPLACED;
  const state = doc[wf.field];
  return typeof state === 'string' && rule.from.includes(state)
    ? undefined
    : {
        kind: 'state',
        field: wf.field,
        message: `a record is corrected from ${rule.from.join(', ')}, not ${String(state)}`,
      };
}

/** Everything that stops `t` on `doc` for `actor` now; empty = it may run. */
export function transitionBlockers(
  def: ObjectDef,
  t: Transition,
  doc: Record<string, unknown>,
  actor: Actor,
  now: Date,
): Blocker[] {
  const wf = def.workflow!;
  const out: Blocker[] = [];
  const state = doc[wf.field];
  if (isReplaced(doc)) return [REPLACED];
  if (typeof state !== 'string' || !t.from.includes(state))
    out.push({
      kind: 'state',
      field: wf.field,
      message: `'${t.name}' runs from ${t.from.join(', ')}, not ${String(state)}`,
    });
  if (actor.roles && !actor.roles.some((r) => t.roles.includes(r)))
    out.push({ kind: 'role', message: `'${t.name}' needs role ${t.roles.join(' or ')}` });
  for (const f of t.require ?? [])
    if (empty(doc[f]))
      out.push({ kind: 'require', field: f, message: `'${f}' is required for '${t.name}'` });
  const e = exprsOf(def, t);
  if (e.if && run(def, e.if, doc, actor, now) !== true)
    out.push({ kind: 'if', message: `'${t.name}' needs ${t.if}` });
  return out;
}

/** The approvals `t` needs on `doc` (D-254); undefined: whoever runs it is enough. */
export function approvalsNeeded(
  def: ObjectDef,
  t: Transition,
  doc: Record<string, unknown>,
  actor: Actor,
  now: Date,
): Approvals['need'] | undefined {
  if (!t.approvals) return undefined;
  const e = exprsOf(def, t).approvals;
  return !e || run(def, e, doc, actor, now) === true ? t.approvals.need : undefined;
}

/** The transitions that start from the record's current state, each with its blockers. */
export function transitionsFrom(
  def: ObjectDef,
  doc: Record<string, unknown>,
  actor: Actor,
  now: Date,
): { transition: Transition; blockers: Blocker[] }[] {
  const wf = def.workflow;
  if (!wf || isReplaced(doc)) return [];
  const state = doc[wf.field];
  return wf.transitions
    .filter((t) => typeof state === 'string' && t.from.includes(state))
    .map((t) => ({ transition: t, blockers: transitionBlockers(def, t, doc, actor, now) }));
}

/** Field values a transition writes: the new state plus its `set` expressions. */
export function transitionValues(
  def: ObjectDef,
  t: Transition,
  doc: Record<string, unknown>,
  actor: Actor,
  now: Date,
): Record<string, unknown> {
  const out: Record<string, unknown> = { [def.workflow!.field]: t.to };
  for (const [name, e] of exprsOf(def, t).set) {
    const f = def.fields.find((x) => x.name === name)!;
    out[name] = store(f, run(def, e, doc, actor, now));
  }
  return out;
}
