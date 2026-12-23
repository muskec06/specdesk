// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  accentProblem,
  contrast,
  NEUTRAL_STEPS,
  THEME_ACCENTS,
  themeCss,
  themeSummary,
  themeTokens,
  type ThemeNeutral,
} from './theme.js';

describe('theme', () => {
  it('presets and neutrals pass AA in both modes', () => {
    for (const neutral of Object.keys(NEUTRAL_STEPS) as ThemeNeutral[]) {
      for (const mode of ['light', 'dark'] as const) {
        const s = NEUTRAL_STEPS[neutral][mode];
        for (const bg of [s.bg, s.surface, s.surface2]) {
          expect(contrast(s.text, bg)).toBeGreaterThanOrEqual(7);
          expect(contrast(s.muted, bg)).toBeGreaterThanOrEqual(4.5);
        }
      }
      for (const accent of Object.keys(THEME_ACCENTS)) {
        expect(accentProblem(accent, neutral)).toBeNull();
        const { light, dark } = themeTokens({ accent, neutral });
        for (const t of [light, dark]) {
          expect(contrast(t['--sd-accent']!, t['--sd-surface']!)).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t['--sd-accent']!, t['--sd-accent-text']!)).toBeGreaterThanOrEqual(4.5);
          // The current nav item and notices: accent text on its soft tint (faz-12/05a).
          expect(contrast(t['--sd-accent']!, t['--sd-accent-soft']!)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    // A custom accent too, and the defaults of tokens.css.
    for (const t of Object.values(themeTokens({ accent: '#43a0b1' })))
      expect(contrast(t['--sd-accent']!, t['--sd-accent-soft']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#3b5bdb', '#e7ecfd')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#6d8bff', '#232b45')).toBeGreaterThanOrEqual(4.5);
  });

  it('gives the sidebar a readable deep shade of every accent, or the card colors', () => {
    for (const accent of [...Object.keys(THEME_ACCENTS), '#000000', '#6b6b00', '#ff00ff'])
      for (const t of Object.values(themeTokens({ accent }))) {
        const of = (k: string) => t[`--sd-${k}`]!;
        for (const [fg, bg] of [
          ['nav-text', 'nav'],
          ['nav-muted', 'nav'],
          ['nav-on', 'nav-active'],
          ['nav-mark', 'nav-active'],
        ])
          expect(contrast(of(fg!), of(bg!)), `${accent} ${fg}`).toBeGreaterThanOrEqual(4.5);
      }
    const { light, dark } = themeTokens({ sidebar: 'light' });
    expect([light['--sd-nav'], dark['--sd-nav']]).toEqual([
      light['--sd-surface'],
      dark['--sd-surface'],
    ]);
  });

  it('derives dark mode from the hue instead of inverting', () => {
    const { light, dark } = themeTokens({ accent: '#007685', neutral: 'slate' });
    expect(light['--sd-accent']).toBe('#007685');
    expect(dark['--sd-accent']).not.toBe('#007685');
    expect(contrast(dark['--sd-accent']!, dark['--sd-surface-2']!)).toBeGreaterThanOrEqual(5);
    expect(dark['--sd-bg']).toBe(NEUTRAL_STEPS.slate.dark.bg);
  });

  it('names a passing darker step for a low-contrast accent', () => {
    const p = accentProblem('#f2c94c')!;
    expect(p.ratio).toBeLessThan(4.5);
    expect(contrast(p.step, p.against)).toBeGreaterThanOrEqual(4.5);
    expect(accentProblem('#3b5bdb')).toBeNull();
  });

  it('writes radius, font and density only into :root', () => {
    const css = themeCss({ radius: 'large', density: 'compact', font: 'serif' });
    expect(css).toContain('--sd-radius: 12px;');
    expect(css).toContain('--sd-row: 32px;');
    expect(css.split("[data-theme='dark']")[1]).not.toContain('--sd-radius');
    expect(themeSummary({ accent: 'teal', neutral: 'slate' })).toBe(
      'theme: accent teal #007685, neutral slate, radius medium, density comfortable, font system',
    );
  });
});
