// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SourceError, type DocLike } from '../model/source.js';
import { fakeSource, withoutViews, type FakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  model = withoutViews(
    (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing'))).model!,
  );
});

beforeEach(() => {
  localStorage.clear();
});

const items = (): DocLike[] =>
  ['Bolt', 'Nut'].map((n, k) => ({
    id: `i${k + 1}`,
    record_name: `ITM-0000${k + 1}`,
    version: 1,
    item_code: n.toUpperCase(),
    item_name: n,
    unit: 'pcs',
    active: true,
  }));

function setup(path = '/item'): FakeSource {
  const source = fakeSource({
    model,
    roles: ['buyer'],
    signedIn: true,
    records: { item: items() },
  });
  render(<App source={source} initialPath={path} />);
  return source;
}

// hidden: the open dialog hides the table from the accessibility tree.
const table = () => screen.getByRole('table', { hidden: true });
const headers = () =>
  within(table())
    .getAllByRole('columnheader', { hidden: true })
    .slice(1)
    .map((h) => h.textContent?.replace(/[↑↓]/g, '').trim());

async function openChooser() {
  await userEvent.click(await screen.findByRole('button', { name: 'Columns' }));
  return screen.findByRole('dialog', { name: 'Columns and density' });
}

describe('column chooser', () => {
  it('hides, shows and reorders columns, then saves them as a view', async () => {
    const source = setup();
    await screen.findByRole('table');
    const first = headers();
    expect(first).toContain('Unit');
    const dialog = await openChooser();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Unit' }));
    await waitFor(() => expect(headers()).not.toContain('Unit'));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Description' }));
    await waitFor(() => expect(headers().at(-1)).toBe('Description'));
    // Alt+Up on a row moves the column one place earlier.
    const row = within(dialog).getByRole('checkbox', { name: 'Description' }).closest('li')!;
    fireEvent.keyDown(row, { key: 'ArrowUp', altKey: true });
    await waitFor(() => expect(headers().at(-2)).toBe('Description'));
    await userEvent.click(within(dialog).getByRole('button', { name: `Move ${first[0]} down` }));
    await waitFor(() => expect(headers()[1]).toBe(first[0]));
    await userEvent.selectOptions(within(dialog).getByRole('combobox'), 'compact');
    await waitFor(() => expect(table().getAttribute('data-density')).toBe('compact'));
    await userEvent.keyboard('{Escape}');

    await userEvent.click(screen.getByRole('button', { name: 'Save as view' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Filter name' }), 'Mine');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('combobox', { name: 'Saved filters' });
    const saved = source.saved[0]!;
    expect(saved.columns?.map((c) => c.field)).not.toContain('unit');
    expect(saved.columns?.at(-2)?.field).toBe('description');
    expect(saved.density).toBe('compact');
  });

  it('resizes a column from its header edge and resets the draft', async () => {
    setup();
    await screen.findByRole('table');
    const handle = screen.getByRole('separator', { name: 'Resize column Name' });
    handle.focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    const th = handle.closest('th')!;
    // jsdom measures 0: the first step lands on the 40px floor.
    expect(th.style.width).toBe('56px');
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(th.style.width).toBe(''));
  });
});

describe('view actions', () => {
  it('updates an own view, makes it the default and clears it', async () => {
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      records: { item: items() },
    });
    source.saved.push({
      id: 'v1',
      object: 'item',
      name: 'Mine',
      query: 'unit=pcs',
      shared: false,
      mine: true,
      default: false,
      columns: [{ field: 'item_name' }],
      dropped: ['gone'],
    });
    render(<App source={source} initialPath="/item?unit=pcs" />);
    await screen.findByRole('table');
    expect(headers()).toEqual(['Name']);
    await screen.findByText('View Mine lost columns no longer in the app: gone');
    const dialog = await openChooser();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Code' }));
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Update Mine' }));
    await waitFor(() =>
      expect(source.writes).toContain(
        'updateFilter v1 {"columns":[{"field":"item_name"},{"field":"item_code"}]}',
      ),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Make default' }));
    await waitFor(() => expect(source.writes).toContain('setDefaultFilter v1'));
    await userEvent.click(await screen.findByRole('button', { name: 'Clear default' }));
    await waitFor(() => expect(source.writes).toContain('clearDefaultFilter item'));
    await screen.findByRole('button', { name: 'Make default' });
  });

  it('opens a view whose condition has gone, says so and saves it without', async () => {
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      records: { item: items() },
    });
    source.saved.push({
      id: 'v1',
      object: 'item',
      name: 'Mine',
      query: 'colour=red&unit=pcs',
      shared: false,
      mine: true,
      default: false,
      fits: 'unit=pcs',
      gone: ['colour=red'],
    });
    const list = source.list.bind(source);
    source.list = (object, query) =>
      query?.includes('colour')
        ? Promise.reject(
            new SourceError(400, [
              { target: 'colour', code: 'QL001', message: "unknown field 'colour'" },
            ]),
          )
        : list(object, query);
    render(<App source={source} initialPath="/item?colour=red&unit=pcs" />);
    await screen.findByRole('table');
    await screen.findByText(/View Mine shows more than before.*colour=red/);
    // No filter of the bar: nothing there can go on from it.
    expect(screen.queryByText(/colour =/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save it without' }));
    await waitFor(() => expect(source.writes).toContain('updateFilter v1 {"query":"unit=pcs"}'));
  });
});
