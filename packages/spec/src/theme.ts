// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * App theme (faz-12/01): app.yaml `theme:` → the UI's `--sd-*` tokens for light and dark mode.
 * Pure color math (sRGB, OKLCH, WCAG contrast), safe for the browser and the loader alike.
 */

export const THEME_NEUTRALS = ['gray', 'slate', 'stone', 'zinc'] as const;
export const THEME_RADII = ['none', 'small', 'medium', 'large'] as const;
export const THEME_DENSITIES = ['comfortable', 'compact'] as const;
export const THEME_SIDEBARS = ['dark', 'light'] as const;
export const THEME_FONTS = ['system', 'inter', 'serif', 'mono'] as const;

/** Named accents; each passes AA as text on white, under white text and on its soft tint. */
export const THEME_ACCENTS: Record<string, string> = {
  blue: '#3b5bdb',
  indigo: '#4c4fd6',
  violet: '#7048e8',
  teal: '#007685',
  green: '#167b2f',
  orange: '#bf3e05',
  red: '#c92a2a',
  pink: '#c2255c',
};

export type ThemeNeutral = (typeof THEME_NEUTRALS)[number];
export type ThemeRadius = (typeof THEME_RADII)[number];
export type ThemeDensity = (typeof THEME_DENSITIES)[number];
export type ThemeSidebar = (typeof THEME_SIDEBARS)[number];
export type ThemeFont = (typeof THEME_FONTS)[number];

/** The theme as written in app.yaml (accent: a preset name or #rrggbb). */
export interface ThemeDef {
  accent?: string;
  neutral?: ThemeNeutral;
  radius?: ThemeRadius;
  density?: ThemeDensity;
  font?: ThemeFont;
  /** `dark` (default): a deep shade of the accent in both modes; `light`: like the cards. */
  sidebar?: ThemeSidebar;
  /** Image under the app's assets/, shown in the sidebar and on the login page. */
  logo?: string;
  /** Icon of the installed app and the browser tab (square PNG or SVG). */
  icon?: string;
  /** Logo for dark mode; without it the logo stands on a light plate there. */
  logo_dark?: string;
}

interface NeutralSteps {
  bg: string;
  surface: string;
  surface2: string;
  text: string;
  muted: string;
  border: string;
}

/** Surfaces and inks per neutral; `gray` equals the built-in tokens.css values. */
export const NEUTRAL_STEPS: Record<ThemeNeutral, { light: NeutralSteps; dark: NeutralSteps }> = {
  gray: {
    light: {
      bg: '#f7f7f8',
      surface: '#ffffff',
      surface2: '#f0f1f3',
      text: '#17181c',
      muted: '#5f6370',
      border: '#dfe1e6',
    },
    dark: {
      bg: '#111215',
      surface: '#1a1b20',
      surface2: '#23252b',
      text: '#ececf1',
      muted: '#a0a3ad',
      border: '#30333b',
    },
  },
  slate: {
    light: {
      bg: '#f6f7f9',
      surface: '#ffffff',
      surface2: '#eef1f5',
      text: '#0f172a',
      muted: '#526077',
      border: '#dbe1ea',
    },
    dark: {
      bg: '#0d1117',
      surface: '#151b24',
      surface2: '#1e2632',
      text: '#e8edf4',
      muted: '#9aa6b8',
      border: '#2c3644',
    },
  },
  stone: {
    light: {
      bg: '#f8f7f5',
      surface: '#ffffff',
      surface2: '#f1efec',
      text: '#1c1917',
      muted: '#625b55',
      border: '#e2deda',
    },
    dark: {
      bg: '#141210',
      surface: '#1d1a18',
      surface2: '#282421',
      text: '#efece9',
      muted: '#aaa29b',
      border: '#36312d',
    },
  },
  zinc: {
    light: {
      bg: '#f7f7f7',
      surface: '#ffffff',
      surface2: '#efeff0',
      text: '#18181b',
      muted: '#5d5d66',
      border: '#dedee2',
    },
    dark: {
      bg: '#111113',
      surface: '#1b1b1e',
      surface2: '#252529',
      text: '#ededef',
      muted: '#a1a1aa',
      border: '#323238',
    },
  },
};

const RADII: Record<ThemeRadius, [string, string]> = {
  none: ['0px', '0px'],
  small: ['4px', '3px'],
  medium: ['8px', '6px'],
  large: ['12px', '8px'],
};

const SANS = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
/** System fonts only: no font files are bundled (Inter is used when installed). */
const FONTS: Record<ThemeFont, string> = {
  system: SANS,
  inter: `Inter, 'Inter Variable', ${SANS}`,
  serif: "ui-serif, 'Iowan Old Style', Georgia, Cambria, 'Times New Roman', serif",
  mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
};

