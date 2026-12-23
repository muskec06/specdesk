// SPDX-License-Identifier: AGPL-3.0-or-later
import { t, type Lang, type MessageKey } from '../i18n.js';

/** A measure in words, e.g. `sum` of the field labelled Total: "Sum of Total". */
export function measureText(fn: string, field: string, lang: Lang): string {
  return fn === 'sum' || fn === 'avg' || fn === 'min' || fn === 'max'
    ? t(`measure.${fn}` as MessageKey, lang, { field })
    : `${fn} ${field}`;
}
