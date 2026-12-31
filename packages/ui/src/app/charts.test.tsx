// SPDX-License-Identifier: AGPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ChartModel } from '../model/dashboard-models.js';
import { MemoryRouter, useLocation } from 'react-router';
import { Chart } from './charts.js';
import { partColors, seriesColor } from './colors.js';
import { stepOf } from '../model/heat.js';
import { stackColors } from './stack-chart.js';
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

describe('a funnel and a scatter chart (D-321)', () => {
  it('says each step with its share of the one before', async () => {
    const c: ChartModel = {
      ...model('funnel'),
      points: [
        { key: 'a', label: 'Lead', value: 4, text: '4' },
        {
          key: 'b',
          label: 'Won',
          value: 1,
          text: '1',
          share: { percent: 25, text: '25% of Lead' },
        },
      ],
    };
    const { container } = render(<Chart c={c} lang="en" />);
    expect((await screen.findAllByRole('listitem')).map((x) => x.textContent)).toEqual([
      'Lead4',
      '↓ 25% of LeadWon1',
    ]);
    expect([...container.querySelectorAll('rect')].map((x) => x.getAttribute('width'))).toEqual([
      '100%',
      '25%',
    ]);
  });

  it('leads from each step, and from who got no further, to the records', async () => {
    const stay = (value: number, href: string) => ({ value, text: String(value), href });
    const c: ChartModel = {
      ...model('funnel'),
      points: [
        {
          key: 'a',
          label: 'Lead',
          value: 4,
          text: '4',
          href: '/deal?state[was]=a',
          stayed: { open: stay(1, '/deal?open'), ended: stay(0, '/deal?ended') },
        },
        { key: 'b', label: 'Won', value: 3, text: '3', href: '/deal?state[was]=b' },
      ],
    };
    const { container } = render(
      <MemoryRouter>
        <Chart c={c} lang="en" />
      </MemoryRouter>,
    );
    const links = await screen.findAllByRole('link');
    expect(links.map((x) => [x.textContent, x.getAttribute('href')])).toEqual([
      ['Lead', '/deal?state[was]=a'],
      ['1 still open', '/deal?open'],
      ['Won', '/deal?state[was]=b'],
    ]);
    // The bars go the same way for a pointer, without a second stop for the keyboard.
    expect(container.querySelectorAll('a[tabindex="-1"][aria-hidden]')).toHaveLength(2);
  });

  it('leads from each dot, and from the table, to the record', async () => {
    const side = (label: string, to: number) => ({
      label,
      from: 0,
      to,
      ticks: [0, to].map((value) => ({ value, text: String(value) })),
    });
    const c: ChartModel = {
      ...model('scatter'),
      scatter: { x: side('Hours', 10), y: side('Price', 100) },
      points: [
        {
          key: '1',
          label: 'Ash',
          value: 0,
          text: '0',
          x: { value: 0, text: '0' },
          href: '/deal/1',
        },
        {
          key: '2',
          label: 'Elm',
          value: 100,
          text: '100',
          x: { value: 10, text: '10' },
          href: '/deal/2',
        },
      ],
    };
    const At = () => <output>{useLocation().pathname}</output>;
    render(
      <MemoryRouter>
        <Chart c={c} lang="en" />
        <At />
      </MemoryRouter>,
    );
    const svg = await screen.findByRole('img', { name: 'Orders: Hours 0–10, Price 0–100' });
    const dot = svg.querySelectorAll('circle')[1]!;
    const at = {
      clientX: Number(dot.getAttribute('cx')) - 3,
      clientY: Number(dot.getAttribute('cy')) + 3,
    };
    fireEvent.pointerMove(svg, { ...at, pointerType: 'mouse' });
    expect(screen.getByText('Price: 100')).toBeTruthy();
    fireEvent.pointerUp(svg, { ...at, pointerType: 'mouse' });
    expect(screen.getByRole('status').textContent).toBe('/deal/2');
    fireEvent.click(screen.getByText('Show data'));
    const link = await screen.findByRole('link', { name: 'Ash' });
    expect(link.getAttribute('href')).toBe('/deal/1');
  });
});

