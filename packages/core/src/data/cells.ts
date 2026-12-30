// SPDX-License-Identifier: AGPL-3.0-or-later
/** How people write numbers and days in a sheet: read by the import and by the proposal of an object. */

const COMMA_NUMBER = /^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/;
/**
 * Whether a column writes numbers as 1.234,56. Only when a cell leaves no doubt: `1,234` alone may
 * be either, and stays a problem of its line.
 */
export function commaNumbers(cells: readonly string[]): boolean {
  const all = cells.map((c) => c.replace(/\s/g, '')).filter(Boolean);
  return (
    all.every((c) => COMMA_NUMBER.test(c)) &&
    all.some((c) => /,(\d{1,2}|\d{4,})$/.test(c) || /\..*,/.test(c) || /\..*\./.test(c))
  );
}

/** Which part of 04/12/2026 is the day. */
export type SlashOrder = 'day' | 'month';

const SLASH = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?=$|[ T])/;
/**
 * What the days of a column with slashes begin with, when a cell leaves no doubt (`24/12/2026`) and
 * none says the other thing.
 */
export function slashOrder(cells: readonly string[]): SlashOrder | undefined {
  let day = false;
  let month = false;
  for (const c of cells) {
    const m = SLASH.exec(c.trim());
    if (!m) continue;
    day ||= Number(m[1]) > 12;
    month ||= Number(m[2]) > 12;
  }
  return day === month ? undefined : day ? 'day' : 'month';
}

/** Months by the first letters of their names in English and Turkish. */
const MONTHS: [RegExp, number][] = (
  [
    ['jan(uary)?|oca(k)?', 1],
    ['feb(ruary)?|şub(at)?|sub(at)?', 2],
    ['mar(ch|t)?', 3],
    ['apr(il)?|nis(an)?', 4],
    ['may(ıs|is)?', 5],
    ['june?|haz(iran)?', 6],
    ['july?|tem(muz)?', 7],
    ['aug(ust)?|ağu(stos)?|agu(stos)?', 8],
    ['sept?(ember)?|eyl(ül|ul)?', 9],
    ['oct(ober)?|eki(m)?', 10],
    ['nov(ember)?|kas(ım|im)?', 11],
    ['dec(ember)?|ara(lık|lik)?', 12],
  ] as [string, number][]
).map(([re, n]) => [new RegExp(`^(?:${re})\\.?$`, 'u'), n]);

const monthOf = (word: string): number | undefined => {
  // İ and I both, without a mark over the i.
  const w = word.toLowerCase().replace(/i\u0307/g, 'i');
  return MONTHS.find(([re]) => re.test(w))?.[1];
};

/**
 * A day as YYYY-MM-DD, keeping a time after it: 24.12.2026 (with dots the day comes first
 * everywhere), 24 December 2026, 24 Ara 2026, and 24/12/2026 when `order` says how to read it.
 * Undefined for anything else.
 */
export function readDay(text: string, order?: SlashOrder): string | undefined {
  const v = text.trim();
  const put = (y: string, m: string | number, d: string, rest = '') =>
    `${y}-${String(m).padStart(2, '0')}-${d.padStart(2, '0')}${rest}`;
  if (/^\d{4}-\d\d-\d\d(?=$|[ T])/.test(v)) return v;
  const time = /[ T]+(\d{1,2}):(\d\d)(:\d\d)?$/.exec(v);
  const rest = time ? `T${time[1]!.padStart(2, '0')}:${time[2]!}${time[3] ?? ''}` : '';
  const day = time ? v.slice(0, time.index).trim() : v;
  const dots = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(day);
  if (dots) return put(dots[3]!, dots[2]!, dots[1]!, rest);
  const slash = SLASH.exec(day);
  if (slash && order)
    return order === 'day'
      ? put(slash[3]!, slash[2]!, slash[1]!, rest)
      : put(slash[3]!, slash[1]!, slash[2]!, rest);
  const words =
    /^(\d{1,2})[ -](\p{L}+\.?)[ -](\d{4})$/u.exec(day) ??
    /^(\p{L}+\.?) (\d{1,2}),? (\d{4})$/u.exec(day);
  if (!words) return undefined;
  const [, a, b, y] = words as unknown as [string, string, string, string];
  const first = /^\d/.test(a);
  const month = monthOf(first ? b : a);
  return month === undefined ? undefined : put(y, month, first ? a : b, rest);
}

/** Whether a text of `readDay` names a day that exists. */
export function realDay(v: string): boolean {
  const d = new Date(`${v.slice(0, 10)}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v.slice(0, 10);
}

export const TRUE = new Set(['true', 'yes', 'y', '1', 'evet', 'e', 'x']);
export const FALSE = new Set(['false', 'no', 'n', '0', 'hayır', 'hayir', 'h']);

/** Letters and digits only, without accents: `Müşteri No.` → `musterino`. */
export const plain = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/ı/g, 'i')
    .replace(/[^\p{L}\p{N}]/gu, '');

const placesOf = new Map<string, number>();
/** Decimals of an amount in this currency: 2 of euro, none of yen, 3 of dinar. */
export function placesOfCurrency(currency: string): number {
  let n = placesOf.get(currency);
  if (n === undefined) {
    try {
      n =
        new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
          .maximumFractionDigits ?? 2;
    } catch {
      n = 2;
    }
    placesOf.set(currency, n);
  }
  return n;
}
