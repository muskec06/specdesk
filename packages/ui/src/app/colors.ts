// SPDX-License-Identifier: AGPL-3.0-or-later
/** Colors of series, options and parts; charts, boards, calendars and lists take them from here. */
import type { StateTone } from '../model/workflow.js';

/** Categorical series colors in fixed order (tokens.css `--sd-chart-N`); never cycled. */
export const SERIES = 8;
/** Chart color of option or series `i`; boards and calendars mark records with it too. */
export const seriesColor = (i: number) => `var(--sd-chart-${(i % SERIES) + 1})`;

/** Color of a record's mark: what the value means, else its place among the options (D-203). */
export const markColor = (m: { tone?: StateTone; color?: number }): string | undefined =>
  m.tone
    ? `var(--sd-${m.tone === 'neutral' ? 'muted' : m.tone})`
    : m.color === undefined
      ? undefined
      : seriesColor(m.color);
/**
 * Colors of a donut's parts: what the values mean when all have a tone (the second value of the
 * same tone is lighter), else the categorical order.
 */
export function partColors(points: { tone?: StateTone; nth?: number }[]): string[] {
  if (!points.every((p) => p.tone)) return points.map((_, i) => seriesColor(i));
  const seen = new Map<StateTone, number>();
  return points.map((p) => {
    const n = p.nth ?? seen.get(p.tone!) ?? 0;
    seen.set(p.tone!, n + 1);
    const base = markColor(p)!;
    return n
      ? `color-mix(in oklab, ${base} ${Math.max(20, 80 - n * 30)}%, var(--sd-surface))`
      : base;
  });
}
