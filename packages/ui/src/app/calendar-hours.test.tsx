// SPDX-License-Identifier: AGPL-3.0-or-later
// A week with its hours (faz-42/04b): times where they are, those at once side by side.
import { loadSpec } from '@specdesk/spec';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { hourDay, loadCalendarView } from '../model/calendar.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderCalendar } from '../text/render.js';
import { App } from './app.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: vet\ntimezone: Europe/Istanbul\nroles: [vet]\n' },
  {
    path: 'objects/visit.yaml',
    text: `object: visit
title_field: title
fields:
  title: {type: text, required: true}
  starts: {type: datetime}
  ends: {type: datetime}
  vet: {type: link, to: vet}
  room: {type: select, options: [{value: one, label: Room 1}, {value: two, label: Room 2}]}
permissions: {vet: all}
`,
  },
  {
    path: 'objects/vet.yaml',
    text: 'object: vet\ntitle_field: name\nfields: {name: {type: text}}\npermissions: {vet: all}\n',
  },
  {
    path: 'views/visit.yaml',
    text: `object: visit
views:
  week: {type: calendar, date_field: starts, end_field: ends}
  vets: {type: calendar, date_field: starts, end_field: ends, group_by: vet}
  rooms: {type: calendar, date_field: starts, end_field: ends, group_by: room}
`,
  },
]).model!;

/** Times on the clock of the clinic, three hours ahead. */
const visit = (id: string, starts: string, ends?: string) => ({
  id,
  version: 1,
  title: id,
  record_name: id,
  starts: new Date(`${starts}+03:00`).toISOString(),
  ...(ends ? { ends: new Date(`${ends}+03:00`).toISOString() } : {}),
});
const visits = [
  visit('Rex', '2027-01-12T09:00', '2027-01-12T10:00'),
  visit('Mia', '2027-01-12T09:30', '2027-01-12T10:30'),
  visit('Tom', '2027-01-12T10:00', '2027-01-12T10:15'),
  visit('Bo', '2027-01-12T14:00'),
  visit('Night', '2027-01-13T22:00', '2027-01-14T06:30'),
  visit('Late', '2027-01-15T20:00', '2027-01-16T00:00'),
  visit('Stay', '2027-01-12T08:00', '2027-01-14T08:00'),
];
const source = () =>
  fakeSource({
    model,
    roles: ['vet'],
    signedIn: true,
    records: { visit: visits.map((v) => ({ ...v })) },
  });
const path = '_mode=week&_at=2027-01-14';

const ALL = { lang: 'en' as const, roles: ['vet'], userId: 'u' };

beforeEach(() => localStorage.clear());

it('puts each entry at its hours, those at once in lanes', async () => {
  const vm = await loadCalendarView(source(), model, 'visit', 'week', path, {
    lang: 'en',
    roles: ['vet'],
    userId: 'u',
  });
  const at = (date: string) => {
    const { allDay, blocks } = hourDay(vm.days.find((d) => d.date === date)!.events, date);
    return [
      allDay.map((e) => e.title),
      ...blocks.map((b) => [b.event.title, b.from / 60, b.to / 60, `${b.lane + 1}/${b.lanes}`]),
    ];
  };
  expect(at('2027-01-12')).toEqual([
    ['Stay'],
    ['Rex', 9, 10, '1/2'],
    ['Mia', 9.5, 10.5, '2/2'],
    // Begins when the first ends: takes its place.
    ['Tom', 10, 10.25, '1/2'],
    ['Bo', 14, 14.5, '1/1'],
  ]);
  // Over midnight: a part on each day; one that ends at midnight is not on the next.
  expect(at('2027-01-13')).toEqual([['Stay'], ['Night', 22, 24, '1/1']]);
  expect(at('2027-01-14')).toEqual([['Stay'], ['Night', 0, 6.5, '1/1']]);
  expect(at('2027-01-16')).toEqual([[]]);

  const text = renderCalendar(vm);
  expect(text).toContain('hours 0-24');
  expect(text).toContain('  - 09:30–10:30 · Mia · side by side 2/2');
  expect(text).toMatch(/Stay · 2027-01-12\.\.2027-01-14 · all day/);
  expect(text).toContain('  - 14:00 · Bo\n');
  expect(text).toContain('  - 22:00–06:30 · Night · 2027-01-13..2027-01-14');
  expect(text).not.toContain('Jan 16');
});

