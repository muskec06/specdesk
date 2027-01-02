// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rates (D-414): read and typed in percent, sent as the fraction. */
import { loadSpec } from '@specdesk/spec';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';
import { filterText } from '../model/filter-text.js';
import { parseFilters } from '../model/filters.js';
import { formatValue } from '../model/format.js';
import { readCell } from '../model/paste.js';
import { sayIssue } from '../model/say-error.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: a\nroles: [r]\nlanguages: [en, tr]\n' },
  {
    path: 'objects/deal.yaml',
    text: `object: deal
fields:
  name: { type: text }
  cut: { type: decimal, scale: 4, format: percent, max: 0.5 }
  lines:
    type: table
    fields:
      net: { type: decimal, scale: 2 }
      off: { type: decimal, scale: 4, format: percent }
      left: { type: decimal, scale: 2, computed: net * (1 - off) }
title_field: name
permissions: { r: all }
`,
  },
]).model!;
const deal = model.objects.find((o) => o.name === 'deal')!;
const cut = deal.fields.find((f) => f.name === 'cut')!;
const source = () =>
  fakeSource({
    model,
    roles: ['r'],
    signedIn: true,
    records: {
      deal: [
        {
          id: 'd1',
          record_name: 'd1',
          version: 1,
          name: 'Roof',
          cut: '0.0500',
          lines: [{ id: 'l1', net: '100.00', off: '0.1250', left: '87.50' }],
        },
      ],
    },
  });
beforeEach(() => localStorage.clear());

it('a form shows and takes the percent, in the record and in its rows', async () => {
  const src = source();
  const user = userEvent.setup();
  render(<App source={src} initialPath="/deal/d1" />);
  const box = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Cut' });
  expect(box.value).toBe('5');
  await user.clear(box);
  await user.type(box, '7.50');
  expect(box.value).toBe('7.50');
  const off = screen.getByRole<HTMLInputElement>('textbox', { name: /Off/ });
  expect(off.value).toBe('12.5');
  await user.clear(off);
  await user.type(off, '20%');
  expect(off.value).toBe('20%');
  await user.click(screen.getAllByRole('button', { name: 'Save' })[0]!);
  await waitFor(() => expect(src.writes).toHaveLength(1));
  expect(src.writes[0]).toContain('"cut":"0.075"');
  expect(src.writes[0]).toContain('"off":"0.2"');
});

it('a filter is typed and read in percent', async () => {
  const user = userEvent.setup();
  render(<App source={source()} initialPath="/deal" />);
  expect((await screen.findAllByText('5%')).length).toBeGreaterThan(0);
  await user.click(screen.getByRole('button', { name: /Add filter/ }));
  await user.selectOptions(await screen.findByLabelText('Field'), 'cut');
  await user.selectOptions(screen.getByLabelText('Operator'), 'gte');
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: '12.5' } });
  await user.click(screen.getByRole('button', { name: 'Apply' }));
  expect(await screen.findByText(/Cut.*12\.5%/)).toBeTruthy();
  const [f] = parseFilters('cut[gte]=0.125');
  expect(filterText(model, deal, f!, new Map(), { lang: 'tr' })).toContain('%12,5');
});

it('reads as the language writes it, from a sheet and in an error too', () => {
  expect(formatValue(cut, '0.0500', { lang: 'en' })).toBe('5%');
  expect(formatValue(cut, '0.1255', { lang: 'tr' })).toBe('%12,55');
  expect(['5%', '%5', '0.05', '5', '0,05', '% 12,5'].map((x) => readCell(cut, x, 'tr'))).toEqual([
    '0.05',
    '0.05',
    '0.05',
    '0.05',
    '0.05',
    '0.125',
  ]);
  const say = (code: string, message: string) =>
    sayIssue({ target: 'deal.cut', code, message }, 'en', model);
  expect(say('DV005', "'cut' is 0.75, max 0.5")).toBe('At most 50%.');
  expect(say('DV008', "'cut' allows 4 decimal places")).toBe('At most 2 decimal places.');
});
