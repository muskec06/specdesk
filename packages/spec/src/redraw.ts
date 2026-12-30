// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A workflow that is there, drawn again (faz-37/05, D-363): its line, and what another line changes
 * in the object file. Shared by `scaffold workflow` and the studio; both apply the same patch.
 */
import { parseFlow } from './flow.js';
import { isPlainObject } from './util.js';

/** A step of a patch of a spec file, as `spec_patch` and the studio take it. */
export interface RedrawOp {
  at: string;
  set?: unknown;
  remove?: boolean;
  move?: number;
}

export interface Redrawn {
  ops: RedrawOp[];
  /** `state x`, `step go: a -> b`. */
  added: string[];
  changed: string[];
  /** Steps with what goes with them: `step pay (roles, notify)`. */
  gone: string[];
  goneStates: string[];
}

interface Step {
  name: string;
  from: string[];
  to: string;
  /** The transition as written. */
  raw: Record<string, unknown>;
}

interface Drawn {
  field: string;
  states: string[];
  initial: string;
  steps: Step[];
  raw: Record<string, unknown>;
}

const NAME = /^[a-z][a-z0-9_]*$/;
const texts = (v: unknown): string[] => (v === undefined ? [] : [v].flat().map(String));

function read(object: unknown): Drawn | undefined {
  const o = isPlainObject(object) ? object : {};
  const raw = o['workflow'];
  if (!isPlainObject(raw) || !isPlainObject(raw['transitions'])) return undefined;
  const field = String(raw['field']);
  const def = isPlainObject(o['fields']) ? o['fields'][field] : undefined;
  if (!isPlainObject(def) || !Array.isArray(def['options'])) return undefined;
  const states = def['options'].map((x) => String(isPlainObject(x) ? x['value'] : x));
  const steps = Object.entries(raw['transitions']).map(([name, t]): Step => {
    const r = isPlainObject(t) ? t : {};
    return { name, from: texts(r['from']), to: String(r['to']), raw: r };
  });
  return {
    field,
    states,
    initial: texts(raw['initial'] ?? def['default'])[0] ?? states[0] ?? '',
    steps,
    raw,
  };
}

/** The line that draws the workflow of an object file; undefined when there is none, or no line can. */
export function workflowLine(object: unknown): string | undefined {
  const w = read(object);
  return w && lineOf(w);
}

function lineOf(w: Drawn): string | undefined {
  const left = w.steps.flatMap((s) => s.from.map((from) => ({ name: s.name, from, to: s.to })));
  const order = [w.initial, ...w.states.filter((s) => s !== w.initial)];
  const ways: string[] = [];
  const seen = new Set<string>();
  for (const start of order)
    while (left.some((e) => e.from === start)) {
      const parts = [start];
      seen.add(start);
      for (let at: string | undefined = start; at !== undefined;) {
        // Two steps to one state stand in ways of their own.
        const here = left.filter(
          (e, i) => e.from === at && left.findIndex((x) => x.from === at && x.to === e.to) === i,
        );
        for (const e of here) {
          left.splice(left.indexOf(e), 1);
          seen.add(e.to);
        }
        parts.push(here.map((e) => `${e.name}:${e.to}`).join(' | '));
        const only: string | undefined = here.length === 1 ? here[0]!.to : undefined;
        at = left.some((e) => e.from === only) ? only : undefined;
      }
      ways.push(parts.join(' > '));
    }
  const alone = order.filter((s) => !seen.has(s));
  const line = [
    ...(alone[0] === w.initial ? alone : ways),
    ...(alone[0] === w.initial ? ways : alone),
  ].join(', ');
  // A name with a comma or a sign of the line cannot stand in it.
  const back = parseFlow(line);
  const shape = (steps: { name?: string; from: string[]; to: string }[]) =>
    steps
      .map((s) => `${s.name}:${[...s.from].sort().join()}>${s.to}`)
      .sort()
      .join(';');
  return typeof back !== 'string' &&
    !back.chain &&
    back.states[0] === w.initial &&
    shape(back.steps) === shape(w.steps) &&
    [...back.states].sort().join() === [...w.states].sort().join()
    ? line
    : undefined;
}

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/**
 * What `line` changes. A step keeps its roles, conditions and notices when the line names it, or
 * gives no name and leads to the same state. A string is what is wrong; undefined: no workflow.
 */
