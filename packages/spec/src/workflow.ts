// SPDX-License-Identifier: AGPL-3.0-or-later
/** Workflow (state machine) checks and canonical form (D-072). */
import { checkExpr, ExprError, exprTypeOf, parseExpr, type ExprScope } from './expr.js';
import { AMEND_FIELDS } from './filter.js';
import type { ParsedField, ParsedObject } from './load-fields.js';
import type { I18nText, Transition, Workflow } from './model.js';
import { isRollup } from './rollup.js';
import type { PathSeg } from './source.js';
import type { ObjectFields } from './view-fields.js';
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

/** The transitions of the file, with those that have a mistake: others may name them. */
export function stepNames(o: ParsedObject): string[] {
  const raw = isPlainObject(o.src.data) ? o.src.data['workflow'] : undefined;
  const steps = isPlainObject(raw) ? raw['transitions'] : undefined;
  return [
    ...new Set([
      ...Object.keys(o.def.workflow?.transitions ?? {}),
      ...(isPlainObject(steps) ? Object.keys(steps) : []),
    ]),
  ];
}

/** Roles that may create and update the object: the default of `amend.roles`. */
const amenders = (o: ParsedObject): string[] =>
  updaters(o).filter((r) => o.permissions[r]!.ops.includes('create'));

/** Fields that name a person. */
const peopleOf = (o: ParsedObject): string[] =>
  o.fields.filter((x) => x.def.type === 'link' && x.def.to === 'user').map((x) => x.name);

/** WF008 and WF009: who is told, and the fields in the text. */
export function checkNotify(
  o: ParsedObject,
  rules: readonly { to: string; title: string | Record<string, string> }[] | undefined,
  path: PathSeg[],
  objects: ObjectFields,
): void {
  const roles = new Set(Object.keys(o.permissions));
  const people = peopleOf(o);
  const names = [...o.fields.map((f) => f.name), ...TITLE_SYSTEM];
  rules?.forEach((n, i) => {
    if (n.to !== '$creator' && !roles.has(n.to) && !people.includes(n.to))
      o.src.diag(
        'WF008',
        [...path, i, 'to'],
        `'${n.to}' is not a role, a user link field or $creator`,
        { hint: didYouMean(n.to, [...roles, ...people, '$creator']) },
      );
    const texts = typeof n.title === 'string' ? [['', n.title] as const] : Object.entries(n.title);
    for (const [lang, text] of texts)
      for (const m of text.matchAll(/\{([^}]*)\}/g)) {
        const name = m[1]!;
        const at = [...path, i, 'title', ...(lang ? [lang] : [])];
        const [first, ...rest] = name.split('.');
        if (rest.length) {
          const link = o.fields.find((f) => f.name === first && f.def.type === 'link')?.def;
          const far = link?.type === 'link' ? objects.get(link.to) : undefined;
          const field = rest.length === 1 ? far?.get(rest[0]!) : undefined;
          const system = far && rest[0] === 'record_name';
          if (!field || ['system', 'table', 'attachment', 'link'].includes(field.type))
            o.src.diag('WF009', at, `'{${name}}' is not a field a title can say`, {
              hint:
                !link || system
                  ? `{${first}} says the title of the linked record`
                  : !far
                    ? `{${first}} says who it is`
                    : rest.length > 1
                      ? 'a title reads over one link'
                      : (didYouMean(
                          rest[0]!,
                          [...far].flatMap(([k, f]) =>
                            ['system', 'table', 'attachment', 'link'].includes(f.type) ? [] : [k],
                          ),
                        ) ??
                        `a single value of ${link.type === 'link' ? link.to : first}; {${first}} says its title`),
            });
          continue;
        }
        if (!names.includes(name))
          o.src.diag('WF009', at, `'{${name}}' is not a field of ${o.def.object}`, {
            hint: didYouMean(name, names),
          });
        const type = o.fields.find((f) => f.name === name)?.def.type;
        if (type === 'table' || type === 'attachment')
          o.src.diag(
            'WF009',
            at,
            `'{${name}}' is ${type === 'table' ? 'a table' : 'an attachment'}, which a title cannot say`,
            { hint: 'name another field, or one that is computed from it' },
          );
      }
  });
}

