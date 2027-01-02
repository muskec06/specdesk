// SPDX-License-Identifier: AGPL-3.0-or-later
/** The look of the app in values, for views that draw by themselves: a canvas, a map, 3D (D-418). */
import { useSyncExternalStore } from 'react';

const COLORS = {
  background: 'bg',
  surface: 'surface',
  surface2: 'surface-2',
  text: 'text',
  muted: 'muted',
  border: 'border',
  accent: 'accent',
  accentText: 'accent-text',
  accentSoft: 'accent-soft',
  danger: 'danger',
  dangerSoft: 'danger-soft',
  success: 'success',
  successSoft: 'success-soft',
  warning: 'warning',
  warningSoft: 'warning-soft',
} as const;

export interface Look {
  dark: boolean;
  /** The person asked their device for less motion: nothing moves by itself. */
  still: boolean;
  dense: boolean;
  font: string;
  colors: Record<keyof typeof COLORS, string>;
  /** The colors of series, in their fixed order. */
  series: string[];
}

const STILL = '(prefers-reduced-motion: reduce)';

function read(): Look {
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const of = (name: string) => css.getPropertyValue(`--sd-${name}`).trim();
  return {
    dark: root.dataset['theme'] === 'dark',
    still: globalThis.matchMedia?.(STILL).matches ?? false,
    // The rows of a phone are high for the thumb, whatever the density.
    dense: parseFloat(of('pad')) < 12,
    font: of('font'),
    colors: Object.fromEntries(
      Object.entries(COLORS).map(([k, v]) => [k, of(v)]),
    ) as Look['colors'],
    series: Array.from({ length: 8 }, (_, i) => of(`chart-${i + 1}`)),
  };
}

let now: Look | undefined;
let said = '';
/** The same object until something of it changes. */
function current(): Look {
  const next = read();
  const text = JSON.stringify(next);
  if (!now || text !== said) [now, said] = [next, text];
  return now;
}

function follow(changed: () => void): () => void {
  // The theme is an attribute of the page; the app's own colors are a style sheet in its head.
  const seen = new MutationObserver(changed);
  seen.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-density', 'style'],
  });
  seen.observe(document.head, { childList: true, subtree: true, characterData: true });
  const motion = globalThis.matchMedia?.(STILL);
  motion?.addEventListener?.('change', changed);
  return () => {
    seen.disconnect();
    motion?.removeEventListener?.('change', changed);
  };
}

/** Colors and settings of the app as they stand, and again when one of them changes. */
export const useLook = (): Look => useSyncExternalStore(follow, current);
