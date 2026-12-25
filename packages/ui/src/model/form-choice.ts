// SPDX-License-Identifier: AGPL-3.0-or-later
/** A linked record a public form offers, in words (faz-28/03). */
import { label } from '../i18n.js';
import { formatValue, type FormatOptions } from './format.js';
import type { AskedField } from './source.js';

/** Types whose value says by itself what it is; a number or yes/no needs its name. */
const PLAIN = new Set(['text', 'select', 'multiselect', 'date', 'datetime', 'money']);

/** The first value shown is what the choice is called; the others follow it. */
export function choiceText(
  field: AskedField,
  values: Record<string, unknown>,
  o: FormatOptions,
): { title: string; more: string } {
  const parts = (field.show ?? []).flatMap((f, i) => {
    const text = formatValue(f, values[f.name], o, values);
    if (!text) return [];
    return [i === 0 || PLAIN.has(f.type) ? text : `${label(f.label, o.lang)}: ${text}`];
  });
  return { title: parts[0] ?? '—', more: parts.slice(1).join(' · ') };
}
