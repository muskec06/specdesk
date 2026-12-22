// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the color of a select option means (D-203). One rule for badges, boards and calendars:
 * the option's own `tone:`, else a common word in its value (`urgent`, `approved`), else for a
 * workflow state its place in the workflow. Pure, safe for the browser.
 */
import type { Field, Workflow } from './model.js';

export const TONES = ['neutral', 'accent', 'success', 'warning', 'danger'] as const;
export type OptionTone = (typeof TONES)[number];

/** Words with the same meaning in any business; a value's `_` parts are looked up, worst first. */
const WORDS: Record<OptionTone, string> = {
  danger:
    'urgent critical blocker blocked rejected declined failed error overdue lost expired unpaid',
  warning: 'high pending waiting hold paused partial late delayed warning',
  success:
    'approved done completed complete resolved paid won active passed received delivered published accepted confirmed',
  accent: 'open submitted sent progress running ordered normal medium',
  neutral: 'new draft low none closed cancelled canceled archived inactive',
};
const ORDER = ['danger', 'warning', 'success', 'accent', 'neutral'] as const;
const BY_WORD = new Map<string, OptionTone>(
  ORDER.flatMap((tone) => WORDS[tone].split(' ').map((w) => [w, tone] as const)),
);

function wordTone(value: string): OptionTone | undefined {
  const parts = value.toLowerCase().split(/[^a-z]+/);
  if (parts.some((p) => p === 'not' || p === 'no' || p === 'non')) return undefined;
  const found = new Set(parts.map((p) => BY_WORD.get(p)));
  return ORDER.find((t) => found.has(t));
}

/**
 * Tone per option value; undefined when the options are only categories (web, phone, …), which
 * then keep the plain badge and the chart colors. Known words count when at least half of the
 * options have one, so a single coincidence does not color a list of categories.
 */
export function optionTones(
  field: Pick<Field, 'name' | 'options'>,
  workflow?: Pick<Workflow, 'field' | 'initial' | 'final'>,
): Record<string, OptionTone> | undefined {
  const options = field.options ?? [];
  const states = workflow?.field === field.name ? workflow : undefined;
  const words = new Map(options.map((o) => [o.value, wordTone(o.value)]));
  const known = [...words.values()].filter(Boolean).length;
  const useWords = states !== undefined || known * 2 >= options.length;
  const out: Record<string, OptionTone> = {};
  for (const o of options) {
    const tone =
      o.tone ??
      (useWords ? words.get(o.value) : undefined) ??
      (states
        ? o.value === states.initial
          ? 'neutral'
          : states.final.includes(o.value)
            ? 'success'
            : 'accent'
        : undefined);
    if (tone) out[o.value] = tone;
  }
  return Object.keys(out).length ? out : undefined;
}
