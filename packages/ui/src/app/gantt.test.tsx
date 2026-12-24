// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ganttColumns,
  ganttRange,
  ganttView,
  loadGanttView,
  movedBar,
  saveBar,
} from '../model/gantt.js';
import type { DocLike } from '../model/source.js';
import {
  ganttOps,
  ganttSettings,
  newViewOps,
  objectViews,
  openView,
  renderViews,
} from '../model/view-editor.js';
import { modelRows } from '../model/object-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderGantt } from '../text/render.js';
import { App } from './app.js';

// Purchasing `deliveries`: order_date to delivery_date, by supplier, color by status.
let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});
beforeEach(() => {
  localStorage.clear();
  // jsdom knows no pointer that a test's event could name.
  Element.prototype.setPointerCapture = () => undefined;
});

const AT = '/purchase_order/views/deliveries?_at=2027-01-14';
const orders = (): DocLike[] => [
  {
    id: 'p1',
    record_name: 'PO-1',
    version: 2,
    status: 'draft',
    supplier: 's2',
    order_date: '2027-01-14',
    delivery_date: '2027-01-20',
  },
  {
    id: 'p2',
    record_name: 'PO-2',
    version: 1,
    status: 'sent',
    supplier: 's1',
    order_date: '2027-01-10',
  },
  {
    id: 'p3',
    record_name: 'PO-3',
    version: 1,
    status: 'draft',
    supplier: null,
    order_date: '2026-10-01',
    delivery_date: '2027-02-01',
  },
];
const suppliers = [
  { id: 's1', record_name: 'A', supplier_name: 'Zeta', version: 1 },
  { id: 's2', record_name: 'B', supplier_name: 'Alfa', version: 1 },
];
const fake = (roles: string[]) =>
  fakeSource({
    model,
    roles,
    signedIn: true,
    records: { purchase_order: orders(), supplier: suppliers },
  });
function setup(roles = ['buyer'], path = AT) {
  const source = fake(roles);
  render(<App source={source} initialPath={path} />);
  return source;
}
const bar = (name: string) => screen.findByRole('button', { name: new RegExp(`^${name},`) });