/** WF001..WF007 and expression checks of `if` and `set` (EX codes). */
export function checkWorkflow(o: ParsedObject, scope: ExprScope, objects: ObjectFields): void {
  const wf = o.def.workflow;
  if (!wf) return;
  const states = statesOf(o);
  if (!states) return;
  const unknown = (s: string, path: PathSeg[]) => {
    if (states.includes(s)) return false;
    // The key too: a state that went is often still named in final, locked or amend.
    const key = path
      .slice(WF.length)
      .filter((p) => typeof p === 'string' && p !== 'transitions' && p !== 'field')
      .join('.');
    o.src.diag('WF001', path, `'${s}'${key ? ` in ${key}` : ''} is not an option of ${wf.field}`, {
      hint: didYouMean(s, states) ?? `states: ${states.join(', ')}`,
    });
    return true;
  };
  const initial = initialOf(o, states);
  unknown(initial, [...WF, wf.initial === undefined ? 'field' : 'initial']);
  wf.final?.forEach((s, i) => unknown(s, [...WF, 'final', i]));
  wf.locked?.forEach((s, i) => unknown(s, [...WF, 'locked', i]));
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
    const computed = f && ((f.def as { computed?: string }).computed !== undefined || isRollup(f));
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
  const names = stepNames(o);
  const people = peopleOf(o);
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
    checkNotify(o, t.notify, [...tp, 'notify'], objects);
    if (t.approvals !== undefined) {
      const a = typeof t.approvals === 'object' ? t.approvals : { need: t.approvals };
      if (a.if !== undefined) expr(a.if, [...tp, 'approvals', 'if'], 'bool', "'if'");
      if (a.need === 'each' && new Set(t.roles ?? updaters(o)).size < 2)
        o.src.diag(
          'WF011',
          [...tp, 'approvals'],
          `'${tn}' has one role, so 'each' asks nobody else`,
          {
            hint: 'list the roles that must agree under roles: [..], or give a number of people',
          },
        );
    }
    t.not_by?.forEach((n, i) => {
      if (n === 'created_by' || people.includes(n) || (n !== tn && names.includes(n))) return;
      const can = ['created_by', ...people, ...names.filter((x) => x !== tn)];
      o.src.diag(
        'WF013',
        [...tp, 'not_by', i],
        n === tn
          ? `'${tn}' cannot name itself`
          : `'${n}' is not created_by, a link field to user or a transition`,
        { hint: didYouMean(n, can) ?? `one of ${can.join(', ')}` },
      );
    });
    t.require?.forEach((n, i) => field(n, [...tp, 'require', i], false));
    for (const [n, text] of Object.entries(t.set ?? {})) {
      const f = field(n, [...tp, 'set', n], true);
      if (!f) continue;
      const want = exprTypeOf(f.def.type);
      expr(text, [...tp, 'set', n], want === 'table' ? undefined : want, `'${n}' (${f.def.type})`);
    }
  }
  checkAmend(o, states, initial, unknown);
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
  // One that could not be read may lead there: it is told at its own mistake.
  if (!states.includes(initial) || names.length > Object.keys(wf.transitions).length) return;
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

/** WF001, WF004 and WF010 of `amend` (D-250). */
function checkAmend(
  o: ParsedObject,
  states: string[],
  initial: string,
  unknown: (s: string, path: PathSeg[]) => boolean,
): void {
  const amend = o.def.workflow!.amend;
  if (!amend) return;
  const ap = [...WF, 'amend'];
  const written = amend.from === undefined ? [] : [amend.from].flat();
  written.forEach((s, i) => {
    const path = Array.isArray(amend.from) ? [...ap, 'from', i] : [...ap, 'from'];
    if (!unknown(s, path) && s === initial)
      o.src.diag('WF010', path, `a record in '${s}' is still open: change it instead`, {
        hint: `remove '${s}' from amend.from`,
      });
  });
  if (!written.length && !finalOf(o, states).some((s) => s !== initial))
    o.src.diag('WF010', ap, `the workflow has no final state to correct a record from`, {
      key: true,
      hint: 'list states under amend.from',
    });
  for (const name of AMEND_FIELDS) {
    const f = o.fields.find((x) => x.name === name);
    if (f)
      o.src.diag('WF010', [...f.path], `amend keeps the other record in '${name}'`, {
        key: true,
        hint: `give the field another name (renamed_from: ${name})`,
      });
  }
  const creates = (r: string) => o.permissions[r]?.ops.includes('create');
  amend.roles?.forEach((r, i) => {
    if (!creates(r))
      o.src.diag('WF004', [...ap, 'roles', i], `role '${r}' may not create ${o.def.object}`, {
        hint: `a correction is a new record: add create to '${r}' under permissions`,
      });
  });
  if (!amend.roles && !amenders(o).length)
    o.src.diag('WF004', ap, `no role may create and update ${o.def.object}`, {
      key: true,
      hint: 'list roles: [..] under amend',
    });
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
    if (t.notify) out.notify = t.notify.map((n) => ({ to: n.to, title: i18n(n.title, '') }));
    if (t.send !== undefined) out.send = t.send;
    if (typeof t.approvals === 'object') {
      const { need, if: when } = t.approvals;
      out.approvals = when === undefined ? { need } : { need, if: when };
    } else if (t.approvals !== undefined) out.approvals = { need: t.approvals };
    if (t.not_by) out.notBy = t.not_by;
    return out;
  });
  const initial = initialOf(o, states);
  const final = finalOf(o, states);
  const out: Workflow = { field: wf.field, initial, final, transitions };
  if (wf.locked) out.locked = wf.locked;
  if (wf.amend)
    out.amend = {
      from:
        wf.amend.from === undefined ? final.filter((s) => s !== initial) : [wf.amend.from].flat(),
      roles: wf.amend.roles ?? amenders(o),
    };
  return out;
}
