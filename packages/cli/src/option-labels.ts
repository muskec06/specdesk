// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What people type in `--values` as the record keeps it: an option by its label (faz-39/05), "North hall"
 * for `north`, a time without an offset on the clock of the app (faz-42/03), and a number as people in
 * many countries write it, `1.250,50` (faz-43/05), as in an import.
 */
import { DataError, placesOfCurrency, readDay } from '@specdesk/core';
import { fromWallClock, isDay, placesOf, type Field, type ObjectDef } from '@specdesk/spec';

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

/**
 * `1.250,50`, `1,250.50` and `10,5` as the number they are; `1.250` is 1250 for many people and 1.25 for
 * others, so it is asked, unless the field has as many places.
 */
function numberOf(f: Field, v: unknown, target: string, currency: string | undefined): unknown {
  if (typeof v !== 'string') return v;
  const s = v.trim().replace(/\s/g, '');
  const places = f.type === 'money' ? placesOfCurrency(currency ?? 'EUR') : (placesOf(f) ?? 0);
  const one = /^(-?\d{1,3})([.,])(\d{3})$/.exec(s);
  // A whole part of 0 has no thousands.
  if (one && Number(one[1]) !== 0 && places < 3)
    throw new DataError(
      target,
      'IM003',
      `'${v}' may be ${one[1]!}${one[3]!} or ${Number(`${one[1]!}.${one[3]!}`)}`,
    );
  if (/^-?(\d{1,3}(\.\d{3})+|\d+),\d+$/.test(s)) return s.replaceAll('.', '').replace(',', '.');
  if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(s)) return s.replaceAll(',', '');
  if (/^-?\d{1,3}(([.,])\d{3})(\2\d{3})+$/.test(s)) return s.replace(/[.,]/g, '');
  return v;
}

/** Values of a record with options by label turned into their values, times into moments and numbers read, rows of tables too. */
export function asMeant(
  def: Pick<ObjectDef, 'fields' | 'name'>,
  values: Record<string, unknown>,
  zone: string | undefined,
  currency?: string,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).map(([name, v]) => {
      const f = def.fields.find((x) => x.name === name);
      if (f?.type === 'table' && f.fields && Array.isArray(v)) {
        const fields = f.fields;
        return [
          name,
          v.map((r: unknown, i) =>
            typeof r === 'object' && r !== null
              ? asMeant(
                  { fields, name: `${def.name}.${name}[${i}]` },
                  r as Record<string, unknown>,
                  zone,
                  currency,
                )
              : r,
          ),
        ];
      }
      if (f?.type === 'datetime') return [name, momentOf(v, zone)];
      // 05.01.2027, as an import reads it.
      if (f?.type === 'date' && typeof v === 'string') return [name, readDay(v) ?? v];
      if (f?.type === 'decimal' || f?.type === 'money')
        return [name, numberOf(f, v, `${def.name}.${name}`, currency)];
      if (!f?.options) return [name, v];
      return [name, Array.isArray(v) ? v.map((x) => optionOf(f, x)) : optionOf(f, v)];
    }),
  );
}
