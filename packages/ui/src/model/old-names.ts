// SPDX-License-Identifier: AGPL-3.0-or-later
/** Names in the history of steps and options that the app does not have any more (D-371). */
import { humanize, type Field, type ObjectDef } from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';
import type { OldNames } from './source.js';

/** A step by its label, else by the last one it had; without one its name made readable. */
export function stepName(
  def: ObjectDef | undefined,
  name: string,
  lang: Lang,
  old?: OldNames,
): string {
  const now = def?.workflow?.transitions.find((x) => x.name === name)?.label;
  return label(now ?? old?.transition ?? { en: humanize(name) }, lang);
}

/** The field with the options of `value` that have gone, so that it prints their labels. */
export function withOld(f: Field, value: unknown, old?: OldNames): Field {
  const { options } = f;
  if (!options) return f;
  const gone = [value]
    .flat()
    .filter((v): v is string => typeof v === 'string' && !options.some((x) => x.value === v));
  if (!gone.length) return f;
  const labels =
    old?.options && Object.hasOwn(old.options, f.name) ? old.options[f.name]! : undefined;
  return {
    ...f,
    options: [
      ...options,
      ...gone.map((v) => ({
        value: v,
        // `EUR` and `10` are their own names.
        label: (labels && Object.hasOwn(labels, v) ? labels[v] : undefined) ?? {
          en: /[a-z]/.test(v) ? humanize(v) : v,
        },
      })),
    ],
  };
}