/** WCAG AA for normal text. */
export const MIN_CONTRAST = 4.5;

// ---- color math ----

type Rgb = [number, number, number];

/** #rrggbb or #rgb → [r,g,b] in 0..1; undefined when not a hex color. */
export function parseHex(hex: string): Rgb | undefined {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return undefined;
  const h =
    m[1]!.length === 3
      ? m[1]!
          .split('')
          .map((c) => c + c)
          .join('')
      : m[1]!;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
}

export function toHex(rgb: Rgb): string {
  return (
    '#' +
    rgb
      .map((c) =>
        Math.round(Math.min(1, Math.max(0, c)) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map(lin) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two hex colors (1..21). */
export function contrast(a: string, b: string): number {
  const la = luminance(parseHex(a)!);
  const lb = luminance(parseHex(b)!);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

type Lch = [number, number, number];

function toOklch(rgb: Rgb): Lch {
  const [r, g, b] = rgb.map(lin) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}

/** OKLCH → sRGB, unclamped (a channel outside 0..1 means out of gamut). */
function fromOklch([L, C, h]: Lch): Rgb {
  const A = C * Math.cos(h);
  const B = C * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => gam(Math.max(0, c))) as Rgb;
}

/** The color at OKLCH lightness L, chroma reduced until it fits sRGB. */
function atLightness(lch: Lch, L: number): string {
  let C = lch[1];
  for (;;) {
    const rgb = fromOklch([L, C, lch[2]]);
    if (rgb.every((c) => c <= 1.0005) || C < 0.002) return toHex(rgb);
    C *= 0.92;
  }
}

/** Mix `a` into `b` by `t` (0..1) in sRGB. */
function mix(a: string, b: string, t: number): string {
  const x = parseHex(a)!;
  const y = parseHex(b)!;
  return toHex(x.map((c, i) => c * t + y[i]! * (1 - t)) as Rgb);
}

/**
 * Walks OKLCH lightness from `hex` (darker when `dir` is -1) until the contrast against `bg`
 * reaches `min`; the hue is kept. Returns `hex` itself when it already passes.
 */
export function passingStep(hex: string, bg: string, min = MIN_CONTRAST, dir: 1 | -1 = -1) {
  if (contrast(hex, bg) >= min) return hex;
  const lch = toOklch(parseHex(hex)!);
  for (let L = lch[0]; L >= 0 && L <= 1; L += dir * 0.005) {
    const c = atLightness(lch, L);
    if (contrast(c, bg) >= min) return c;
  }
  return dir === -1 ? '#000000' : '#ffffff';
}

// ---- tokens ----

/** Accent as a hex color: a preset name or #rrggbb; undefined when neither. */
export function accentHex(accent: string | undefined): string | undefined {
  if (accent === undefined) return THEME_ACCENTS.blue;
  if (THEME_ACCENTS[accent]) return THEME_ACCENTS[accent];
  const rgb = parseHex(accent);
  return rgb ? toHex(rgb) : undefined;
}

/** Contrast problem of an accent in light mode, with a passing darker step; null when fine. */
export function accentProblem(
  accent: string,
  neutral: ThemeNeutral = 'gray',
): { ratio: number; against: string; step: string } | null {
  const hex = accentHex(accent);
  if (!hex) return null;
  const { surface, bg } = NEUTRAL_STEPS[neutral].light;
  // The accent is link text on surfaces and the fill under white button text.
  const worst = [surface, bg, '#ffffff'].reduce((w, c) =>
    contrast(hex, c) < contrast(hex, w) ? c : w,
  );
  const ratio = contrast(hex, worst);
  if (ratio >= MIN_CONTRAST) return null;
  return { ratio, against: worst, step: passingStep(hex, worst) };
}

/**
 * Steps the accent (darker when `dir` is -1) until it also reads as text on its own soft
 * tint (`mix(accent, surface, t)`): the current nav item and notices use that pair (faz-12/05a).
 */
function onSoft(hex: string, surface: string, t: number, dir: 1 | -1): string {
  if (contrast(hex, mix(hex, surface, t)) >= MIN_CONTRAST) return hex;
  let a = hex;
  const lch = toOklch(parseHex(hex)!);
  for (let L = lch[0]; L >= 0 && L <= 1; L += dir * 0.005) {
    a = atLightness(lch, L);
    if (contrast(a, mix(a, surface, t)) >= MIN_CONTRAST) return a;
  }
  return a;
}

export type ThemeTokens = Record<string, string>;

/** Share of the accent in its soft tint (current nav item, notices). */
const SOFT = { light: 0.12, dark: 0.22 };

/**
 * The sidebar (faz-21/01b): a deep shade of the accent's hue with light ink, the same idea in both
 * modes, or the surface colors of the mode.
 */
function navTokens(theme: ThemeDef, t: ThemeTokens, dark: boolean): ThemeTokens {
  if (theme.sidebar === 'light')
    return {
      '--sd-nav': t['--sd-surface']!,
      '--sd-nav-text': t['--sd-text']!,
      '--sd-nav-muted': t['--sd-muted']!,
      '--sd-nav-active': t['--sd-accent-soft']!,
      '--sd-nav-on': t['--sd-accent']!,
      '--sd-nav-mark': t['--sd-accent']!,
    };
  const [, C, h] = toOklch(parseHex(t['--sd-accent']!)!);
  const lch: Lch = [0, Math.min(C * 0.5, 0.065), h];
  const nav = atLightness(lch, dark ? 0.2 : 0.27);
  const active = atLightness(lch, dark ? 0.3 : 0.38);
  return {
    '--sd-nav': nav,
    '--sd-nav-text': mix('#ffffff', nav, 0.86),
    '--sd-nav-muted': mix('#ffffff', nav, 0.62),
    '--sd-nav-active': active,
    '--sd-nav-on': '#ffffff',
    '--sd-nav-mark': passingStep(atLightness([0, Math.min(C, 0.13), h], 0.8), active, 4.5, 1),
  };
}

/** `--sd-*` values for light and dark mode (only the ones the theme changes). */
export function themeTokens(theme: ThemeDef): { light: ThemeTokens; dark: ThemeTokens } {
  const n = NEUTRAL_STEPS[theme.neutral ?? 'gray'];
  const accent = accentHex(theme.accent) ?? THEME_ACCENTS.blue!;
  const lightAccent = onSoft(
    passingStep(passingStep(accent, n.light.bg), '#ffffff'),
    n.light.surface,
    SOFT.light,
    -1,
  );
  // Dark mode: the same hue, lightened until it reads on the dark surfaces (not an inversion).
  const darkAccent = onSoft(
    passingStep(lightAccent, n.dark.surface2, 5, 1),
    n.dark.surface,
    SOFT.dark,
    1,
  );
  const darkInk =
    contrast(darkAccent, n.dark.bg) >= contrast(darkAccent, '#ffffff') ? n.dark.bg : '#ffffff';
  const mode = (s: NeutralSteps, a: string, ink: string, soft: number): ThemeTokens => ({
    '--sd-bg': s.bg,
    '--sd-surface': s.surface,
    '--sd-surface-2': s.surface2,
    '--sd-text': s.text,
    '--sd-muted': s.muted,
    '--sd-border': s.border,
    '--sd-accent': a,
    '--sd-accent-text': ink,
    '--sd-accent-soft': mix(a, s.surface, soft),
    '--sd-focus': a,
  });
  const light = mode(n.light, lightAccent, '#ffffff', SOFT.light);
  const dark = mode(n.dark, darkAccent, darkInk, SOFT.dark);
  Object.assign(light, navTokens(theme, light, false));
  Object.assign(dark, navTokens(theme, dark, true));
  const [r, rs] = RADII[theme.radius ?? 'medium'];
  light['--sd-radius'] = r;
  light['--sd-radius-sm'] = rs;
  light['--sd-font'] = FONTS[theme.font ?? 'system'];
  if (theme.density === 'compact') {
    light['--sd-row'] = '32px';
    light['--sd-pad'] = '8px';
  }
  return { light, dark };
}

/** CSS text that overrides tokens.css with the theme (inserted after it). */
export function themeCss(theme: ThemeDef): string {
  const { light, dark } = themeTokens(theme);
  const block = (sel: string, t: ThemeTokens) =>
    `${sel} {\n${Object.entries(t)
      .map(([k, v]) => `  ${k}: ${v};`)
      .join('\n')}\n}`;
  // Paper is white: a dark screen prints light.
  return `${block(':root', light)}\n@media screen {\n${block("[data-theme='dark']", dark)}\n}\n`;
}

/** One-line summary, e.g. `theme: accent teal #007685, neutral slate, radius large`. */
export function themeSummary(theme: ThemeDef): string {
  const parts = [
    `accent ${theme.accent ?? 'blue'}${theme.accent && THEME_ACCENTS[theme.accent] ? ` ${THEME_ACCENTS[theme.accent]}` : ''}`,
    `neutral ${theme.neutral ?? 'gray'}`,
    `radius ${theme.radius ?? 'medium'}`,
    `density ${theme.density ?? 'comfortable'}`,
    `font ${theme.font ?? 'system'}`,
  ];
  if (theme.sidebar) parts.push(`sidebar ${theme.sidebar}`);
  if (theme.logo) parts.push(`logo ${theme.logo}`);
  return `theme: ${parts.join(', ')}`;
}
