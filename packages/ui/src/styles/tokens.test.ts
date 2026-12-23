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
  }
});
