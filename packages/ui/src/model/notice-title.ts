// SPDX-License-Identifier: AGPL-3.0-or-later
/** Titles an app gives its notices, in the words of who reads them (faz-38/05a, D-370). */
import { besideIt, namedField, type ObjectDef } from '@specdesk/spec/browser';
import { label } from '../i18n.js';
import { formatValue, type FormatOptions } from './format.js';

/** As the server keeps them with a notice. */
export interface TitleWords {
  text: Record<string, string>;
  values: Record<string, unknown>;
  linked?: Record<string, string>;
}

/** Fields read as on a screen: labels, amounts with their currency, titles of linked records. */
export function sayTitle(
  w: TitleWords,
  def: ObjectDef | undefined,
  fmt: FormatOptions,
  objects: readonly ObjectDef[] = [],
): string {
  return label(w.text, fmt.lang).replace(/\{([^}]*)\}/g, (whole, name: string) => {
    // Braces nobody filled are the hook's own.
    if (!Object.hasOwn(w.values, name)) return whole;
    const v = w.values[name];
    if (v === null || v === undefined) return '';
    if (name === 'record_name' || name === 'id') return String(v);
    const f = namedField(objects, def, name)?.field;
    // Gone since, or not for this reader.
    if (!f) return '';
    if (f.type === 'link') return w.linked?.[name] ?? '';
    try {
      return formatValue(f, v, fmt, besideIt(w.values, name));
    } catch {
      // The field has another type by now.
      return String(v);
    }
  });
}