describe('time line', () => {
  it('shows the records of the range in groups, also those that began before it', async () => {
    const source = setup();
    expect((await bar('PO-1')).getAttribute('aria-label')).toBe(
      'PO-1, Jan 14, 2027 – Jan 20, 2027, Draft',
    );
    expect((await bar('PO-2')).getAttribute('aria-label')).toContain('Jan 10, 2027 – no end');
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(
      expect.arrayContaining(['Alfa', 'Zeta', 'No Supplier']),
    );
    expect(source.calls.filter((c) => c.startsWith('purchase_order?'))).toEqual([
      'purchase_order?status[ne]=cancelled&replaced_by[null]=true&order_date[gte]=2026-12-14&order_date[lt]=2027-06-14&sort=order_date&limit=500',
      'purchase_order?status[ne]=cancelled&replaced_by[null]=true&order_date[lt]=2026-12-14&delivery_date[gte]=2026-12-14&sort=order_date&limit=500',
    ]);
  });

  it('moves a bar and draws its end with the mouse; a click opens the record', async () => {
    const source = setup();
    const saved = () => source.records['purchase_order']!.find((d) => d.id === 'p1')!;
    const drag = (el: Element, on: Element, px: number) => {
      fireEvent.pointerDown(el, { button: 0, clientX: 100 });
      fireEvent.pointerMove(on, { clientX: 100 + px });
      fireEvent.pointerUp(on, { clientX: 100 + px });
      fireEvent.click(on);
    };
    let el = await bar('PO-1');
    drag(el, el, 31); // 10 px a day
    await waitFor(() => expect(saved()['order_date']).toBe('2027-01-17'));
    expect(saved()['delivery_date']).toBe('2027-01-23');
    el = await screen.findByRole('button', { name: /^PO-1, Jan 17/ });
    await waitFor(() => expect(el.className).not.toContain('opacity-60'));
    drag(el.querySelector('[data-part=end]')!, el, -100);
    // Not before its start.
    await waitFor(() => expect(saved()['delivery_date']).toBe('2027-01-17'));
    expect(saved()['order_date']).toBe('2027-01-17');
    el = await screen.findByRole('button', { name: /^PO-1, Jan 17, 2027 – Jan 17/ });
    fireEvent.click(el);
    await waitFor(() => expect(screen.queryByRole('button', { name: /^PO-1, / })).toBeNull());
  });

  it('takes a bar with a finger that stays, not with one that moves', async () => {
    const source = setup();
    const el = await bar('PO-1');
    const touch = { button: 0, pointerType: 'touch', clientX: 100, clientY: 5 };
    const changed = () => source.calls.some((c) => c.startsWith('update'));
    fireEvent.pointerDown(el, touch);
    fireEvent.pointerMove(el, { ...touch, clientX: 130 });
    await new Promise((r) => setTimeout(r, 450));
    fireEvent.pointerMove(el, { ...touch, clientX: 160 });
    fireEvent.pointerUp(el, touch);
    expect(changed()).toBe(false);
    fireEvent.pointerDown(el, touch);
    await waitFor(() => expect(el.className).toContain('cursor-grabbing'));
    fireEvent.pointerMove(el, { ...touch, clientX: 120 });
    fireEvent.pointerUp(el, touch);
    await waitFor(() =>
      expect(source.records['purchase_order']!.find((d) => d.id === 'p1')).toMatchObject({
        order_date: '2027-01-16',
        delivery_date: '2027-01-22',
      }),
    );
  });

  it('moves with the keyboard, and Escape gives up', async () => {
    const source = setup();
    const el = await bar('PO-2');
    el.focus();
    await userEvent.keyboard(' {ArrowRight}{Escape}');
    expect(screen.getByRole('status').textContent).not.toBe('');
    expect(source.calls.some((c) => c.startsWith('update'))).toBe(false);
    // No end yet: drawing it sets one.
    await userEvent.keyboard(' {Shift>}{ArrowRight}{ArrowRight}{/Shift} ');
    const saved = () => source.records['purchase_order']!.find((d) => d.id === 'p2')!;
    await waitFor(() => expect(saved()['delivery_date']).toBe('2027-01-12'));
    expect(saved()['order_date']).toBe('2027-01-10');
  });

  it('moves nothing for who may only read', async () => {
    setup(['requester']);
    const el = await bar('PO-1');
    expect(screen.getByText('Records cannot be moved here.')).toBeTruthy();
    expect(document.querySelector('[data-part]')).toBeNull();
    el.focus();
    await userEvent.keyboard(' ');
    expect(el.getAttribute('aria-pressed')).toBeNull();
  });
});

