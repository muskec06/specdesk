// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio permission and workflow editor (Phase 7/06): who may do what on an object and its
 * status workflow, read from the object file text and written back as patch ops.
 */
import { LineCounter, isMap, isScalar, isSeq, parseDocument, type Node } from 'yaml';
import { parseFlow, redrawWorkflow, workflowLine, type FlowStep } from '@specdesk/spec/browser';
import { label as i18nLabel, type Lang } from '../i18n.js';
import { nameFrom, readNoticeText, type NoticeText, type PatchOp } from './object-editor.js';
import type { StudioDiagnostic } from './studio.js';

export const OPS = ['read', 'create', 'update', 'delete'] as const;

export interface PermissionRow {
  role: string;
  ops: string[];
  /** Row rule (`own`) or ''. */
  only: string;
  /** Row filter (`status=published`, D-195) or ''. */
  where: string;
  /** Written as `all`. */
  all: boolean;
  line: number;
  problems: StudioDiagnostic[];
}

const text = (n: unknown): string =>
  isScalar(n) && n.value !== null && n.value !== undefined ? String(n.value) : '';
const list = (n: unknown): string[] =>
  isSeq(n) ? n.items.map((i) => text(i)).filter(Boolean) : text(n) ? [text(n)] : [];
const lineOf = (lc: LineCounter, n: unknown) =>
  lc.linePos((n as Node | undefined)?.range?.[0] ?? 0).line;

/** One row per app role (and per extra role in the file), in app role order. */
export function permissionRows(
  source: string,
  roles: readonly string[],
  diagnostics: StudioDiagnostic[] = [],
): PermissionRow[] {
  const lc = new LineCounter();
  const doc = parseDocument(source, { lineCounter: lc });
  const perms = doc.get('permissions', true);
  const seen = isMap(perms) ? perms.items.map((p) => text(p.key)) : [];
  const all = [...roles, ...seen.filter((r) => !roles.includes(r))];
  return all.map((role) => {
    const pair = isMap(perms) ? perms.items.find((p) => text(p.key) === role) : undefined;
    const v = pair?.value;
    const rule = isMap(v) ? v.get('ops', true) : v;
    const isAll = text(rule) === 'all';
    const line = pair ? lineOf(lc, pair.key) : 0;
    return {
      role,
      ops: isAll ? [...OPS] : list(rule),
      only: isMap(v) ? text(v.get('only', true)) : '',
      where: isMap(v) ? text(v.get('where', true)) : '',
      all: isAll,
      line,
      problems: line ? diagnostics.filter((d) => d.line === line) : [],
    };
  });
}

/** Ops that give `row.role` exactly `ops` with these row rules (empty ops: no access). */
export function permissionOps(
  row: PermissionRow,
  ops: string[],
  only: string,
  where: string = row.where,
): PatchOp[] {
  const sorted = OPS.filter((o) => ops.includes(o));
  const rule = where.trim();
  if (sorted.join(',') === row.ops.join(',') && only === row.only && rule === row.where) return [];
  const at = `permissions.${row.role}`;
  if (!sorted.length) return row.line ? [{ at, remove: true }] : [];
  const value = sorted.length === OPS.length && !only && !rule ? 'all' : [...sorted];
  if (!only && !rule) return [{ at, set: value }];
  return [{ at, set: { ops: value, ...(only ? { only } : {}), ...(rule ? { where: rule } : {}) } }];
}

export interface Transition {
  name: string;
  from: string[];
  to: string;
  roles: string[];
  label: string;
  labelMap: boolean;
  notify: { to: string; title: NoticeText }[];
  /** Expression that must be true to run it; '' when none. */
  if: string;
  /** Fields that must have a value. */
  require: string[];
  /** How many people must agree: '', a number or `each` role; `when` limits it (D-254). */
  approvals: { need: string; when: string };
  /** People who may not run it: created_by, link fields to user, transitions. */
  notBy: string[];
  /** Print view to email once it ran; '' when none (faz-25/05b). */
  send: string;
  /** Fields it writes, with their expressions. */
  set: { field: string; value: string }[];
  line: number;
  problems: StudioDiagnostic[];
}

