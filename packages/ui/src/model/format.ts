// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  currencyOf,
  formatSize,
  inAppCurrency,
  isFileRef,
  type DateUnit,
  type Field,
  type ObjectDef,
} from '@specdesk/spec/browser';
import { LOCALES, label, t, type Lang } from '../i18n.js';
import type { DocLike } from './source.js';

export interface FormatOptions {
  lang: Lang;
  /** App currency for money fields (ISO 4217). */
  currency?: string;
  /** Time zone for datetimes; default UTC (deterministic text output). */
  timeZone?: string;
  /** Titles of linked records: `object:id` → title. */
  titles?: Map<string, string>;
  /** The address of a screen this reader may open (`hrefFor`); for the components of an app. */
  href?: (to: string, id?: string) => string | undefined;
}

const nf = (lang: Lang, o: Intl.NumberFormatOptions) => new Intl.NumberFormat(LOCALES[lang], o);

/** Exact decimals arrive as strings; Intl formats numeric strings without rounding through float. */
function number(value: unknown, lang: Lang, o: Intl.NumberFormatOptions): string {
  const v = typeof value === 'number' ? value : String(value);
  return nf(lang, o).format(v as unknown as number);
}

/** A number with always as many places. */
export const fixedPlaces = (value: number, places: number, lang: Lang): string =>
  number(value, lang, { minimumFractionDigits: places, maximumFractionDigits: places });

const amount = (value: unknown, lang: Lang, currency: string | undefined): string =>
  currency
    ? number(value, lang, { style: 'currency', currency })
    : number(value, lang, { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/**
 * A measured field: sums over records in several currencies come in the app's (D-248), and
 * `note` says so.
 */
export function measured(field: Field, o: FormatOptions): { field: Field; note?: string } {
  return field.currency_field && o.currency
    ? { field: inAppCurrency(field), note: t('money.converted', o.lang, { currency: o.currency }) }
    : { field };
}

/** `66.7` → `66.7%`, in Turkish `%66,7`. */
export const percentText = (value: number | string, lang: Lang): string =>
  nf(lang, { style: 'percent', maximumFractionDigits: 1 })
    .format(Number(value) / 100)
    .replace(/[\u00a0\u202f]/g, ' ');

/** The title shown for a record: its title field, else record_name (D-027). */
export function recordTitle(def: ObjectDef | undefined, doc: DocLike): string {
  const tf = def?.title_field;
  const v = tf ? doc[tf] : undefined;
  return v === undefined || v === null || v === '' ? doc.record_name : String(v);
}

/**
 * Display text of a field value; empty string for no value. `record` is the record of the value
 * (for a child row its parent): an amount in the record's currency has no sign without it.
 */
export function formatValue(
  field: Field,
  value: unknown,
  o: FormatOptions,
  record?: object,
): string {
  if (value === null || value === undefined || value === '') return '';
  // ICU uses no-break spaces that differ between versions; plain spaces keep output stable.
  return formatRaw(field, value, o, record).replace(/[\u00a0\u202f]/g, ' ');
}

/** The labels of a multiselect's values. */
export const optionLabels = (field: Field, value: unknown, lang: Lang): string[] =>
  (Array.isArray(value) ? value : [value]).map((v) => {
    const opt = field.options?.find((x) => x.value === v);
    return opt ? label(opt.label, lang) : String(v);
  });

function formatRaw(field: Field, value: unknown, o: FormatOptions, record?: object): string {
  const { lang } = o;
  switch (field.type) {
    case 'text':
    case 'longtext':
      return String(value);
    case 'int':
      return number(value, lang, { maximumFractionDigits: 0 });
    case 'decimal':
      return number(value, lang, { maximumFractionDigits: field.scale ?? 6 });
    case 'money':
      return amount(value, lang, currencyOf(field, record, o.currency));
    case 'bool':
      return t(value ? 'value.yes' : 'value.no', lang);
    case 'date':
      return new Intl.DateTimeFormat(LOCALES[lang], {
        dateStyle: 'medium',
        timeZone: 'UTC',
      }).format(new Date(`${String(value)}T00:00:00Z`));
    case 'datetime':
      return new Intl.DateTimeFormat(LOCALES[lang], {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: o.timeZone ?? 'UTC',
      }).format(new Date(String(value)));
    case 'select':
    case 'multiselect':
      return optionLabels(field, value, lang).join(', ');
    case 'link': {
      const id = String(value);
      return o.titles?.get(`${field.to}:${id}`) ?? id.slice(0, 8);
    }
    case 'attachment': {
      // Stored files read `name (size)`; anything else only counts.
      const list = Array.isArray(value) ? value : [value];
      if (list.length && list.every(isFileRef))
        return list.map((r) => `${r.name} (${formatSize(r.size)})`).join(', ');
      return t('value.files', lang, { n: list.length });
    }
    case 'table':
      return t('value.rows', lang, { n: Array.isArray(value) ? value.length : 0 });
  }
}

/** Numbers and money align right in tables. */
export function alignOf(field: Field): 'left' | 'right' {
  return field.type === 'int' || field.type === 'decimal' || field.type === 'money'
    ? 'right'
    : 'left';
}

/** The period that begins on the day `key`, as `Feb 2027`. */
export function periodLabel(key: string, unit: DateUnit, lang: Lang): string {
  const d = new Date(`${key}T00:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(LOCALES[lang], { timeZone: 'UTC', ...o }).format(d);
  switch (unit) {
    case 'year':
      return String(d.getUTCFullYear());
    case 'quarter':
      return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
    case 'month':
      return f({ month: 'short', year: 'numeric' });
    case 'week':
      return t('dash.week', lang, { day: f({ month: 'short', day: 'numeric', year: 'numeric' }) });
    default:
      return f({ month: 'short', day: 'numeric', year: 'numeric' });
  }
}
