// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentContext, ComponentData } from '@specdesk/ui';

/** Records per option of a select field, in the field's order: a pipeline of steps. */
export const props = {
  object: 'object',
  field: 'string',
  // Options left out of the pipeline, e.g. cancelled.
  skip: 'string[]?',
} as const;

export interface Props {
  object: string;
  field: string;
  skip?: string[];
}

export interface Step {
  value: string;
  label: string;
  count: number;
}

export function data(p: Props) {
  return { object: p.object, query: 'limit=500' };
}

export function steps(p: Props, d: ComponentData, ctx: ComponentContext): Step[] {
  const field = ctx.object?.fields.find((f) => f.name === p.field);
  return (field?.options ?? [])
    .filter((o) => !p.skip?.includes(o.value))
    .map((o) => ({
      value: o.value,
      label: ctx.label(o.label),
      count: d.rows.filter((r) => r[p.field] === o.value).length,
    }));
}

export function text(p: Props, d: ComponentData, ctx: ComponentContext): string {
  const all = steps(p, d, ctx);
  if (!all.length) return `(${p.field} has no options)`;
  return all.map((s) => `${s.label} ${s.count}`).join(' → ');
}
