// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rates (D-414): `format: percent` is stored as the fraction, 0.05, and read and typed as 5%. */
import type { Diagnostic } from './diagnostics.js';
import type { ParsedObject } from './load-fields.js';
import type { Field } from './model.js';

export const isPercent = (f: Pick<Field, 'format'> | undefined): boolean => f?.format === 'percent';

/** Moves the point of a number's text; exact, and what is no number stays as it is. */
function shift(text: string, places: 2 | -2): string {
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text.trim());
  if (!m || !(m[2] || m[3])) return text;
  const [whole, part] = [m[2] ?? '', m[3] ?? ''];
  const [left, right] =
    places > 0
      ? [whole + part.padEnd(2, '0').slice(0, 2), part.slice(2)]
      : [whole.padStart(2, '0').slice(0, -2), whole.padStart(2, '0').slice(-2) + part];
  const rest = right.replace(/0+$/, '');
  const out = `${left.replace(/^0+(?=\d)/, '') || '0'}${rest ? `.${rest}` : ''}`;
  return m[1] === '-' && /[1-9]/.test(out) ? `-${out}` : out;
}

/** `0.05` → `5` */
export const toPercent = (fraction: string): string => shift(fraction, 2);
/** `5` → `0.05` */
export const fromPercent = (percent: string): string => shift(percent, -2);

/** `5%`, `% 5` and `%5` → `5`; undefined without a sign. */
export function withoutSign(text: string): string | undefined {
  const m = /^\s*(?:%\s*([^%]+)|([^%]+)%)\s*$/.exec(text);
  return m ? (m[1] ?? m[2])!.trim() : undefined;
}

/** Decimal places of the percent: two fewer than those of the fraction. */
export const percentPlaces = (f: Pick<Field, 'scale'>): number => Math.max(0, (f.scale ?? 6) - 2);

/** SD064: limits written as the percent, and a fraction too coarse for one. */
export function percentWarnings(objects: readonly ParsedObject[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const o of objects)
    for (const f of [...o.fields, ...o.fields.flatMap((x) => x.children)]) {
      const d = f.def as Record<string, unknown>;
      if (d['format'] !== 'percent') continue;
      const src = f.src ?? o.src;
      const warn = (key: string, message: string, hint: string) =>
        out.push({ file: src.path, ...src.at([...f.path, key]), code: 'SD064', message, hint });
      const scale = d['scale'];
      if (typeof scale === 'number' && scale < 2)
        warn('scale', `scale ${scale} cannot hold 5%, which is 0.05`, 'scale: 4 holds 12.55%');
      for (const key of ['min', 'max', 'gt', 'lt', 'default']) {
        const v = d[key];
        if (typeof v === 'number' && Math.abs(v) > 10)
          warn(
            key,
            `${key} ${v} is ${toPercent(String(v))}%`,
            `a fraction: ${key}: ${fromPercent(String(v))} is ${v}%`,
          );
      }
    }
  return out;
}