export function redrawWorkflow(
  object: unknown,
  line: string,
  /** The name of a new step to this state. */
  nameFor: (state: string) => string = (s) => s,
): Redrawn | string | undefined {
  const w = read(object);
  if (!w) return undefined;
  const flow = parseFlow(line);
  if (typeof flow === 'string') return flow;
  const { states } = flow;
  if (states.length < 2) return 'a workflow needs two states';
  if (!states.some((s) => w.states.includes(s)))
    return `none of these states is in the workflow${lineOf(w) ? `; it is: ${lineOf(w)}` : ''}`;
  const unfit =
    states.find((s) => !w.states.includes(s) && !NAME.test(s)) ??
    flow.steps.find((s) => s.name && !NAME.test(s.name) && !w.steps.some((x) => x.name === s.name))
      ?.name;
  if (unfit !== undefined) return `'${unfit}' is not a lower_snake_case name`;

  const named = new Set(flow.steps.flatMap((s) => s.name ?? []));
  const next: { name: string; from: string[]; to: string }[] = [];
  for (const s of flow.steps) {
    if (s.name !== undefined) {
      next.push({ name: s.name, from: s.from, to: s.to });
      continue;
    }
    const here = w.steps.filter((x) => x.to === s.to && !named.has(x.name));
    const kept = here
      .map((x) => ({ name: x.name, from: x.from.filter((f) => s.from.includes(f)), to: s.to }))
      .filter((x) => x.from.length);
    const rest = s.from.filter((f) => !kept.some((x) => x.from.includes(f)));
    if (rest.length)
      if (here.length !== 1) kept.push({ name: nameFor(s.to), from: rest, to: s.to });
      else if (kept[0]) kept[0].from.push(...rest);
      else kept.push({ name: here[0]!.name, from: rest, to: s.to });
    next.push(...kept);
  }
  const twice = next.find((x, i) => next.findIndex((y) => y.name === x.name) < i)?.name;
  if (twice) return `two steps are called '${twice}'; name them: name:state`;
  const bad = next.find((x) => !NAME.test(x.name))?.name;
  if (bad) return `'${bad}' is not a lower_snake_case name`;

  const out: Redrawn = { ops: [], added: [], changed: [], gone: [], goneStates: [] };
  const { ops } = out;
  const at = (...path: string[]) => ['workflow', ...path].join('.');

  // The options that stay keep their place, label and tone; a new one stands after the one before it.
  const options = `fields.${w.field}.options`;
  const now = [...w.states];
  for (const s of w.states.filter((x) => !states.includes(x))) {
    ops.push({ at: `${options}.${now.indexOf(s)}`, remove: true });
    now.splice(now.indexOf(s), 1);
    out.goneStates.push(s);
  }
  states.forEach((s, i) => {
    if (w.states.includes(s)) return;
    const place = i ? now.indexOf(states[i - 1]!) + 1 : 0;
    ops.push({ at: `${options}.-`, set: s });
    if (place < now.length) ops.push({ at: `${options}.${now.length}`, move: place - now.length });
    now.splice(place, 0, s);
    out.added.push(`state ${s}`);
  });
  if (states[0] !== w.initial) {
    ops.push({
      at: w.raw['initial'] === undefined ? `fields.${w.field}.default` : at('initial'),
      set: states[0],
    });
    out.changed.push(`records start in ${states[0]}`);
  }

  // New steps first: a map without any would be written anew.
  const text = (s: { from: string[]; to: string }) => `${s.from.join(' | ')} -> ${s.to}`;
  const oneOrMany = (xs: string[]) => (xs.length === 1 ? xs[0] : xs);
  for (const s of next) {
    const old = w.steps.find((x) => x.name === s.name);
    const path = at('transitions', s.name);
    if (!old) {
      ops.push({ at: path, set: { from: oneOrMany(s.from), to: s.to } });
      // Said because nobody else says it: `check` finds nothing wrong with it.
      out.added.push(`step ${s.name}: ${text(s)} (no roles: for all who may change the record)`);
      continue;
    }
    const from = !sameSet(old.from, s.from);
    if (from) ops.push({ at: `${path}.from`, set: oneOrMany(s.from) });
    if (old.to !== s.to) ops.push({ at: `${path}.to`, set: s.to });
    if (from || old.to !== s.to) out.changed.push(`step ${s.name}: ${text(s)}`);
  }
  const goneSteps = w.steps.filter((x) => !next.some((s) => s.name === x.name));
  for (const s of goneSteps) {
    ops.push({ at: at('transitions', s.name), remove: true });
    const more = Object.keys(s.raw).filter((k) => !['from', 'to', 'label'].includes(k));
    out.gone.push(`step ${s.name}${more.length ? ` (${more.join(', ')})` : ''}`);
  }
  out.gone.push(...out.goneStates.map((s) => `state ${s}`));

  // What else names a state or a step of the workflow.
  const setList = (path: string, was: string[], list: string[]) => {
    if (!sameSet(was, list))
      ops.push(list.length ? { at: path, set: list } : { at: path, remove: true });
  };
  if (w.raw['final'] !== undefined) {
    const final = texts(w.raw['final']);
    const ended = w.states.filter((s) => !w.steps.some((x) => x.from.includes(s)));
    // A state nothing leaves any more is an end; one that had none before and was not called so stays.
    setList(
      at('final'),
      final,
      now.filter((s) => flow.final.includes(s) && (final.includes(s) || !ended.includes(s))),
    );
  }
  const staying = (v: unknown) => texts(v).filter((s) => now.includes(s));
  if (w.raw['locked'] !== undefined)
    setList(at('locked'), texts(w.raw['locked']), staying(w.raw['locked']));
  const amend = w.raw['amend'];
  if (isPlainObject(amend) && amend['from'] !== undefined)
    setList(at('amend', 'from'), texts(amend['from']), staying(amend['from']));
  for (const s of next) {
    const not = texts(w.steps.find((x) => x.name === s.name)?.raw['not_by']);
    setList(
      at('transitions', s.name, 'not_by'),
      not,
      not.filter((n) => !goneSteps.some((g) => g.name === n)),
    );
  }
  return out;
}
