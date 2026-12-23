// SPDX-License-Identifier: AGPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ChartModel } from '../model/dashboard.js';
import { Chart, partColors, seriesColor } from './charts.js';
import { tidyNumber } from './widgets.js';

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

describe('part colors (D-203)', () => {
  it('means something when every part has a tone, else tells the parts apart', () => {
    expect(partColors([{ tone: 'danger' }, {}])).toEqual([seriesColor(0), seriesColor(1)]);
    const colors = partColors([{ tone: 'success' }, { tone: 'warning' }, { tone: 'success' }]);
    expect(new Set(colors).size).toBe(3);
    expect(colors[2]).toContain(colors[0]);
  });
});

describe('tidyNumber', () => {
  it('drops padding zeros, never digits', () => {
    const cases: [string, boolean, string][] = [
      ['3.000', false, '3'],
      ['2.500', false, '2.5'],
      ['100', false, '100'],
      ['129.0000', true, '129.00'],
      ['0.2550', true, '0.255'],
      ['5.00', true, '5.00'],
      ['abc.0', false, 'abc.0'],
    ];
    for (const [from, money, to] of cases) expect(tidyNumber(from, money)).toBe(to);
  });
});

describe('charts (faz-12/05c)', () => {
  it('draws at pixel size and shows a tooltip on hover for every chart type', () => {
    for (const kind of ['bar', 'line', 'donut'] as const) {
      const { container, unmount } = render(<Chart c={model(kind)} lang="en" />);
      const svg = screen.getByRole('img', { name: 'Orders: Acme Tools 3, Bolt & Co 1' });
      // Text keeps its size: the drawing is as wide as the box, not scaled from 320.
      const size = ['width', 'height'].map((a) => svg.getAttribute(a)).join(' ');
      expect(svg.getAttribute('viewBox')).toBe(`0 0 ${size}`);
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

  it('names every part of a donut in full, with the total inside', () => {
    const c = { ...model('donut'), total: '4' };
    c.points[0]!.label = 'Waiting for approval by the finance department';
    const { container } = render(<Chart c={c} lang="en" />);
    expect(container.querySelector('li')!.textContent).toBe(`${c.points[0]!.label}3`);
    expect(container.querySelector('svg text')!.textContent).toBe('4');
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