export interface Workflow {
  field: string;
  initial: string;
  final: string[];
  /** States whose records nobody changes (D-253). */
  locked: string[];
  /** Closed records may be corrected; empty lists: not written (D-250). */
  amend?: { from: string[]; roles: string[] };
  transitions: Transition[];
  /** Options of the workflow field, in order. */
  states: string[];
  /** The line that draws it (D-363); undefined when none can. */
  line?: string;
}

/** The object's workflow; undefined when it has none. */
export function workflowOf(
  source: string,
  lang: Lang = 'en',
  diagnostics: StudioDiagnostic[] = [],
): Workflow | undefined {
  const lc = new LineCounter();
  const doc = parseDocument(source, { lineCounter: lc });
  const wf = doc.get('workflow', true);
  if (!isMap(wf)) return undefined;
  const field = text(wf.get('field', true));
  const opts = doc.getIn(['fields', field, 'options'], true);
  const states = isSeq(opts)
    ? opts.items.map((o) => (isMap(o) ? text(o.get('value', true)) : text(o))).filter(Boolean)
    : [];
  const tr = wf.get('transitions', true);
  const transitions: Transition[] = [];
  if (isMap(tr))
    for (const p of tr.items) {
      const v = p.value;
      if (!isMap(v)) continue;
      const lbl = v.get('label', true);
      const notify = v.get('notify', true);
      const sets = v.get('set', true);
      const many = v.get('approvals', true);
      const start = (p.key as Node).range?.[0] ?? 0;
      const end = (v as Node).range?.[1] ?? start;
      const line = lc.linePos(start).line;
      const endLine = Math.max(line, lc.linePos(Math.max(start, end - 1)).line);
      const name = text(p.key);
      transitions.push({
        name,
        from: list(v.get('from', true)),
        to: text(v.get('to', true)),
        roles: list(v.get('roles', true)),
        label: isMap(lbl)
          ? i18nLabel(lbl.toJSON() as Record<string, string>, lang)
          : text(lbl) || name,
        labelMap: isMap(lbl),
        notify: isSeq(notify)
          ? notify.items.map((n) => ({
              to: isMap(n) ? text(n.get('to', true)) : '',
              title: isMap(n) ? readNoticeText(n.toJSON().title) : '',
            }))
          : [],
        if: text(v.get('if', true)),
        require: list(v.get('require', true)),
        approvals: isMap(many)
          ? { need: text(many.get('need', true)), when: text(many.get('if', true)) }
          : { need: text(many), when: '' },
        notBy: list(v.get('not_by', true)),
        send: text(v.get('send', true)),
        set: isMap(sets)
          ? sets.items.map((x) => ({ field: text(x.key), value: text(x.value) }))
          : [],
        line,
        problems: diagnostics.filter((d) => d.line >= line && d.line <= endLine),
      });
    }
  const amend = wf.get('amend', true);
  const line = doc.errors.length ? undefined : workflowLine(doc.toJS());
  return {
    ...(line === undefined ? {} : { line }),
    ...(isMap(amend)
      ? {
          amend: { from: list(amend.get('from', true)), roles: list(amend.get('roles', true)) },
        }
      : {}),
    field,
    initial: text(wf.get('initial', true)),
    final: list(wf.get('final', true)),
    locked: list(wf.get('locked', true)),
    transitions,
    states,
  };
}

const tat = (name: string, key?: string) => `workflow.transitions.${name}${key ? `.${key}` : ''}`;
const oneOrMany = (xs: string[]) => (xs.length === 1 ? xs[0]! : xs);

