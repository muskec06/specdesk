// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records that belong to another one, typed in rows on its page (faz-47/02b). */
import { loadSpec } from '@specdesk/spec';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadFormView } from '../model/form-view.js';
import type { DocLike } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderForm } from '../text/render.js';
import { App } from './app.js';

const spec = (view = 'columns: [text, qty, price, net]') =>
  loadSpec(
    Object.entries({
      'app.yaml': 'app: bureau\n',
      'objects/job.yaml': `object: job
fields: { name: { type: text, required: true } }
title_field: name
permissions: { clerk: all, adder: [read, create, update], reader: [read] }
`,
      'objects/line.yaml': `object: line
fields:
  text: { type: text, required: true }
  qty: { type: int, default: 1 }
  price: { type: decimal, scale: 2 }
  net: { type: decimal, scale: 2, computed: qty * price }
  unit: { type: text, required: true }
  done: { type: date }
  job: { type: link, to: job, required: true, belongs: true }
title_field: text
permissions: { clerk: all, adder: [read, create], reader: [read] }
`,
      'views/job.yaml': `object: job
views:
  form:
    type: form
    related: [{ object: line, link_field: job, ${view} }]
`,
    }).map(([path, text]) => ({ path, text })),
  ).model!;
const model = spec();

const rec = (id: string, rest: object): DocLike => ({ id, record_name: id, version: 1, ...rest });
const source = (role = 'clerk') =>
  fakeSource({
    model,
    roles: [role],
    signedIn: true,
    records: {
      job: [rec('j1', { name: 'Roof' })],
      line: [
        rec('l1', { text: 'Nails', qty: 2, price: '1.50', net: '3.00', unit: 'kg', job: 'j1' }),
        rec('l2', { text: 'Wood', qty: 1, price: '9.00', net: '9.00', unit: 'm', job: 'j1' }),
      ],
    },
  });
const cell = (name: string) => screen.findByRole('textbox', { name });
const last = (src: { writes: string[] }) =>
  JSON.parse(src.writes.at(-1)!.replace(/^(insert \w+|update \w+ \w+) /, '')) as {
    version?: number;
    _parts: { line: Record<string, unknown>[] };
  };

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it('a new record takes its lines with the first save, each typed with Enter', async () => {
  const src = source();
  const user = userEvent.setup();
  render(<App source={src} initialPath="/job/new" />);
  await user.type(await screen.findByLabelText('Name'), 'Shed');
  await user.click(screen.getByRole('button', { name: 'Add row' }));
  for (let n = 1; n <= 5; n++) {
    const text = await cell(`Text ${n}`);
    await waitFor(() => expect(document.activeElement).toBe(text));
    await user.keyboard(`Item ${n}`);
    await user.type(await cell(`Unit ${n}`), 'kg');
    await user.keyboard('{Enter}');
  }
  // The sixth row was opened by the last Enter and has nothing in it.
  await cell('Text 6');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(src.writes).toHaveLength(1));
  const { line } = last(src)._parts;
  expect(line.map((r) => r['text'])).toEqual(['Item 1', 'Item 2', 'Item 3', 'Item 4', 'Item 5']);
  expect(line[0]).toMatchObject({
    qty: 1,
    unit: 'kg',
    id: expect.stringMatching(/^[0-9a-f-]{36}$/),
  });
  // The page of the saved record has them in rows too.
  await screen.findByRole('heading', { name: 'Shed' });
  expect(((await cell('Text 5')) as HTMLInputElement).value).toBe('Item 5');
});

it('changes go with the record: only what was typed, added or taken away', async () => {
  const src = source();
  const user = userEvent.setup();
  render(<App source={src} initialPath="/job/j1" />);
  const price = await cell('Price 1');
  await user.clear(price);
  await user.type(price, '2');
  expect(screen.getByLabelText('Net 1').textContent).toBe('4');
  await user.click(screen.getByRole('button', { name: 'Remove row 2' }));
  await user.click(screen.getByRole('button', { name: 'Add row' }));
  await user.keyboard('Glue');
  await user.type(await cell('Unit 2'), 'l');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(src.writes).toHaveLength(1));
  expect(last(src)).toEqual({
    version: 1,
    _parts: {
      line: [
        { id: 'l1', version: 1, price: '2' },
        { id: expect.any(String), text: 'Glue', qty: 1, unit: 'l' },
        { id: 'l2', version: 1, _delete: true },
      ],
    },
  });
  expect(await screen.findByText('Saved')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open row 1' }).getAttribute('href')).toBe('/line/l1');
});

it('a wrong line says where it is, and nothing is lost', async () => {
  const src = source();
  const user = userEvent.setup();
  render(<App source={src} initialPath="/job/j1" />);
  await cell('Text 1');
  await user.click(screen.getByRole('button', { name: 'Add row' }));
  await user.keyboard('Glue');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  const unit = await cell('Unit 3');
  await waitFor(() => expect(unit.getAttribute('aria-invalid')).toBe('true'));
  expect(document.getElementById(unit.getAttribute('aria-describedby')!)?.textContent).toMatch(
    /needs a value|is required|fill/i,
  );
  expect(((await cell('Text 3')) as HTMLInputElement).value).toBe('Glue');
});

