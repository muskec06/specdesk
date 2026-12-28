// SPDX-License-Identifier: AGPL-3.0-or-later
/** Numbers past their limit on "My work" and on their report (faz-31/07b). */
import { loadSpec } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import axe from 'axe-core';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import type { WatchItem } from '../model/source.js';
import { loadWork } from '../model/work.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderWork } from '../text/render.js';
import { App } from './app.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: st\nroles: [buyer]\ntimezone: UTC\n' },
  {
    path: 'objects/item.yaml',
    text: 'object: item\ntitle_field: name\nfields: { name: text }\npermissions: { buyer: all }\n',
  },
  {
    path: 'objects/move.yaml',
    text: 'object: move\nfields:\n  item: { type: link, to: item, required: true }\n  qty: { type: decimal, scale: 1, required: true }\npermissions: { buyer: all }\n',
  },
  {
    path: 'views/move.yaml',
    text: `object: move
views:
  stock:
    type: report
    label: Stock
    group_by: [item]
    measures: [{ measure: 'sum:qty', marks: { danger: '<10' }, watch: { to: buyer } }]
`,
  },
]).model!;

beforeAll(() => import('./watches.js'));
beforeEach(() => localStorage.clear());

const one = (id: string, item: string, more: Partial<WatchItem> = {}): WatchItem => ({
  id,
  object: 'move',
  view: 'stock',
  measure: 0,
  keys: [item],
  tone: 'danger',
  value: '7.5',
  since: '2027-05-20T09:00:00.000Z',
  closed_at: null,
  muted_until: null,
  muted_by: null,
  told: true,
  ...more,
});

const setup = (items: WatchItem[]) => {
  const src = fakeSource({
    model,
    roles: ['buyer'],
    signedIn: true,
    records: {
      item: [
        { id: 'i1', record_name: 'I1', version: 1, name: 'Bolt' },
        { id: 'i2', record_name: 'I2', version: 1, name: 'Nut' },
      ],
      move: [{ id: 'm1', record_name: 'M1', version: 1, item: 'i1', qty: '7.5' }],
    },
  });
  const calls: string[] = [];
  const plain = src.work!.bind(src);
  src.work = async () => ({
    ...(await plain()),
    watches: items.filter((w) => !w.closed_at).map((w) => ({ ...w })),
  });
  src.watches = () => Promise.resolve(items.map((w) => ({ ...w })));
  src.silenceWatch = (id, hours) => {
    calls.push(`${id} ${hours}`);
    const w = items.find((x) => x.id === id)!;
    w.muted_until = hours === null ? null : '2027-05-21T09:00:00.000Z';
    w.muted_by = hours === null ? null : { id: 'u1', email: 'rita@acme.test', name: 'Rita' };
    return Promise.resolve();
  };
  return { src, calls };
};

const clean = async () => {
  const r = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(r.violations.map((v) => v.id)).toEqual([]);
};

it('is silenced for a day by keyboard; the menu counts it no longer', async () => {
  const { src, calls } = setup([one('w1', 'i1'), one('w2', 'i2')]);
  const user = userEvent.setup();
  render(<App source={src} initialPath="/_work" />);
  const list = await screen.findByRole('region', { name: 'Past their limit' });
  const nav = screen.getByRole('navigation', { name: 'Main navigation' });
  await within(nav).findByRole('link', { name: /My work\s*2/ });
  expect(within(list).getByRole('link', { name: 'Stock · Bolt' }).getAttribute('href')).toBe(
    '/move/views/stock',
  );
  expect(within(list).getAllByText('7.5 (limit <10)')).toHaveLength(2);
  expect(within(list).getAllByText('since May 20, 2027, 9:00 AM')).toHaveLength(2);
  await clean();

  const button = within(list).getByRole('button', { name: 'Silence: Stock · Bolt' });
  button.focus();
  await user.keyboard('{Enter}');
  await screen.findByRole('menuitem', { name: '1 day' });
  expect(screen.queryByRole('menuitem', { name: 'Tell again' })).toBeNull();
  await user.keyboard('{ArrowDown}{Enter}');
  expect(await within(list).findByText(/Silenced by Rita until May 21, 2027/)).toBeTruthy();
  expect(calls).toEqual(['w1 24']);
  await within(nav).findByRole('link', { name: /My work\s*1/ });
  await waitFor(() => expect(document.activeElement).toBe(button));
  await clean();

  await user.keyboard('{Enter}');
  await user.click(await screen.findByRole('menuitem', { name: 'Tell again' }));
  await waitFor(() => expect(within(list).queryByText(/Silenced by/)).toBeNull());
  expect(calls).toEqual(['w1 24', 'w1 null']);
});

it('stands on the report too, with what is well again; not told: no button', async () => {
  const { src } = setup([
    one('w1', 'i1', { told: false }),
    one('w0', 'i2', { closed_at: '2027-05-21T10:00:00.000Z', value: '3' }),
  ]);
  render(<App source={src} initialPath="/move/views/stock" />);
  const list = await screen.findByRole('region', { name: 'Past their limit (1)' });
  expect(within(list).queryByRole('button')).toBeNull();
  expect(within(list).getByText('Bolt')).toBeTruthy();
  expect(within(list).getByText('Well again (1)')).toBeTruthy();
  expect(within(list).getByText('May 20, 2027, 9:00 AM – May 21, 2027, 10:00 AM')).toBeTruthy();
  await clean();
});

it('shows eight first, then all, and all of them as text', async () => {
  const { src } = setup(Array.from({ length: 11 }, (_, i) => one(`w${i}`, i ? 'i2' : 'i1')));
  render(<App source={src} initialPath="/_work" />);
  const list = await screen.findByRole('region', { name: 'Past their limit' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(8);
  await userEvent.click(within(list).getByRole('button', { name: 'Show all 11' }));
  expect(within(list).getAllByRole('listitem')).toHaveLength(11);
  const text = renderWork(await loadWork(src, model, { lang: 'en' })).split('\n');
  expect(text[0]).toContain('past their limit 11');
  expect(text[1]).toBe('  danger: Stock · Bolt: 7.5 (limit <10) · since May 20, 2027, 9:00 AM');
  expect(text.at(-1)).toBe('actions: silence for a time, tell again');
});
