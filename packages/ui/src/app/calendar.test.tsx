// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { calendarQueries, calendarRange, loadCalendarView } from '../model/calendar.js';
import type { DocLike } from '../model/source.js';
import { fakeSource, type FakeSource } from '../testing/fake-source.js';
import { renderCalendar } from '../text/render.js';
import { App } from './app.js';

// Purchasing `schedule` (order_date, color by status) plus a test view with an end field.
let model: SpecModel;

beforeAll(async () => {
  const m = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
  model = {
    ...m,
    views: [
      ...(m.views ?? []),
      {
        object: 'purchase_order',
        name: 'span',
        type: 'calendar',
        label: { en: 'Span' },
        date_field: 'order_date',
        end_field: 'delivery_date',
      },
    ],
  };
});

beforeEach(() => {
  localStorage.clear();
});

const orders = (): DocLike[] => [
  { id: 'p1', record_name: 'PO-1', version: 2, status: 'draft', order_date: '2027-01-14' },
  { id: 'p2', record_name: 'PO-2', version: 1, status: 'sent', order_date: '2027-01-14' },
  {
    id: 'p3',
    record_name: 'PO-3',
    version: 1,
    status: 'draft',
    order_date: '2027-01-08',
    delivery_date: '2027-01-12',
  },
  { id: 'p4', record_name: 'PO-4', version: 1, status: 'draft', order_date: '2027-03-01' },
];

function setup(path: string, roles = ['buyer']): FakeSource {
  const source = fakeSource({
    model,
    roles,
    signedIn: true,
    records: { purchase_order: orders(), supplier: [] },
  });
  render(<App source={source} initialPath={path} />);
  return source;
}

const cell = (date: string) => document.querySelector<HTMLElement>(`td[data-date="${date}"]`)!;
const titlesOn = (date: string) =>
  within(cell(date))
    .queryAllByRole('button')
    .map((b) => b.textContent);

describe('calendar', () => {
  it('fetches the shown range and places records on their days', async () => {
    const source = setup('/purchase_order/views/schedule?_at=2027-01-14');
    await screen.findByRole('grid', { name: 'January 2027' });
    expect(source.calls.filter((c) => c.startsWith('purchase_order?'))).toEqual([
      'purchase_order?replaced_by[null]=true&order_date[gte]=2026-12-28&order_date[lt]=2027-02-01&sort=order_date&limit=500',
    ]);
    expect(titlesOn('2027-01-14')).toEqual(['PO-1, Draft', 'PO-2, Sent to supplier']);
    expect(cell('2026-12-28').className).toContain('bg-surface-2');

    await userEvent.click(screen.getByRole('button', { name: 'Week' }));
    await screen.findByRole('grid', { name: 'Week of Jan 11, 2027' });
    expect(source.calls.at(-1)).toContain(
      'replaced_by[null]=true&order_date[gte]=2027-01-11&order_date[lt]=2027-01-18',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('grid', { name: 'Week of Jan 18, 2027' });
  });

  it('moves a record by drag with a versioned PATCH', async () => {
    const source = setup('/purchase_order/views/schedule?_at=2027-01-14');
    await screen.findByRole('grid', { name: 'January 2027' });
    fireEvent.dragStart(within(cell('2027-01-14')).getAllByRole('button')[0]!);
    fireEvent.dragOver(cell('2027-01-20'));
    fireEvent.drop(cell('2027-01-20'));
    await waitFor(() =>
      expect(source.writes).toEqual([
        'update purchase_order p1 {"version":2,"order_date":"2027-01-20"}',
      ]),
    );
    await waitFor(() => expect(titlesOn('2027-01-20')).toEqual(['PO-1, Draft']));
  });

  it('moves a record with the keyboard by days and weeks', async () => {
    const source = setup('/purchase_order/views/schedule?_at=2027-01-14');
    await screen.findByRole('grid', { name: 'January 2027' });
    within(cell('2027-01-14')).getAllByRole('button')[1]!.focus();
    await userEvent.keyboard(' {ArrowRight}{ArrowRight}{ArrowDown}');
    expect(titlesOn('2027-01-23')).toEqual(['PO-2, Sent to supplier']);
    await userEvent.keyboard(' ');
    await waitFor(() =>
      expect(source.writes).toEqual([
        'update purchase_order p2 {"version":1,"order_date":"2027-01-23"}',
      ]),
    );
  });

  it('creates on a day with the date pre-filled', async () => {
    setup('/purchase_order/views/schedule?_at=2027-01-14');
    await screen.findByRole('grid', { name: 'January 2027' });
    await userEvent.click(screen.getByRole('link', { name: 'New on Wednesday, January 20, 2027' }));
    await screen.findByRole('heading', { name: 'New Purchase Order' });
    expect(screen.getByLabelText('Order date')).toHaveProperty('value', '2027-01-20');
  });

  it('spans records over their end field and shifts both dates', async () => {
    const source = setup('/purchase_order/views/span?_at=2027-01-10&_mode=week');
    await screen.findByRole('grid', { name: 'Week of Jan 4, 2027' });
    expect(
      calendarQueries(model, 'purchase_order', 'span', '', calendarRange('week', '2027-01-10')),
    ).toEqual([
      'replaced_by[null]=true&order_date[gte]=2027-01-04&order_date[lt]=2027-01-11&sort=order_date&limit=500',
      'replaced_by[null]=true&order_date[lt]=2027-01-04&delivery_date[gte]=2027-01-04&sort=order_date&limit=500',
    ]);
    expect(titlesOn('2027-01-08')).toEqual(['PO-3']);
    expect(titlesOn('2027-01-10')).toEqual(['PO-3']);
    fireEvent.dragStart(within(cell('2027-01-08')).getByRole('button'));
    fireEvent.drop(cell('2027-01-05'));
    await waitFor(() =>
      expect(source.writes).toEqual([
        'update purchase_order p3 {"version":1,"order_date":"2027-01-05","delivery_date":"2027-01-09"}',
      ]),
    );
    const vm = await loadCalendarView(
      source,
      model,
      'purchase_order',
      'schedule',
      '_at=2027-03-01',
      {
        lang: 'en',
        roles: ['buyer'],
        now: new Date('2027-03-01T10:00:00Z'),
      },
    );
    expect(renderCalendar(vm).split('\n').slice(0, 3)).toEqual([
      '[calendar purchase_order schedule] March 2027 · month · 1 records · date order_date',
      'Mon, Mar 1, 2027 (today)',
      '  - PO-4 · Draft',
    ]);
  });

  it('is read-only without update permission', async () => {
    setup('/purchase_order/views/schedule?_at=2027-01-14', ['requester']);
    await screen.findByRole('grid', { name: 'January 2027' });
    expect(screen.getByText('Records cannot be moved here.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^New on/ })).toBeNull();
  });
});
