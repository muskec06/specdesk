// SPDX-License-Identifier: AGPL-3.0-or-later
/** Options by their label in `--values` (faz-39/05): people say "North hall", the record keeps `north`. */
import type { Field, ObjectDef } from '@specdesk/spec';

const same = (s: string) => s.trim().toLocaleLowerCase('en');

/** The value a text stands for: itself, or the one option with that label in any language. */
function optionOf(f: Field, v: unknown): unknown {
  if (typeof v !== 'string' || f.options!.some((o) => o.value === v)) return v;
  const named = f.options!.filter((o) => Object.values(o.label).some((l) => same(l) === same(v)));
  return named.length === 1 ? named[0]!.value : v;
}

/** Values of a record with options by label turned into their values, rows of tables too. */
export function byLabels(
  def: Pick<ObjectDef, 'fields'>,
  values: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).map(([name, v]) => {
      const f = def.fields.find((x) => x.name === name);
      if (f?.type === 'table' && f.fields && Array.isArray(v)) {
        const rows = { fields: f.fields };
        return [
          name,
          v.map((r: unknown) =>
            typeof r === 'object' && r !== null ? byLabels(rows, r as Record<string, unknown>) : r,
          ),
        ];
      }
      if (!f?.options) return [name, v];
      return [name, Array.isArray(v) ? v.map((x) => optionOf(f, x)) : optionOf(f, v)];
    }),
  );
}
