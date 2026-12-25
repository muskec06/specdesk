// SPDX-License-Identifier: AGPL-3.0-or-later
/** Workflow state display (D-074): one badge rule for forms, lists and boards. */
import { optionTones, type Field, type ObjectDef, type OptionTone } from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';

/** Meaning of a value's color; the rule is `optionTones` (D-203). */
export type StateTone = OptionTone;

const cache = new WeakMap<ObjectDef, Map<string, Record<string, StateTone> | undefined>>();

/** Tone per value of a select field, or undefined when its options are only categories. */
export function tonesOf(
  def: ObjectDef,
  /** One over links is given as such: it brings its own colours. */
  at: string | Field,
): Record<string, StateTone> | undefined {
  const field = typeof at === 'string' ? at : at.name;
  if (typeof at !== 'string' && field.includes('.')) return optionTones(at);
  const known = cache.get(def) ?? new Map<string, Record<string, StateTone> | undefined>();
  cache.set(def, known);
  if (!known.has(field)) {
    const f = def.fields.find((x) => x.name === field);
    known.set(field, f?.options ? optionTones(f, def.workflow) : undefined);
  }
  return known.get(field);
}

export interface StateBadge {
  value: string;
  label: string;
  tone: StateTone;
}

/** The badge of a workflow state, or undefined when the object has no workflow. */
export function stateBadge(def: ObjectDef, value: unknown, lang: Lang): StateBadge | undefined {
  const wf = def.workflow;
  if (!wf || typeof value !== 'string') return undefined;
  const opt = def.fields.find((f) => f.name === wf.field)?.options?.find((o) => o.value === value);
  const tone = tonesOf(def, wf.field)?.[value] ?? 'neutral';
  return { value, label: opt ? label(opt.label, lang) : value, tone };
}