describe('a heat map (D-320)', () => {
  const heat: ChartModel = {
    ...model('heat'),
    heat: { from: 0, to: 10, low: '0', high: '10' },
    stack: {
      label: 'Hour',
      parts: [
        { id: '=09', label: '09:00', axis: '09' },
        { id: '=10', label: '10:00', axis: '10' },
      ],
    },
    points: [
      {
        key: '1',
        label: 'Monday',
        axis: 'Mon',
        value: 0,
        text: '',
        parts: [{ value: 10, text: '10', href: '/order?at[hour]=09' }, undefined],
      },
      {
        key: '2',
        label: 'Tuesday',
        axis: 'Tue',
        value: 0,
        text: '',
        parts: [
          { value: 0, text: '0' },
          { value: 1, text: '1' },
        ],
      },
    ],
  };

  it('shades what is there and frames what is not; a zero is there', async () => {
    const { container } = render(<Chart c={heat} lang="en" />, { wrapper: MemoryRouter });
    await screen.findByRole('img', { name: 'Orders: most Monday, 09:00 10' });
    const steps = [...container.querySelectorAll('[data-step]')].map((x) =>
      x.getAttribute('data-step'),
    );
    expect(steps).toEqual(['4', '0', '0']);
    expect(container.querySelectorAll('[data-empty]')).toHaveLength(1);
    fireEvent.pointerEnter(container.querySelector('[data-empty]')!.parentElement!);
    expect(container.textContent).toContain('Monday, 10:00: —');
    // The same as a table, for everybody the shades say nothing to.
    const rows = [...container.querySelectorAll('table tr')].map((r) =>
      [...r.children].map((x) => x.textContent).join('|'),
    );
    expect(rows).toEqual(['Supplier|09|10', 'Monday|10|—', 'Tuesday|0|1']);
  });

  it('opens a cell by a click, by the second touch, and from its table', async () => {
    const At = () => <output>{useLocation().search}</output>;
    const { container } = render(
      <MemoryRouter>
        <Chart c={heat} lang="en" />
        <At />
      </MemoryRouter>,
    );
    await screen.findByRole('img', { name: 'Orders: most Monday, 09:00 10' });
    const cell = container.querySelector('[data-step]')!.parentElement!;
    const tap = () =>
      fireEvent(
        cell,
        Object.assign(new MouseEvent('click', { bubbles: true }), { pointerType: 'touch' }),
      );
    tap();
    expect(container.textContent).toContain('Monday, 09:00: 10');
    expect(screen.getByRole('status').textContent).toBe('');
    tap();
    expect(screen.getByRole('status').textContent).toBe('?at[hour]=09');
    fireEvent.click(container.querySelector('[data-empty]')!.parentElement!);
    expect(screen.getByRole('status').textContent).toBe('?at[hour]=09');
    const link = container.querySelector('table a')!;
    expect([link.textContent, link.getAttribute('href')]).toEqual(['10', '/order?at[hour]=09']);
  });

  it('has the first shade for the lowest value and the last for the highest', () => {
    const at = (from: number, to: number, ...v: number[]) =>
      v.map((x) => stepOf(x, { from, to, low: '', high: '' }));
    expect(at(0, 10, 0, 2, 2.1, 9, 10)).toEqual([0, 0, 1, 4, 4]);
    expect(at(-2, 8, -2, 0, 8)).toEqual([0, 0, 4]);
    expect(at(5, 5, 5)).toEqual([4]);
    expect(at(0, 0, 0)).toEqual([0]);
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

describe('a year on a line (D-296)', () => {
  it('draws two lines, ends this year today and says both in words', () => {
    const c: ChartModel = {
      ...model('line'),
      measureLabel: 'Count, adding up',
      lines: ['2028', '2027'],
      soFar: 'Up to Feb 10, 2028.',
      points: [
        ...[4, 6].map((v, i) => ({
          key: `2028-0${i + 1}-01`,
          label: `${['Jan', 'Feb'][i]} 2028`,
          axis: ['Jan', 'Feb'][i]!,
          value: v,
          text: String(v),
          before: { value: 5, text: '5', change: v === 4 ? -20 : 20 },
        })),
        {
          key: '2028-03-01',
          label: 'Mar 2028',
          axis: 'Mar',
          value: 0,
          text: '',
          later: true,
          before: { value: 9, text: '9' },
        },
      ],
    };
    const { container } = render(<Chart c={c} lang="en" />);
    const [old, now] = [...container.querySelectorAll('polyline')];
    expect(old!.getAttribute('stroke-dasharray')).toBeTruthy();
    expect(old!.getAttribute('points')!.split(' ')).toHaveLength(3);
    expect(now!.getAttribute('points')!.split(' ')).toHaveLength(2);
    expect(screen.getByText('Up to Feb 10, 2028.')).toBeTruthy();
    expect(screen.getAllByRole('row').map((r) => r.textContent)).toEqual([
      'Supplier20282027Change',
      'Jan 202845-20%',
      'Feb 202865+20%',
      'Mar 20289',
    ]);
    fireEvent.pointerEnter(container.querySelectorAll('svg rect')[1]!);
    expect(screen.getByText('Feb 2028: 6 · 2027: 5 · +20%')).toBeTruthy();
  });

  it('lies the bars down for long names, and puts parts side by side', async () => {
    const name = 'Northern Precision Tools and Fasteners Limited';
    const value = (n: number) => ({ value: n, text: String(n) });
    const c: ChartModel = {
      ...model('hbar'),
      points: [
        {
          key: 'n',
          label: name,
          value: 8,
          text: '8',
          detail: 'IT 6, HR 2',
          parts: [value(6), value(2)],
        },
        {
          key: null,
          label: '(none)',
          value: 4,
          text: '4',
          detail: 'HR 4',
          parts: [undefined, value(4)],
        },
        {
          key: null,
          rest: true,
          label: 'Others',
          value: 90,
          text: '90',
          detail: 'IT 90',
          parts: [value(90), undefined],
        },
      ],
    };
    const parts = [
      { id: '=it', label: 'IT', color: 0 },
      { id: '=hr', label: 'HR', color: 1 },
    ];
    const widths = () =>
      [...document.querySelectorAll<HTMLElement>('ul button [style*="background"]')].map(
        (e) => e.style.width || e.style.flex,
      );
    const onPick = vi.fn();
    const plain = render(<Chart c={{ ...c, picked: null }} lang="en" onPick={onPick} />);
    const first = await screen.findByRole('button', { name: /^Northern.*: 8/ });
    expect(first.textContent).toContain(name);
    // The others neither shorten the bars nor can be chosen, though they have no value either.
    expect(widths()).toEqual(['100%', '50%']);
    expect(screen.queryByRole('button', { name: /Others/ })).toBeNull();
    expect(screen.getAllByRole('button', { pressed: true })[0]!.textContent).toBe('(none)4');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    expect(onPick).toHaveBeenLastCalledWith(null);
    plain.unmount();

    const stacked = render(
      <Chart c={{ ...c, stack: { label: 'Of', parts } }} lang="en" onPick={onPick} />,
    );
    const row = await screen.findByRole('button', { name: `${name}: 8 · IT 6, HR 2` });
    expect(widths()).toEqual(['6 0 0px', '2 0 0px', '4 0 0px']);
    fireEvent.pointerEnter(row.closest('li')!);
    expect(stacked.container.querySelector('.shadow-lg')!.textContent).toBe(`${name}8IT6HR2`);
    stacked.unmount();

    render(<Chart c={{ ...c, stack: { label: 'Of', parts, beside: true } }} lang="en" />);
    expect((await screen.findAllByText('6')).length).toBeGreaterThan(1);
  });

  it('draws the parts of a column side by side', async () => {
    const value = (n: number) => ({ value: n, text: String(n) });
    const c: ChartModel = {
      ...model('bar'),
      points: [
        { key: 'a', label: 'May', value: 6, text: '6', parts: [value(4), value(2)] },
        { key: 'b', label: 'June', value: 1, text: '1', parts: [undefined, value(1)] },
      ],
      stack: {
        label: 'Of',
        beside: true,
        parts: [
          { id: '=it', label: 'IT', color: 0 },
          { id: '=hr', label: 'HR', color: 1 },
        ],
      },
    };
    const { container } = render(<Chart c={c} lang="en" />);
    await screen.findByRole('list', { name: 'Of' });
    const bars = [...container.querySelectorAll('path')].map((x) => x.getAttribute('d')!);
    const left = bars.map((d) => Number(/^M([\d.]+)/.exec(d)![1]));
    expect(bars).toHaveLength(3);
    expect(left[0]!).toBeLessThan(left[1]!);
    // June has no first part; its place stays free.
    expect(left[2]! - left[1]!).toBeCloseTo(152, 0);
    expect([...container.querySelectorAll('svg text')].map((x) => x.textContent)).toEqual(
      expect.arrayContaining(['4', '2', '1', 'May', 'June']),
    );
  });

  it('shows what a bar or an area is made of', async () => {
    const parts = [
      { id: '=it', label: 'IT', color: 0 },
      { id: 'none', label: 'None', plain: 'none' as const },
      { id: 'rest', label: 'Others', plain: 'rest' as const },
    ];
    const value = (n: number) => ({ value: n, text: String(n) });
    const c = (chart: 'bar' | 'line'): ChartModel => ({
      ...model(chart),
      stack: { label: 'Department', parts },
      points: [
        {
          key: 'a',
          label: 'May',
          value: 6,
          text: '6',
          detail: 'IT 4, Others 2',
          parts: [value(4), undefined, value(2)],
        },
        {
          key: 'b',
          label: 'June',
          value: 1,
          text: '1',
          detail: 'None 1',
          parts: [undefined, value(1), undefined],
        },
      ],
    });
    for (const kind of ['bar', 'line'] as const) {
      const onPick = vi.fn();
      const { container, unmount } = render(<Chart c={c(kind)} lang="en" onPick={onPick} />);
      const legend = await screen.findByRole('list', { name: 'Department' });
      expect(legend.textContent).toBe('ITNoneOthers');
      expect(container.querySelectorAll(kind === 'bar' ? 'path' : 'polygon')).toHaveLength(3);
      const may = screen.getByRole('button', { name: 'May: 6 · IT 4, Others 2' });
      fireEvent.pointerEnter(may);
      expect(container.querySelector('.shadow-lg')!.textContent).toBe('May6Others2IT4');
      fireEvent.keyDown(may, { key: 'ArrowRight' });
      expect(document.activeElement!.getAttribute('aria-label')).toBe('June: 1 · None 1');
      fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
      expect(onPick).toHaveBeenLastCalledWith('b');
      const row = screen.getAllByRole('row').at(-1)!;
      expect([...row.children].map((x) => x.textContent)).toEqual(['June', '1', '—', '1', '—']);
      unmount();
    }
    // A meaning is kept, and gray stays for what has no name.
    // One part alone keeps the shade it has among all.
    expect(stackColors([{ id: 'x', label: 'X', tone: 'success', nth: 1 }])).not.toEqual(
      stackColors([{ id: 'x', label: 'X', tone: 'success', nth: 0 }]),
    );
    const colors = stackColors([
      { id: '=a', label: 'A', tone: 'danger', color: 3 },
      { id: 'rest', label: 'Others', plain: 'rest' },
    ]);
    expect(colors[0]).toBe('var(--sd-danger)');
    expect(colors[1]).toContain('--sd-muted');
  });
});
