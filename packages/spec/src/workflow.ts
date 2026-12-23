// SPDX-License-Identifier: AGPL-3.0-or-later
/** Workflow (state machine) checks and canonical form (D-072). */
import { checkExpr, ExprError, exprTypeOf, parseExpr, type ExprScope } from './expr.js';
import type { ParsedField, ParsedObject } from './load.js';
import type { I18nText, Transition, Workflow } from './model.js';
import type { PathSeg } from './source.js';
import { didYouMean, humanize, isPlainObject } from './util.js';

const WF = ['workflow'];
/** System fields a notification title may name. */
const TITLE_SYSTEM = ['record_name', 'id'];

/** Options of the workflow field, or undefined when the field is unusable (WF007). */
function statesOf(o: ParsedObject): string[] | undefined {
  const wf = o.def.workflow;
  if (!wf) return undefined;
  const f = o.fields.find((x) => x.name === wf.field);
  if (!f || f.def.type !== 'select') {
    o.src.diag(
      'WF007',
      [...WF, 'field'],
      f ? `'${wf.field}' is ${f.def.type}, not select` : `field '${wf.field}' not found`,
      {
        hint: didYouMean(
          wf.field,
          o.fields.filter((x) => x.def.type === 'select').map((x) => x.name),
        ),
      },
    );
    return undefined;
  }
  if (!f.def.readonly)
    o.src.diag('WF006', [...f.path], `workflow field '${f.name}' must be readonly`, {
      hint: 'add readonly: true (it changes only through transitions)',
    });
  return (f.def.options ?? []).map((x) => (typeof x === 'string' ? x : x.value));
}

function initialOf(o: ParsedObject, states: string[]): string {
  const wf = o.def.workflow!;
  const f = o.fields.find((x) => x.name === wf.field)!;
  const dflt = (f.def as { default?: unknown }).default;
  return wf.initial ?? (typeof dflt === 'string' ? dflt : (states[0] ?? ''));
}

function finalOf(o: ParsedObject, states: string[]): string[] {
  const wf = o.def.workflow!;
  if (wf.final) return wf.final;
  const out = new Set(Object.values(wf.transitions).flatMap((t) => [t.from].flat()));
  return states.filter((s) => !out.has(s));
}

/** Roles that may update the object: the default of a transition's `roles`. */
function updaters(o: ParsedObject): string[] {
  return Object.entries(o.permissions)
    .filter(([, p]) => p.ops.includes('update'))
    .map(([r]) => r);
}

