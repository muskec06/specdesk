// SPDX-License-Identifier: AGPL-3.0-or-later
/** Totals under a list, on the screen, on a phone and in the studio's list (D-305). */
import { loadSpec } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeSource } from '../testing/fake-source.js';
import { listOps, type ListSettings } from '../model/view-editor.js';
import { App } from './app.js';

const { model, diagnostics } = loadSpec([
  { path: 'app.yaml', text: 'app: lt\nroles: [office]\n' },
  {
    path: 'objects/sale.yaml',
    text: 'object: sale\ntitle_field: what\nfields: { what: text, town: text, worth: decimal }\npermissions: { office: all }\n',
  },
  {
    path: 'views/sale.yaml',
    text: `object: sale
views:
  list: { type: list, columns: [what, town, worth], group_by: town, totals: [worth] }
`,
  },
]);

function setup(problem = false) {
  const source = fakeSource({
    model: model!,
    roles: ['office'],
    signedIn: true,
    records: {
      sale: [
        { id: 'a', record_name: 'a', version: 1, what: 'Ann', town: 'Izmir', worth: '1.50' },
        { id: 'b', record_name: 'b', version: 1, what: 'Bo', town: 'Izmir', worth: '2.25' },
      ],
    },
  });
  const plain = source.list.bind(source);
  source.list = async (object, query) => {
    const page = await plain(object, query?.replace(/&?_group=town/, ''));
    const group = { key: 'Izmir', count: 2, at: 1, rows: 2, totals: { worth: '3.75' } };
    if (problem) {
      delete page.totals;
      page.totals_problem = { target: 'sale', code: 'XX', message: 'no rate', hint: '' };
    }
    return { ...page, groups: [group] };
  };
  render(<App source={source} initialPath="/sale" />);
  return source;
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it('stands under its column, and under each group', async () => {
  expect(diagnostics).toEqual([]);
  const source = setup();
  const foot = await screen.findByRole('rowheader', { name: /^Total/ });
  const row = foot.closest('tr')!;
  expect(row.closest('tfoot')).not.toBeNull();
  expect(within(row).getByRole('cell').textContent).toContain('3.75');
  // The label spans the tick box and the two columns before the number.
  expect(foot.getAttribute('colspan')).toBe('3');
  const group = screen.getByRole('rowheader', { name: /^Town: Izmir/ }).closest('tr')!;
  expect(within(group).getByRole('cell').textContent).toContain('3.75');
  expect(source.calls.some((c) => c.includes('_totals=worth'))).toBe(true);
});

it('stands under the cards of a phone', async () => {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q === '(width < 40rem)',
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  setup();
  const label = await screen.findByText(/^Total/);
  expect(label.parentElement!.textContent).toContain('3.75');
  expect(screen.getByText(/^Town: Izmir/).closest('li')!.textContent).toContain('3.75');
});

it('says why there is no total, and shows the rows', async () => {
  setup(true);
  await waitFor(() => expect(screen.getByRole('rowheader', { name: /no rate/ })).toBeTruthy());
  expect(screen.getByText('Ann')).toBeTruthy();
});

it('goes in the studio with its column', () => {
  const cur: ListSettings = {
    ...{ columns: ['what', 'worth'], filter: '', pageSize: '', groupBy: '', marks: {} },
    ...{ sort: [], strip: '', edit: false, totals: ['worth'] },
  };
  expect(listOps('list', cur, { totals: [] })).toEqual([{ at: 'views.list.totals', remove: true }]);
  expect(listOps('list', cur, { columns: ['what'] })).toEqual([
    { at: 'views.list.columns', set: ['what'] },
    { at: 'views.list.totals', remove: true },
  ]);
  expect(listOps('list', { ...cur, totals: [] }, { totals: ['worth'] })).toEqual([
    { at: 'views.list.totals', set: ['worth'] },
  ]);
});
