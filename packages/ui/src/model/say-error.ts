// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the server says about a value, in the words of the person at the form (faz-27/05). View
 * models and text output keep `CODE message` for tests and agents; screens say it with these.
 */
import type { Field, ObjectDef } from '@specdesk/spec';
import { label, t, type Lang } from '../i18n.js';

/** `DV004 'qty' is 0, min 1` → `At least 1.`; a hook's own message stays, without its code. */
export function sayError(error: string, lang: Lang): string {
  const m = /^([A-Z]{2}\d{3}) ([^]*)$/.exec(error);
  if (!m) return error;
  const [, code = '', message = ''] = m;
  const n = /(-?[\d.]+)$/.exec(message)?.[1];
  switch (code) {
    case 'DV001':
      return t('public.required', lang);
    case 'DV011':
      return t('error.rows', lang);
    case 'DV002':
    case 'DV007':
    case 'DV012':
      return t('public.format', lang);
    case 'DV003':
      return n ? t('public.long', lang, { n }) : message;
    case 'DV004':
    case 'DV021':
    case 'DV005':
    case 'DV022': {
      if (!n) return t('public.range', lang);
      const key = ({ DV004: 'min', DV021: 'above', DV005: 'max', DV022: 'below' } as const)[code];
      return t(`error.${key}`, lang, { n });
    }
    default:
      return message;
  }
}

/** A line of the box above a form: `order.lines[0].qty DV001 …` → `Items, row 1, Quantity: …`. */
export function sayErrorLine(line: string, def: ObjectDef | undefined, lang: Lang): string {
  const m = /^(\S+) ([A-Z]{2}\d{3} [^]*)$/.exec(line);
  // The box has words of its own for a missing exchange rate.
  if (!m || m[2]!.startsWith('DA016 ')) return line;
  const at = /^(\w+)(?:\.(\w+)(?:\[(\d+)\](?:\.(\w+))?)?)?$/.exec(m[1]!);
  const said = sayError(m[2]!, lang);
  const name = (fields: readonly Field[] | undefined, n: string | undefined) => {
    const f = fields?.find((x) => x.name === n);
    return f ? label(f.label, lang) : undefined;
  };
  const field = def?.fields.find((f) => f.name === at?.[2]);
  const where = [
    name(def?.fields, at?.[2]),
    at?.[3] === undefined ? undefined : t('error.row', lang, { n: Number(at[3]) + 1 }),
    name(field?.fields, at?.[4]),
  ].filter(Boolean);
  return where.length ? `${where.join(', ')}: ${said}` : said;
}