export interface TransitionEdit {
  from?: string[];
  to?: string;
  roles?: string[];
  label?: string;
  notify?: { to: string; title: NoticeText }[];
  if?: string;
  require?: string[];
  approvals?: { need: string; when: string };
  notBy?: string[];
  send?: string;
  /** One field to write; '' stops writing it. */
  set?: { field: string; value: string };
}

/** Ops that make transition `cur` look like `next` (only what changed). */
export function transitionOps(
  cur: Transition,
  next: TransitionEdit,
  lang: Lang = 'en',
): PatchOp[] | string {
  const ops: PatchOp[] = [];
  const n = cur.name;
  if (next.from && next.from.join(',') !== cur.from.join(',')) {
    if (!next.from.length) return `'${n}' needs a from state`;
    ops.push({ at: tat(n, 'from'), set: oneOrMany(next.from) });
  }
  if (next.to !== undefined && next.to !== cur.to) {
    if (!next.to) return `'${n}' needs a to state`;
    ops.push({ at: tat(n, 'to'), set: next.to });
  }
  if (next.roles && next.roles.join(',') !== cur.roles.join(','))
    ops.push(
      next.roles.length
        ? { at: tat(n, 'roles'), set: next.roles }
        : { at: tat(n, 'roles'), remove: true },
    );
  if (next.label !== undefined && next.label.trim() !== cur.label) {
    const l = next.label.trim();
    if (!l) ops.push({ at: tat(n, 'label'), remove: true });
    else ops.push({ at: tat(n, cur.labelMap ? `label.${lang}` : 'label'), set: l });
  }
  if (next.notify && JSON.stringify(next.notify) !== JSON.stringify(cur.notify)) {
    const keep = next.notify.filter(
      (x) => x.to.trim() && (typeof x.title !== 'string' || x.title.trim()),
    );
    ops.push(
      keep.length ? { at: tat(n, 'notify'), set: keep } : { at: tat(n, 'notify'), remove: true },
    );
  }
  if (next.if !== undefined && next.if.trim() !== cur.if)
    ops.push(
      next.if.trim()
        ? { at: tat(n, 'if'), set: next.if.trim() }
        : { at: tat(n, 'if'), remove: true },
    );
  if (next.require && next.require.join(',') !== cur.require.join(','))
    ops.push(
      next.require.length
        ? { at: tat(n, 'require'), set: next.require }
        : { at: tat(n, 'require'), remove: true },
    );
  if (next.notBy && next.notBy.join(',') !== cur.notBy.join(','))
    ops.push(
      next.notBy.length
        ? { at: tat(n, 'not_by'), set: next.notBy }
        : { at: tat(n, 'not_by'), remove: true },
    );
  if (next.approvals) {
    const { need, when } = next.approvals;
    const value = need === 'each' ? need : Number(need);
    if (need !== cur.approvals.need || when.trim() !== cur.approvals.when)
      ops.push(
        need
          ? {
              at: tat(n, 'approvals'),
              set: when.trim() ? { need: value, if: when.trim() } : value,
            }
          : { at: tat(n, 'approvals'), remove: true },
      );
  }
  if (next.send !== undefined && next.send !== cur.send)
    ops.push(
      next.send ? { at: tat(n, 'send'), set: next.send } : { at: tat(n, 'send'), remove: true },
    );
  if (next.set) {
    const { field } = next.set;
    const value = next.set.value.trim();
    const was = cur.set.find((x) => x.field === field);
    if (!field) return 'pick the field to write';
    if (!value && !was) return `write a value for '${field}', like now() or $user`;
    if (!value) ops.push({ at: tat(n, cur.set.length > 1 ? `set.${field}` : 'set'), remove: true });
    else if (value !== was?.value) ops.push({ at: tat(n, `set.${field}`), set: value });
  }
  return ops;
}

const NAME_RE = /^[a-z][a-z0-9_]*$/;

