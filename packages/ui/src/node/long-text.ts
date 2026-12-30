// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Texts of any length on paper. pdfkit sets a word without a space letter by letter, with work
 * and memory that grow by the square of its length: a title of 40,000 letters took a server down.
 */

/** Letters of a name in a report; a table is no place to read more. */
const CUT = 300;
/** A longer word may be broken here, by a sign without width. */
const WORD = /\S{60}(?=\S)/gu;

export const breakable = (text: string): string =>
  text.length > 60 ? text.replace(WORD, '$&\u200b') : text;

export function cutText(text: string): string {
  if (text.length <= CUT) return breakable(text);
  return `${breakable([...text.slice(0, 2 * CUT)].slice(0, CUT).join(''))}…`;
}

/** The same model with each text of it changed; keys, codes and what is no text stay. */
export function withTexts<T>(x: T, change: (text: string) => string): T {
  if (typeof x === 'string') return change(x) as T;
  if (Array.isArray(x)) return x.map((y: unknown) => withTexts(y, change)) as T;
  if (x === null || typeof x !== 'object' || Object.getPrototypeOf(x) !== Object.prototype)
    return x;
  return Object.fromEntries(
    Object.entries(x).map(([k, v]) => [
      k,
      ['key', 'drawn', 'logo', 'ownLogo', 'href'].includes(k)
        ? (v as unknown)
        : withTexts(v, change),
    ]),
  ) as T;
}
