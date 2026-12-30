// SPDX-License-Identifier: AGPL-3.0-or-later
/** A workflow as one draws it: `draft > send:sent > accept:accepted | decline:declined` (D-353). */

export interface FlowStep {
  /** Undefined: the line gives none, whoever writes it down finds one. */
  name?: string;
  from: string[];
  to: string;
}

export interface Flow {
  /** In the order in which the line names them; the first is where records start. */
  states: string[];
  steps: FlowStep[];
  /** States that nothing leaves. */
  final: string[];
  /** Only names with commas: a chain was meant, or nobody said otherwise. */
  chain: boolean;
}

/**
 * Commas separate ways, `>` leads on, `|` branches, `name:state` names the step to a state. Without
 * a `>` the states are a chain. A string is what is wrong.
 */
export function parseFlow(text: string): Flow | string {
  const chain = !text.includes('>');
  if (chain && text.includes('|')) return "'|' needs a '>' before it: a > b | c";
  const ways = chain ? [text.split(',').join('>')] : text.split(',');
  const states: string[] = [];
  const steps: FlowStep[] = [];
  for (const way of ways) {
    let before: string[] | undefined;
    for (const part of way.split('>')) {
      const here: string[] = [];
      for (const one of part.split('|')) {
        const [state, name, ...more] = one
          .split(':')
          .map((x) => x.trim())
          .reverse();
        if (!state || name === '' || more.length)
          return `'${one.trim()}' in '${way.trim()}' is not a state or name:state`;
        if (name !== undefined && !before) return `'${one.trim()}': nothing leads to '${state}'`;
        if (here.includes(state)) return `'${state}' stands twice in '${part.trim()}'`;
        here.push(state);
        if (!states.includes(state)) states.push(state);
        // Said by name a step may stay where it is: `sent > remind:sent`.
        if (name === undefined && before?.includes(state)) return `'${state}' leads to itself`;
        if (!before) continue;
        // The same step from several states is one transition.
        const same = steps.find((s) => s.to === state && s.name === name);
        const from = before.filter((s) => !same?.from.includes(s));
        if (same) same.from.push(...from);
        else steps.push({ ...(name === undefined ? {} : { name }), from, to: state });
      }
      before = here;
    }
  }
  const named = steps.flatMap((s) => s.name ?? []);
  const twice = named.find((n, i) => named.indexOf(n) < i);
  if (twice) return `the name '${twice}' leads to two states`;
  const out = new Set(steps.flatMap((s) => s.from));
  return { states, steps, final: states.filter((s) => !out.has(s)), chain };
}
