// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

/** `--sd-*` colors of the first block that matches `selector`. */
function theme(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  const block = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries(
    [...block.matchAll(/--sd-([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!]),
  );
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

type Triple = [number, number, number];
const linear = (hex: string) =>
  [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Triple;
/** OKLab of a hex color, as `color-mix(in oklab, …)` works. */
function oklab(hex: string): Triple {
  const [r, g, b] = linear(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
/** How light an OKLab color is for WCAG. */
function luminanceOf([L, a, b]: Triple): number {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return (
    0.2126 * (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) +
    0.7152 * (-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) +
    0.0722 * (-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  );
}

/** Text/background pairs the components use; all need WCAG AA for small text (4.5:1). */
const PAIRS = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['muted', 'bg'],
  ['muted', 'surface-2'],
  ['accent', 'bg'],
  ['accent-text', 'accent'],
  ['accent', 'accent-soft'],
  ['danger', 'danger-soft'],
  ['danger', 'surface'],
  ['success', 'surface-2'],
  ['warning', 'surface-2'],
  ['success', 'success-soft'],
  ['warning', 'warning-soft'],
  ['nav-text', 'nav'],
  ['nav-muted', 'nav'],
  ['nav-on', 'nav-active'],
  ['nav-mark', 'nav-active'],
] as const;

describe('design tokens', () => {
  for (const [name, selector] of [
    ['light', ':root'],
    ['dark', "[data-theme='dark']"],
  ] as const) {
    it(`meet AA contrast in the ${name} theme`, () => {
      const t = theme(selector);
      const low = PAIRS.map(
        ([fg, bg]) => [`${fg}/${bg}`, contrast(t[fg]!, t[bg]!)] as const,
      ).filter(([, c]) => !(c >= 4.5));
      expect(low).toEqual([]);
    });
    it(`have shades of a heat map that can be told apart and read in the ${name} theme`, () => {
      const t = theme(selector);
      const block = css.slice(css.indexOf(selector));
      const from = Number(/--sd-heat-from: (\d+)%/.exec(block)![1]) / 100;
      const [accent, surface] = [oklab(t['accent']!), oklab(t['surface']!)];
      const shades = Array.from({ length: 5 }, (_, i) => {
        const p = from + ((1 - from) * i) / 4;
        return accent.map((v, k) => v * p + surface[k]! * (1 - p)) as Triple;
      });
      const at = shades.map(luminanceOf);
      const ratio = (x: number, y: number) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      expect(ratio(at[0]!, luminance(t['surface']!))).toBeGreaterThanOrEqual(2);
      // Even steps of lightness, each large enough to see.
      for (let i = 1; i < 5; i++)
        expect(Math.abs(shades[i]![0] - shades[i - 1]![0])).toBeGreaterThanOrEqual(0.06);
      // The number is black or white (heat-chart.tsx), whichever is further from the shade.
      for (const y of at) expect(ratio(y, y > 0.18 ? 0 : 1)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
