// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records as cards (faz-32/02, D-316): on the list, by group, beside the table and in the studio. */
import { loadSpec } from '@specdesk/spec';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import axe from 'axe-core';
import { beforeEach, expect, it, vi } from 'vitest';
import { cardOps, listSettings } from '../model/view-editor.js';
import { loadListView } from '../model/list-view.js';
import { renderList } from '../text/render.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const VIEWS = `object: job
views:
  list:
    type: list
    columns: [what, left]
    marks: { left: { danger: '<= 0' } }
    cards: { status: state, number: left, fill: { value: used, of: size }, show: [place, left] }
  hundred:
    type: list
    cards: { title: place, fill: { value: used, of: 50 } }
`;
const { model, diagnostics } = loadSpec([
  { path: 'app.yaml', text: 'app: desk\nroles: [boss]\n' },
  {
    path: 'objects/job.yaml',
    text: 'object: job\ntitle_field: what\nfields: { what: text, place: text, size: int, used: int, left: int, plan: { type: attachment, multiple: true }, state: { type: select, options: [{ value: open, tone: success }, shut] } }\npermissions: { boss: all }\n',
  },
  { path: 'views/job.yaml', text: VIEWS },
]);
const file = (id: string, type: string) => ({ id, name: id, type, size: 1 });
const JOBS = [
  {
    what: 'Full',
    place: 'Hall',
    size: 4,
    used: 4,
    left: 0,
    state: 'open',
    plan: [file('a', 'application/pdf'), file('b', 'image/png')],
  },
  { what: 'Half', place: null, size: 8, used: 4, left: 4, state: 'shut', plan: null },
  { what: 'Over', place: 'Yard', size: 2, used: 3, left: -1, state: null, plan: null },
  { what: 'None', place: 'Yard', size: 0, used: 0, left: null, state: null, plan: null },
];
const source = () => ({
  ...fakeSource({
    model: model!,
    roles: ['boss'],
    signedIn: true,
    records: {
      job: JOBS.map((j, i) => ({ id: `j${i}`, record_name: `j${i}`, version: 1, ...j })),
    },
  }),
  fileUrl: (o: string, id: string, f: string, one?: string) => `/files/${o}/${id}/${f}/${one}`,
});
const setup = (path: string) => render(<App source={source()} initialPath={path} />);
const cards = async () =>
  within(await screen.findByRole('list', { name: 'Job' })).getAllByRole('listitem');

beforeEach(() => localStorage.clear());

it('says the most important of each record', async () => {
  expect(diagnostics).toEqual([]);
  const { container } = setup('/job');
  const [full, half, over, none] = await cards();
  expect(within(full!).getByRole('link', { name: 'Full' })).toBeTruthy();
  expect(full!.textContent).toContain('4 of 4 (100%)');
  expect(full!.querySelector('img')!.getAttribute('src')).toBe('/files/job/j0/plan/b');
  expect(half!.querySelector('img')).toBeNull();
  // An empty value is left out, a share of nothing has no bar and one over the whole stops there.
  expect(half!.textContent).not.toContain('Place');
  const bar = within(over!).getByRole('progressbar', { name: 'Over: Used' });
  expect(bar.getAttribute('aria-valuenow')).toBe('100');
  expect(bar.getAttribute('aria-valuetext')).toBe('3 of 2 (150%)');
  expect(within(none!).queryByRole('progressbar')).toBeNull();
  const { violations } = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false } },
  });
  expect(violations.map((v) => v.id)).toEqual([]);
});

it('takes turns with the table, which is remembered, and selects as it does', async () => {
  const { unmount } = setup('/job');
  await cards();
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select Full' }));
  await userEvent.click(screen.getByRole('button', { name: 'As a table' }));
  const table = await screen.findByRole('table', { name: 'Job' });
  expect(within(table).getByRole('checkbox', { name: 'Select Full' })).toHaveProperty(
    'ariaChecked',
    'true',
  );
  unmount();
  const again = setup('/job');
  await screen.findByRole('table', { name: 'Job' });
  again.unmount();
  // The address goes before what was chosen last, until somebody chooses again.
  setup('/job?_as=cards');
  await cards();
  await userEvent.click(screen.getByRole('button', { name: 'As a table' }));
  await screen.findByRole('table', { name: 'Job' });
});

it('reads the same as text, with its own title and a number as the whole', async () => {
  const text = async (query: string, view = 'list') =>
    renderList(
      await loadListView(source(), model!, 'job', query, { lang: 'en', roles: ['boss'] }, view),
    );
  expect(await text('')).toMatchInlineSnapshot(`
    "[list job] 4 of 4
    [card] Full (Open) # Left: !! 0 | Used 4 of 4 (100%) | picture
      Place: Hall | Left: !! 0
    [card] Half (Shut) # Left: 4 | Used 4 of 8 (50%)
      Left: 4
    [card] Over # Left: !! -1 | Used 3 of 2 (150%)
      Place: Yard | Left: !! -1
    [card] None
      Place: Yard
    (as a table: ?_as=table)
    actions: new
    selection: delete, set state"
  `);
  expect(await text('', 'hundred')).toContain('[card] Hall | Used 4 of 50 (8%)');
  expect(await text('_as=table')).toContain('| Full');
});

it('asks the server only for records', async () => {
  const s = source();
  const list = vi.spyOn(s, 'list');
  await loadListView(s, model!, 'job', '_as=table&state=open', { lang: 'en', roles: ['boss'] });
  expect(list.mock.calls[0]![1]).toBe('state=open');
});

it('shows the picture of a linked record, as far as it may be read (D-337)', async () => {
  const { model: shop, diagnostics: said } = loadSpec([
    { path: 'app.yaml', text: 'app: shop\nroles: [boss]\n' },
    {
      path: 'objects/bike.yaml',
      text: 'object: bike\nfields: { name: text, photo: { type: attachment }, more: { type: attachment, multiple: true } }\npermissions: { boss: all }\n',
    },
    {
      path: 'objects/repair.yaml',
      text: 'object: repair\ntitle_field: what\nfields: { what: text, bike: { type: link, to: bike }, slip: { type: attachment } }\npermissions: { boss: all }\n',
    },
    {
      path: 'views/repair.yaml',
      text: 'object: repair\nviews:\n  list: { type: list, cards: { picture: bike.photo } }\n  more: { type: list, cards: { picture: bike.more } }\n',
    },
  ]);
  expect(said).toEqual([]);
  const s = {
    ...fakeSource({
      model: shop!,
      roles: ['boss'],
      signedIn: true,
      records: {
        bike: [
          {
            id: 'b1',
            record_name: 'Red',
            version: 1,
            name: 'Red',
            photo: file('p', 'image/png'),
            more: [file('x', 'application/pdf'), file('y', 'image/webp')],
          },
          {
            id: 'b2',
            record_name: 'Blue',
            version: 1,
            name: 'Blue',
            photo: file('q', 'application/pdf'),
          },
        ],
        // `gone` is a bike that the server does not give to this reader.
        repair: ['b1', 'b2', 'gone', null, 'b1'].map((bike, i) => ({
          id: `r${i}`,
          record_name: `r${i}`,
          version: 1,
          what: `Job ${i}`,
          bike,
          slip: file('s', 'image/png'),
        })),
      },
    }),
    fileUrl: (o: string, id: string, f: string, one?: string) => `/files/${o}/${id}/${f}/${one}`,
  };
  const lookup = vi.spyOn(s, 'lookup');
  const o = { lang: 'en' as const, roles: ['boss'] };
  const more = await loadListView(s, shop!, 'repair', '', o, 'more');
  expect(more.rows[0]!.card!.image).toMatchObject({
    object: 'bike',
    id: 'b1',
    field: 'more',
    file: { id: 'y' },
    multiple: true,
  });
  // For the whole page one request of the pictures and one of the names, not one for each card.
  expect(lookup.mock.calls.map((c) => c[0])).toEqual(['bike', 'bike']);
  const text = renderList(await loadListView(s, shop!, 'repair', '', o));
  expect(text.match(/\| picture/g)).toHaveLength(2);
  expect(text).not.toContain('gone');
  render(<App source={s} initialPath="/repair" />);
  const all = within(await screen.findByRole('list', { name: 'Repair' })).getAllByRole('listitem');
  expect(all.map((x) => x.querySelector('img')?.getAttribute('src'))).toEqual([
    '/files/bike/b1/photo/undefined',
    undefined,
    undefined,
    undefined,
    '/files/bike/b1/photo/undefined',
  ]);
});

it('is written by the studio', () => {
  const { cards: cur } = listSettings(VIEWS, 'list');
  expect(cur).toMatchObject({ status: 'state', number: 'left', value: 'used', of: 'size' });
  expect(cardOps('list', cur, cur)).toEqual([]);
  expect(cardOps('list', cur, { ...cur!, status: '', of: '100', show: [] })).toEqual([
    { at: 'views.list.cards', set: { number: 'left', fill: { value: 'used', of: 100 } } },
  ]);
  expect(
    cardOps('list', cur, { ...cur!, value: '', number: '', show: [], picture: 'plan' }),
  ).toEqual([{ at: 'views.list.cards', set: { status: 'state', picture: 'plan' } }]);
  expect(cardOps('list', cur, undefined)).toEqual([{ at: 'views.list.cards', remove: true }]);
});
