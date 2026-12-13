// SPDX-License-Identifier: AGPL-3.0-or-later
/** Workflow state display (D-074): one badge rule for forms, lists and boards. */
import type { ObjectDef } from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';

/** initial = not started, final = finished, anything else = in progress. */
export type StateTone = 'neutral' | 'accent' | 'success';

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
  const tone: StateTone =
    value === wf.initial ? 'neutral' : wf.final.includes(value) ? 'success' : 'accent';
  return { value, label: opt ? label(opt.label, lang) : value, tone };
}
