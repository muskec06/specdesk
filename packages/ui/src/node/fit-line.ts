// SPDX-License-Identifier: AGPL-3.0-or-later
/** Cuts a line of a label where it no longer fits; the PDF and the ZPL cut the same. */

/** More letters than a line of the widest label has room for; nothing longer is measured. */
const LINE_MAX = 400;

export function fitLine(text: string, width: number, widthOf: (text: string) => number): string {
  const letters = [...text.slice(0, 2 * LINE_MAX)].slice(0, LINE_MAX);
  const whole = letters.join('');
  if (whole === text && widthOf(text) <= width) return text;
  // The most letters that fit, by halves.
  let [fits, not] = [0, letters.length + 1];
  while (not - fits > 1) {
    const n = (fits + not) >> 1;
    if (widthOf(`${letters.slice(0, n).join('')}…`) <= width) fits = n;
    else not = n;
  }
  return `${letters.slice(0, fits).join('').trimEnd()}…`;
}
