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
permissions: {vet: all}
`,
  },
  {
    path: 'views/visit.yaml',
    text: 'object: visit\nviews:\n  week: {type: calendar, date_field: starts, end_field: ends}\n',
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
  fakeSource({ model, roles: ['vet'], signedIn: true, records: { visit: visits } });
const path = '_mode=week&_at=2027-01-14';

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
  expect(text).not.toContain('Jan 16');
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