it('cells copied from a sheet go into the rows from the cell on', async () => {
  const src = source();
  render(<App source={src} initialPath="/job/j1" />);
  const at = await cell('Text 2');
  fireEvent.paste(at, {
    clipboardData: { getData: () => 'Oak\t3\t1,250.5\tm\r\nPine\t4\t2.5\tm\r\n' },
  });
  await cell('Text 3');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(src.writes).toHaveLength(1));
  expect(last(src)._parts.line).toEqual([
    { id: 'l2', version: 1, text: 'Oak', qty: 3, price: '1250.5' },
    { id: expect.any(String), text: 'Pine', qty: 4, price: '2.5', unit: 'm' },
  ]);
});

it('Tab at the end makes a row once, and leaves from an empty one', async () => {
  const user = userEvent.setup();
  render(<App source={source()} initialPath="/job/j1" />);
  const unit = await cell('Unit 2');
  unit.focus();
  await user.tab();
  const text = await cell('Text 3');
  await waitFor(() => expect(document.activeElement).toBe(text));
  (await cell('Unit 3')).focus();
  await user.tab();
  expect(screen.queryByRole('textbox', { name: 'Text 4' })).toBeNull();
});

it('asks the rights of the lines: who may only add changes no other', async () => {
  render(<App source={source('adder')} initialPath="/job/j1" />);
  await screen.findByRole('button', { name: 'Add row' });
  expect(screen.queryByRole('textbox', { name: 'Text 1' })).toBeNull();
  expect(screen.getByLabelText('Text 1').textContent).toBe('Nails');
  expect(screen.queryByRole('button', { name: 'Remove row 1' })).toBeNull();
});

it('who may not change the record reads the list as before', async () => {
  render(<App source={source('reader')} initialPath="/job/j1" />);
  const table = await screen.findByRole('table', { name: 'Line' });
  expect(within(table).getByRole('link', { name: 'Nails' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Add row' })).toBeNull();
});

it('a new record has a row ready, which is none until something is typed', async () => {
  const src = source();
  const user = userEvent.setup();
  render(<App source={src} initialPath="/job/new" />);
  await user.type(await screen.findByLabelText('Name'), 'Shed');
  await cell('Text 1');
  expect(screen.queryByRole('button', { name: 'Remove row 1' })).toBeNull();
  await user.type(await cell('Unit 1'), 'kg');
  await user.type(await cell('Text 1'), 'Nails');
  expect(screen.getByRole('button', { name: 'Remove row 1' })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(src.writes).toHaveLength(1));
  expect(last(src)._parts.line).toMatchObject([{ text: 'Nails', unit: 'kg', qty: 1 }]);
});

it('the row that was ready is not saved when nothing was typed', async () => {
  const src = source();
  const user = userEvent.setup();
  render(<App source={src} initialPath="/job/new" />);
  await user.type(await screen.findByLabelText('Name'), 'Shed');
  (await cell('Text 1')).focus();
  await user.keyboard('{Enter}');
  expect(screen.queryByRole('textbox', { name: 'Text 2' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(src.writes).toHaveLength(1));
  expect(src.writes[0]).not.toContain('_parts');
});

it('who only reads sees all the lines, in the order they were made', async () => {
  const src = source('reader');
  src.records['line'] = [7, 6, 5, 4, 3, 2, 1].map((n) =>
    rec(`l${n}`, {
      text: `Item ${n}`,
      unit: 'kg',
      job: 'j1',
      created_at: `2027-01-0${n}T08:00:00Z`,
    }),
  );
  render(<App source={src} initialPath="/job/j1" />);
  const table = await screen.findByRole('table', { name: 'Line' });
  expect(
    within(table)
      .getAllByRole('link')
      .map((a) => a.textContent),
  ).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `Item ${n}`));
});

it('stands in cards on a phone', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(width < 40rem)',
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  render(<App source={source()} initialPath="/job/j1" />);
  const list = await screen.findByRole('list', { name: 'Line' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  expect(within(list).getByRole('textbox', { name: 'Price 2' })).toBeTruthy();
});

it('is the same in text', async () => {
  const o = { lang: 'en' as const, roles: ['clerk'], userId: 'u1' };
  const text = renderForm((await loadFormView(source(), model, 'job', 'j1', o))!);
  expect(text).toContain('-- Line --');
  expect(text).toMatch(/Nails +\| +2 \| +1.5/);
  expect(text).not.toContain('>> Line');
  const fresh = renderForm((await loadFormView(source(), model, 'job', undefined, o))!);
  expect(fresh).toContain('-- Line --\nLine: 0 row(s)');
});
