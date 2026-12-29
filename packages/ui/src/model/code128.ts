// SPDX-License-Identifier: AGPL-3.0-or-later
/** A Code 128 barcode (ISO/IEC 15417) of a short text in plain ASCII: sets B and C. */

/** Widths of bar, gap, bar, gap, bar, gap for each value; the last is the end with its last bar. */
const WIDTHS =
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(
    ' ',
  );
const [TO_C, TO_B, START_B, START_C, STOP] = [99, 100, 104, 105, 106];
/** What changes the set in a list of values, for who writes them in another language. */
export const CODE128_SETS = { toC: TO_C, toB: TO_B, startC: START_C };
/** Longer ones are too wide for paper: about 17 cm. */
export const CODE128_MAX = 44;

/** Values with start, check and stop; undefined: it cannot be drawn. */
export function code128Values(text: string): number[] | undefined {
  if (!text || text.length > CODE128_MAX || /[^ -~]/.test(text)) return undefined;
  const digits = (i: number) => /^\d*/.exec(text.slice(i))![0].length;
  // Two digits in one value, where that saves the change of the set.
  let inC = digits(0) >= 4 || (digits(0) === text.length && text.length === 2);
  const out = [inC ? START_C : START_B];
  for (let i = 0; i < text.length;) {
    if (inC && digits(i) >= 2) {
      out.push(Number(text.slice(i, i + 2)));
      i += 2;
      continue;
    }
    if (inC) {
      out.push(TO_B);
      inC = false;
    } else if (digits(i) >= (i + digits(i) === text.length ? 4 : 6) && digits(i) % 2 === 0) {
      out.push(TO_C);
      inC = true;
      continue;
    }
    out.push(text.charCodeAt(i) - 32);
    i++;
  }
  const check = out.reduce((n, v, i) => n + v * Math.max(1, i), 0) % 103;
  return [...out, check, STOP];
}

/** Rows of ten modules of quiet on both sides. */
const QUIET = 10;
const HEIGHT = 36;

/** The bars as one SVG path, in modules, with the quiet zone. */
export function code128Path(
  text: string,
): { width: number; height: number; path: string } | undefined {
  const values = code128Values(text);
  if (!values) return undefined;
  let x = QUIET;
  let path = '';
  for (const v of values)
    [...WIDTHS[v]!].forEach((w, i) => {
      if (i % 2 === 0) path += `M${x} 0h${w}v${HEIGHT}h-${w}z`;
      x += Number(w);
    });
  return { width: x + QUIET, height: HEIGHT, path };
}