export function addTransitionOps(
  wf: Workflow,
  name: string,
  from: string,
  to: string,
): PatchOp[] | string {
  const n = name.trim();
  if (!NAME_RE.test(n)) return 'use lower-case letters, digits and _ (start with a letter)';
  if (wf.transitions.some((x) => x.name === n)) return `'${n}' already exists`;
  if (!from || !to) return 'pick the from and to states';
  return [{ at: tat(n), set: { from, to } }];
}

export const removeTransitionOps = (wf: Workflow, name: string): PatchOp[] | string =>
  wf.transitions.length > 1
    ? [{ at: tat(name), remove: true }]
    : 'a workflow needs a transition: remove the workflow instead';

/**
 * Ops for a first workflow on select field `field`, as `drawn` (`a > b | c`): a string is what is
 * wrong with it. Without it a transition leads from each option to the next.
 * Without a default new records start at the first option.
 */
export function newWorkflowOps(
  field: string,
  states: string[],
  byDefault = '',
  drawn?: string,
): PatchOp[] | string {
  if (states.length < 2) return `'${field}' needs two options for a workflow`;
  const flow =
    drawn === undefined
      ? { states, steps: states.slice(1).map((to, i): FlowStep => ({ from: [states[i]!], to })) }
      : parseFlow(drawn);
  if (typeof flow === 'string') return flow;
  const unknown = flow.states.find((s) => !states.includes(s));
  if (unknown !== undefined) return `'${unknown}' is not an option of ${field}`;
  return [
    {
      at: 'workflow',
      set: {
        field,
        transitions: Object.fromEntries(
          flow.steps.map((x) => [
            x.name ?? `to_${nameFrom(x.to)}`,
            { from: x.from.length > 1 ? x.from : x.from[0], to: x.to },
          ]),
        ),
      },
    },
    ...(byDefault ? [] : [{ at: `fields.${field}.default`, set: flow.states[0] }]),
    // Only transitions change it (WF006).
    { at: `fields.${field}.readonly`, set: true },
  ];
}

/** What another line changes in the workflow of an object file, as patch and in words. */
export function redrawOps(
  source: string,
  line: string,
): { ops: PatchOp[]; added: string[]; changed: string[]; gone: string[] } | string {
  const r = redrawWorkflow(parseDocument(source).toJS(), line, (s) => `to_${nameFrom(s)}`);
  return r ?? 'the workflow cannot be read';
}

export function lockedOps(wf: Workflow, locked: string[]): PatchOp[] {
  const sorted = wf.states.filter((s) => locked.includes(s));
  return sorted.length
    ? [{ at: 'workflow.locked', set: sorted }]
    : [{ at: 'workflow.locked', remove: true }];
}

export function finalOps(wf: Workflow, final: string[]): PatchOp[] {
  const sorted = wf.states.filter((s) => final.includes(s));
  if (sorted.join(',') === wf.final.join(',')) return [];
  return sorted.length
    ? [{ at: 'workflow.final', set: sorted }]
    : [{ at: 'workflow.final', remove: true }];
}

/** Lets people correct closed records, or no longer; empty lists stand for the defaults. */
export function amendOps(
  wf: Workflow,
  next: { from?: string[]; roles?: string[] } | undefined,
): PatchOp[] {
  if (!next) return wf.amend ? [{ at: 'workflow.amend', remove: true }] : [];
  const from = next.from ?? wf.amend?.from ?? [];
  const roles = next.roles ?? wf.amend?.roles ?? [];
  const states = wf.states.filter((s) => from.includes(s));
  return [
    {
      at: 'workflow.amend',
      set: { ...(states.length ? { from: states } : {}), ...(roles.length ? { roles } : {}) },
    },
  ];
}

export function initialOps(wf: Workflow, initial: string): PatchOp[] {
  if (initial === wf.initial) return [];
  return initial
    ? [{ at: 'workflow.initial', set: initial }]
    : [{ at: 'workflow.initial', remove: true }];
}