describe('time line model', () => {
  it('has a range and columns for each scale', () => {
    expect(ganttRange('day', '2027-01-14')).toEqual({ start: '2027-01-04', end: '2027-02-15' });
    expect(ganttRange('month', '2027-01-14')).toEqual({ start: '2026-11-01', end: '2028-05-01' });
    const range = { from: '2026-11-01', to: '2028-05-01' };
    const m = ganttColumns({ scale: 'month', ...range }, 'en');
    expect(m.bands.map((b) => `${b.label} ${b.days}`)).toEqual(['2026 61', '2027 365', '2028 121']);
    expect(m.columns).toHaveLength(18);
    const d = ganttColumns({ scale: 'day', from: '2027-01-04', to: '2027-02-15' }, 'en');
    expect(
      d.columns
        .filter((c) => c.rest)
        .map((c) => c.day)
        .slice(0, 2),
    ).toEqual(['2027-01-09', '2027-01-10']);
  });

  it('keeps an end on its side', () => {
    const b = { start: '2027-01-10', end: '2027-01-12' };
    expect(movedBar(b, 'bar', 5)).toEqual({ start: '2027-01-15', end: '2027-01-17' });
    expect(movedBar(b, 'start', 5)).toEqual({ start: '2027-01-12', end: '2027-01-12' });
    expect(movedBar(b, 'end', -5)).toEqual({ start: '2027-01-10', end: '2027-01-10' });
  });

  it('keeps the hour of a datetime over a clock change, in the zone of the app', async () => {
    const timed: SpecModel = {
      ...model,
      app: { ...model.app, timezone: 'America/New_York' },
      objects: model.objects.map((o) =>
        o.name === 'purchase_order'
          ? {
              ...o,
              timezone: 'America/New_York',
              fields: o.fields.map((f) =>
                /^(order|delivery)_date$/.test(f.name) ? { ...f, type: 'datetime' as const } : f,
              ),
            }
          : o,
      ),
    };
    // 09:00 in New York before the change on 14 March 2027, 09:00 after it.
    const doc = { ...orders()[0]!, order_date: '2027-03-12T14:00:00.000Z', delivery_date: null };
    const vm = ganttView(
      timed,
      'purchase_order',
      'deliveries',
      { scale: 'week', anchor: '2027-03-12', today: '2027-03-12' },
      [doc],
      { lang: 'en' },
    );
    const b = vm.groups[0]!.bars[0]!;
    const patches: unknown[] = [];
    const source = {
      update: (_o: string, _i: string, p: unknown) => (patches.push(p), Promise.resolve(doc)),
    };
    await saveBar(source as never, vm, b, movedBar(b, 'bar', 3), timed);
    await saveBar(source as never, vm, b, movedBar(b, 'end', 3), timed);
    expect(patches).toEqual([
      { version: 2, order_date: '2027-03-15T13:00:00.000Z' },
      { version: 2, delivery_date: '2027-03-15T13:00:00.000Z' },
    ]);
  });

  it('has a text form', async () => {
    const vm = await loadGanttView(
      fake(['buyer']),
      model,
      'purchase_order',
      'deliveries',
      '_at=2027-01-14',
      { lang: 'en', roles: ['approver'] },
    );
    expect(renderGantt(vm)).toBe(
      [
        '[gantt purchase_order deliveries] 2026-12-14..2027-06-13 · week · 3 records · bars order_date..delivery_date · group supplier',
        'Alfa (1)',
        '  - 2027-01-14..2027-01-20 · PO-1 · Draft',
        'Zeta (1)',
        '  - 2027-01-10..? · PO-2 · Sent to supplier',
        'No Supplier (1)',
        '  - 2026-10-01..2027-02-01 · PO-3 · Draft',
        'actions: previous 2026-10-15, next 2027-04-15, move a bar, set order_date, set delivery_date',
      ].join('\n'),
    );
  });

  it('is made and edited in the studio', () => {
    const rows = (n: string) => modelRows(model.objects.find((o) => o.name === n)!);
    expect(newViewOps([], '', 'gantt', rows('purchase_order'))).toEqual([
      {
        at: 'views.gantt',
        set: { type: 'gantt', start: 'order_date', end: 'delivery_date', color_by: 'status' },
      },
    ]);
    expect(newViewOps([], '', 'gantt', rows('item'))).toMatch(/needs two date/);
    const text = 'object: x\nviews:\n  t: { type: gantt, start: a, end: b, group_by: g }\n';
    const cur = ganttSettings(text, 't');
    expect(cur).toMatchObject({ date: 'a', end: 'b', groupBy: 'g' });
    // Neither date can be taken away.
    expect(ganttOps('t', cur, { end: '' })).toEqual([]);
    expect(ganttOps('t', cur, { groupBy: '', date: 'c' })).toEqual([
      { at: 'views.t.start', set: 'c' },
      { at: 'views.t.group_by', remove: true },
    ]);
    const { views } = objectViews(text);
    expect(renderViews('x', views, openView(text, 't', 'gantt'))).toContain('group by: g');
  });
});