it('says no end that the record does not have', async () => {
  const same = visit('Same', '2027-01-12T09:00', '2027-01-12T09:00');
  const s = fakeSource({ model, roles: ['vet'], signedIn: true, records: { visit: [same] } });
  const vm = await loadCalendarView(s, model, 'visit', 'week', path, ALL);
  expect(renderCalendar(vm)).toContain('  - 09:00 · Same');
});

it('draws the hours and still moves by days', async () => {
  const s = source();
  render(<App source={s} initialPath={`/visit/views/week?${path}`} />);
  const grid = await screen.findByRole('grid', { name: /Week of/ });
  const day = (date: string) => grid.querySelector<HTMLElement>(`td[data-date="${date}"]`)!;
  const mia = within(day('2027-01-12')).getByRole('button', { name: /Mia/ });
  expect(mia.textContent).toContain('09:30–10:30');
  expect(mia.closest('li')!.style).toMatchObject({ left: '50%', width: '50%' });
  expect(within(day('2027-01-12')).queryByRole('button', { name: /Stay/ })).toBeNull();
  expect(within(grid).getAllByRole('button', { name: /Stay/ })).toHaveLength(3);

  fireEvent.keyDown(mia, { key: ' ' });
  fireEvent.keyDown(mia, { key: 'ArrowRight' });
  const there = await within(day('2027-01-13')).findByRole('button', { name: /Mia/ });
  fireEvent.keyDown(there, { key: 'Enter' });
  await waitFor(() =>
    expect(s.writes).toEqual([
      'update visit Mia {"version":1,"starts":"2027-01-13T06:30:00.000Z","ends":"2027-01-13T07:30:00.000Z"}',
    ]),
  );
});

const staffed = () =>
  fakeSource({
    model,
    roles: ['vet'],
    signedIn: true,
    records: {
      vet: [
        { id: 'v1', version: 1, name: 'Zoe', record_name: 'Zoe' },
        { id: 'v2', version: 1, name: 'Ada', record_name: 'Ada' },
      ],
      visit: [
        { ...visits[0]!, vet: 'v1', room: 'two' },
        { ...visits[1]!, vet: 'v1' },
        { ...visits[4]!, vet: 'v2' },
      ],
    },
  });

it('gives each person of the week a column on a day, and says who is free', async () => {
  const day = (view: string, at: string) =>
    loadCalendarView(staffed(), model, 'visit', view, `_mode=day&_at=${at}`, ALL);
  const vm = await day('vets', '2027-01-12');
  expect(vm).toMatchObject({ mode: 'day', prev: '2027-01-11', next: '2027-01-13', total: 2 });
  expect(vm.columns).toEqual([
    { key: 'v2', label: 'Ada' },
    { key: 'v1', label: 'Zoe' },
  ]);
  const text = renderCalendar(vm);
  expect(text).toContain('Tuesday, January 12, 2027');
  expect(text).toContain('  Ada: free\n  Zoe\n    - 09:00–10:00 · Rex\n    - 09:30–10:30 · Mia');
  // Rooms are all there, and what has none.
  const rooms = await day('rooms', '2027-01-12');
  expect(rooms.columns!.map((c) => c.label)).toEqual(['Room 1', 'Room 2', 'No Room']);
  expect(rooms.newHref!('2027-01-12', 'two')).toBe('/visit/new?starts=2027-01-12T09:00&room=two');
  // Without a field for columns there is the week.
  expect((await day('week', '2027-01-12')).mode).toBe('week');
});

it('draws the columns of a day', async () => {
  render(<App source={staffed()} initialPath="/visit/views/vets?_mode=day&_at=2027-01-12" />);
  const grid = await screen.findByRole('grid', { name: 'Tuesday, January 12, 2027' });
  expect(
    within(grid)
      .getAllByRole('columnheader')
      .map((h) => h.textContent),
  ).toEqual(['Hour', 'Ada', 'Zoe']);
  const [ada, zoe] = grid.querySelectorAll<HTMLElement>('td[data-date]');
  expect(within(ada!).queryAllByRole('button')).toHaveLength(0);
  expect(within(zoe!).getAllByRole('button')).toHaveLength(2);
  expect(
    within(grid)
      .getByRole('link', { name: /New on Tuesday.*Ada/ })
      .getAttribute('href'),
  ).toBe('/visit/new?starts=2027-01-12T09:00&vet=v2');
  expect(screen.getByRole('button', { name: 'Day' }).getAttribute('aria-pressed')).toBe('true');
});