/** States with no way out when `final` is not written. */
export function finalStates(wf: Workflow): string[] {
  if (wf.final.length) return wf.final;
  const out = new Set(wf.transitions.flatMap((t) => t.from));
  return wf.states.filter((s) => !out.has(s));
}

export interface DiagramNode {
  state: string;
  x: number;
  y: number;
  initial: boolean;
  final: boolean;
}

export interface DiagramEdge {
  name: string;
  label: string;
  from: string;
  to: string;
}

/** Layered layout: columns by distance from the initial state, rows in option order. */
export function workflowDiagram(
  wf: Workflow,
  defaultState = '',
): { nodes: DiagramNode[]; edges: DiagramEdge[]; width: number; height: number } {
  const initial = wf.initial || defaultState || wf.states[0] || '';
  const rank = new Map<string, number>([[initial, 0]]);
  const queue = [initial];
  while (queue.length) {
    const s = queue.shift()!;
    for (const t of wf.transitions)
      if (t.from.includes(s) && !rank.has(t.to)) {
        rank.set(t.to, rank.get(s)! + 1);
        queue.push(t.to);
      }
  }
  const states = [
    ...wf.states,
    ...wf.transitions.flatMap((t) => [...t.from, t.to]).filter((s) => !wf.states.includes(s)),
  ].filter((s, i, a) => a.indexOf(s) === i);
  const maxRank = Math.max(0, ...rank.values());
  const finals = new Set(finalStates(wf));
  const rows = new Map<number, number>();
  const nodes = states.map((state) => {
    const r = rank.get(state) ?? maxRank + 1;
    const row = rows.get(r) ?? 0;
    rows.set(r, row + 1);
    return { state, x: r, y: row, initial: state === initial, final: finals.has(state) };
  });
  const edges = wf.transitions.flatMap((t) =>
    t.from.map((from) => ({ name: t.name, label: t.label, from, to: t.to })),
  );
  return {
    nodes,
    edges,
    width: Math.max(...nodes.map((n) => n.x), 0) + 1,
    height: Math.max(...[...rows.values()], 1),
  };
}

/** Text form of the permissions and the workflow (D-044). */
export function renderAccess(rows: PermissionRow[], wf: Workflow | undefined): string {
  const lines = ['permissions:'];
  for (const r of rows) {
    const ops = r.all ? 'all' : r.ops.length ? r.ops.join(', ') : '—';
    lines.push(
      `  ${r.role}: ${ops}${r.only ? ` (only ${r.only})` : ''}${r.where ? ` where ${r.where}` : ''}`,
    );
    for (const p of r.problems) lines.push(`    ! ${p.line} ${p.code} ${p.message}`);
  }
  if (!wf) {
    lines.push('workflow: none');
    return lines.join('\n');
  }
  const head = [
    `initial ${wf.initial || wf.states[0] || '?'}`,
    `final ${finalStates(wf).join(', ')}`,
  ];
  lines.push(`workflow on ${wf.field} (${head.join('; ')}):`);
  if (wf.line) lines.push(`  drawn: ${wf.line}`);
  for (const t of wf.transitions) {
    const who = t.roles.length ? ` [${t.roles.join(', ')}]` : '';
    const conditions = [
      t.if && ` if ${t.if}`,
      t.require.length && ` require ${t.require.join(', ')}`,
      t.notBy.length && ` not by ${t.notBy.join(', ')}`,
      t.set.length && ` set ${t.set.map((x) => `${x.field} = ${x.value}`).join(', ')}`,
    ]
      .filter(Boolean)
      .join('');
    const notify = t.notify.length ? ` notify ${t.notify.map((n) => n.to).join(', ')}` : '';
    lines.push(`  ${t.name}: ${t.from.join('|')} -> ${t.to}${who}${notify}${conditions}`);
    for (const p of t.problems) lines.push(`    ! ${p.line} ${p.code} ${p.message}`);
  }
  return lines.join('\n');
}