/** WF001..WF007 and expression checks of `if` and `set` (EX codes). */
export function checkWorkflow(o: ParsedObject, scope: ExprScope): void {
  const wf = o.def.workflow;
  if (!wf) return;
  const states = statesOf(o);
  if (!states) return;
  const unknown = (s: string, path: PathSeg[]) => {
    if (states.includes(s)) return false;
    o.src.diag('WF001', path, `'${s}' is not an option of ${wf.field}`, {
      hint: didYouMean(s, states) ?? `states: ${states.join(', ')}`,
    });
    return true;
  };
  const initial = initialOf(o, states);
  unknown(initial, [...WF, wf.initial === undefined ? 'field' : 'initial']);
  wf.final?.forEach((s, i) => unknown(s, [...WF, 'final', i]));
  const final = new Set(finalOf(o, states));
  const byName = new Map(o.fields.map((f) => [f.name, f]));
  const wfScope: ExprScope = {
    fields: new Map([...scope.fields, ['$user', 'string']]),
    tables: scope.tables,
  };
  const expr = (text: string, path: PathSeg[], want: string | undefined, what: string) => {
    try {
      const got = checkExpr(parseExpr(text), wfScope);
      if (want && got !== want && got !== 'null' && got !== 'any')
        throw new ExprError('EX004', 1, `gives ${got}, but ${what} needs ${want}`);
    } catch (err) {
      if (!(err instanceof ExprError)) throw err;
      o.src.diag(err.code, path, `${err.message} (col ${err.col})`, { hint: err.hint });
    }
  };
  const field = (n: string, path: PathSeg[], forSet: boolean): ParsedField | undefined => {
    const f = byName.get(n);
    const computed = f && (f.def as { computed?: string }).computed !== undefined;
    const bad = !f
      ? `'${n}' is not a field of ${o.def.object}`
      : computed
        ? `'${n}' is computed`
        : forSet && n === wf.field
          ? `'${n}' is the workflow field; use 'to'`
          : forSet && ['table', 'attachment', 'multiselect'].includes(f.def.type)
            ? `a ${f.def.type} field cannot be set`
            : undefined;
    if (bad) {
      o.src.diag('WF005', path, bad, {
        key: forSet,
        hint: f ? undefined : didYouMean(n, byName.keys()),
      });
      return undefined;
    }
    return f;
  };
  const roles = new Set(Object.keys(o.permissions));
  for (const [tn, t] of Object.entries(wf.transitions)) {
    const tp = [...WF, 'transitions', tn];
    const from = [t.from].flat();
    from.forEach((s, i) => {
      const path = Array.isArray(t.from) ? [...tp, 'from', i] : [...tp, 'from'];
      if (!unknown(s, path) && final.has(s))
        o.src.diag('WF003', path, `'${s}' is a final state; '${tn}' cannot leave it`, {
          hint: `remove '${s}' from final or from this transition`,
        });
    });
    unknown(t.to, [...tp, 'to']);
    t.roles?.forEach((r, i) => {
      if (!roles.has(r))
        o.src.diag(
          'WF004',
          [...tp, 'roles', i],
          `role '${r}' has no permission on ${o.def.object}`,
          {
            hint: didYouMean(r, roles) ?? `add '${r}' under permissions`,
          },
        );
    });
    if (!t.roles && updaters(o).length === 0)
      o.src.diag('WF004', tp, `no role may update ${o.def.object}, so nobody can run '${tn}'`, {
        key: true,
        hint: 'list roles: [..] on the transition',
      });
    if (t.if !== undefined) expr(t.if, [...tp, 'if'], 'bool', "'if'");
    t.notify?.forEach((n, i) => {
      const np = [...tp, 'notify', i];
      const f = byName.get(n.to);
      const userLink = f?.def.type === 'link' && f.def.to === 'user';
      if (n.to !== '$creator' && !roles.has(n.to) && !userLink)
        o.src.diag(
          'WF008',
          [...np, 'to'],
          `'${n.to}' is not a role, a user link field or $creator`,
          {
            hint: didYouMean(n.to, [
              ...roles,
              ...o.fields
                .filter((x) => x.def.type === 'link' && x.def.to === 'user')
                .map((x) => x.name),
              '$creator',
            ]),
          },
        );
      for (const m of n.title.matchAll(/\{([^}]*)\}/g)) {
        const name = m[1]!;
        if (!byName.has(name) && !TITLE_SYSTEM.includes(name))
          o.src.diag('WF009', [...np, 'title'], `'{${name}}' is not a field of ${o.def.object}`, {
            hint: didYouMean(name, [...byName.keys(), ...TITLE_SYSTEM]),
          });
      }
    });
    t.require?.forEach((n, i) => field(n, [...tp, 'require', i], false));
    for (const [n, text] of Object.entries(t.set ?? {})) {
      const f = field(n, [...tp, 'set', n], true);
      if (!f) continue;
      const want = exprTypeOf(f.def.type);
      expr(text, [...tp, 'set', n], want === 'table' ? undefined : want, `'${n}' (${f.def.type})`);
    }
  }
  // WF002: every state is reachable from the initial one.
  const seen = new Set([initial]);
  for (let grew = true; grew;) {
    grew = false;
    for (const t of Object.values(wf.transitions))
      if ([t.from].flat().some((s) => seen.has(s)) && !seen.has(t.to)) {
        seen.add(t.to);
        grew = true;
      }
  }
  if (!states.includes(initial)) return;
  const f = byName.get(wf.field)!;
  for (const s of states.filter((x) => !seen.has(x)))
    o.src.diag(
      'WF002',
      [...f.path, 'options'],
      `state '${s}' cannot be reached from '${initial}'`,
      {
        hint: `add a transition with 'to: ${s}', or remove the option`,
      },
    );
}

function i18n(v: unknown, fallback: string): I18nText {
  if (typeof v === 'string') return { en: v };
  if (isPlainObject(v)) return { ...(v as Record<string, string>) };
  return { en: humanize(fallback) };
}

/** Canonical workflow with defaults resolved; call only for a clean object. */
export function canonicalWorkflow(o: ParsedObject): Workflow | undefined {
  const wf = o.def.workflow;
  if (!wf) return undefined;
  const f = o.fields.find((x) => x.name === wf.field)!;
  const states =
    f.def.type === 'select'
      ? (f.def.options ?? []).map((x) => (typeof x === 'string' ? x : x.value))
      : [];
  const transitions = Object.entries(wf.transitions).map(([name, t]): Transition => {
    const out: Transition = {
      name,
      label: i18n(t.label, name),
      from: [t.from].flat(),
      to: t.to,
      roles: t.roles ?? updaters(o),
    };
    if (t.if !== undefined) out.if = t.if;
    if (t.require) out.require = t.require;
    if (t.set) out.set = t.set;
    if (t.hook !== undefined) out.hook = t.hook;
    if (t.notify) out.notify = t.notify.map((n) => ({ to: n.to, title: n.title }));
    return out;
  });
  return { field: wf.field, initial: initialOf(o, states), final: finalOf(o, states), transitions };
}
