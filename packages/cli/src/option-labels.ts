// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What people type in `--values` as the record keeps it: an option by its label (faz-39/05), "North hall"
 * for `north`, and a time without an offset on the clock of the app (faz-42/03), as in an import.
 */
import { readDay } from '@specdesk/core';
import { fromWallClock, isDay, type Field, type ObjectDef } from '@specdesk/spec';

const same = (s: string) => s.trim().toLocaleLowerCase('en');

/** The value a text stands for: itself, or the one option with that label in any language. */
function optionOf(f: Field, v: unknown): unknown {
  if (typeof v !== 'string' || f.options!.some((o) => o.value === v)) return v;
  const named = f.options!.filter((o) => Object.values(o.label).some((l) => same(l) === same(v)));
  return named.length === 1 ? named[0]!.value : v;
}

/** `2026-10-05T07:00`, with a space between, or a day alone for its midnight; anything else is as it was. */
function momentOf(v: unknown, zone: string | undefined): unknown {
  const m =
    typeof v === 'string' &&
    /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d(?::\d\d)?))?$/.exec(readDay(v) ?? v.trim());
  const at = m ? new Date(`${m[1]!}T${m[2] ?? '00:00'}Z`) : undefined;
  // 30 February stays as typed and is refused.
  return m && at && isDay(m[1]!) && !Number.isNaN(at.getTime())
    ? fromWallClock(at, zone).toISOString()
    : v;
}

/** Values of a record with options by label turned into their values and times into moments, rows of tables too. */
export function asMeant(
  def: Pick<ObjectDef, 'fields'>,
  values: Record<string, unknown>,
  zone: string | undefined,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).map(([name, v]) => {
      const f = def.fields.find((x) => x.name === name);
      if (f?.type === 'table' && f.fields && Array.isArray(v)) {
        const rows = { fields: f.fields };
        return [
          name,
          v.map((r: unknown) =>
            typeof r === 'object' && r !== null
              ? asMeant(rows, r as Record<string, unknown>, zone)
              : r,
          ),
        ];
      }
      if (f?.type === 'datetime') return [name, momentOf(v, zone)];
      // 05.01.2027, as an import reads it.
      if (f?.type === 'date' && typeof v === 'string') return [name, readDay(v) ?? v];
      if (!f?.options) return [name, v];
      return [name, Array.isArray(v) ? v.map((x) => optionOf(f, x)) : optionOf(f, v)];
    }),
  );
}
