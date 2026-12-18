// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentContext } from '@specdesk/ui';

/**
 * A field widget for a state-like select: where the value stands among the options, in
 * order. The last option (e.g. cancelled) is an exit, not a step.
 */
export const props = { value: 'string?' } as const;

export interface Props {
  value?: string;
  field: string;
}

export interface StepState {
  steps: { value: string; label: string; state: 'done' | 'current' | 'todo' }[];
  /** 1-based position of the value; 0 for the exit option or no value. */
  at: number;
  label: string;
}

export function stepState(p: Props, ctx: ComponentContext): StepState {
  const options = ctx.object?.fields.find((f) => f.name === p.field)?.options ?? [];
  const path = options.slice(0, -1);
  const at = path.findIndex((o) => o.value === p.value) + 1;
  const current = options.find((o) => o.value === p.value);
  return {
    steps: path.map((o, i) => ({
      value: o.value,
      label: ctx.label(o.label),
      state: i + 1 < at ? 'done' : i + 1 === at ? 'current' : 'todo',
    })),
    at,
    label: current ? ctx.label(current.label) : '',
  };
}

export function text(p: Props, _data: unknown, ctx: ComponentContext): string {
  const s = stepState(p, ctx);
  if (!s.label) return '';
  return s.at ? `${s.at}/${s.steps.length} ${s.label}` : s.label;
}
