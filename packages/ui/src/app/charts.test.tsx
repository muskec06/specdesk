// SPDX-License-Identifier: AGPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ChartModel } from '../model/dashboard.js';
import { Chart } from './charts.js';

const model = (chart: ChartModel['chart']): ChartModel => ({
  kind: 'chart',
  span: 1,
  spanMd: 1,
  label: 'Orders',
  chart,
  groupLabel: 'Supplier',
  measureLabel: 'Count',
  points: [
    { key: 'a', label: 'Acme Tools', value: 3, text: '3' },
    { key: 'b', label: 'Bolt & Co', value: 1, text: '1' },
  ],
});

describe('charts (faz-12/05c)', () => {
  it('draws at pixel size and shows a tooltip on hover for every chart type', () => {
    for (const kind of ['bar', 'line', 'donut'] as const) {
      const { container, unmount } = render(<Chart c={model(kind)} lang="en" />);
      const svg = screen.getByRole('img', { name: 'Orders: Acme Tools 3, Bolt & Co 1' });
      // Text keeps its size: the drawing is as wide as the box, not scaled from 320.
      expect(svg.getAttribute('viewBox')).toBe(`0 0 ${svg.getAttribute('width')} 180`);
      const target = container.querySelector(kind === 'donut' ? 'circle' : 'rect')!;
      fireEvent.pointerEnter(target);
      expect(container.textContent).toContain('Acme Tools: 3');
      fireEvent.pointerLeave(svg.parentElement!);
      expect(container.textContent).not.toContain('Acme Tools: 3');
      // The numbers stay in a table for keyboard and screen-reader users.
      expect(screen.getByRole('cell', { name: 'Bolt & Co' })).toBeTruthy();
      unmount();
    }
  });

  it('cuts long labels to the room they have', () => {
    const c = model('bar');
    c.points = Array.from({ length: 30 }, (_, i) => ({
      key: `${i}`,
      label: `A very long supplier name ${i}`,
      value: i,
      text: `${i}`,
    }));
    const { container } = render(<Chart c={c} lang="en" />);
    const labels = [...container.querySelectorAll('text.fill-muted')].map((t) => t.textContent!);
    expect(labels.length).toBeLessThan(30);
    for (const l of labels) expect(l.length).toBeLessThanOrEqual(10);
  });
});
