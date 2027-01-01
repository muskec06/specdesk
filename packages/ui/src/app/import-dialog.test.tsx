// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DocLike } from '../model/source.js';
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

const items = (): DocLike[] => [
  { id: 'i1', record_name: 'ITM-00001', version: 1, item_code: 'BOLT', item_name: 'Bolt' },
];

function setup(roles = ['buyer']): FakeSource {
  const source = fakeSource({ model, roles, signedIn: true, records: { item: items() } });
  render(<App source={source} initialPath="/item" />);
  return source;
}

const csv = (text: string, name = 'items.csv') => new File([text], name, { type: 'text/csv' });

async function open() {
  await userEvent.click(await screen.findByRole('button', { name: 'Import' }));
  // Its script loads with the first click.
  return screen.findByRole('dialog', { name: 'Import into Item' });
}

describe('import dialog', () => {
  it('is offered only to roles that can create', async () => {
    setup(['requester']);
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
  });

  it('shows the column mapping and located problems; Import stays off', async () => {
    const source = setup();
    const dialog = await open();
    await userEvent.upload(
      within(dialog).getByLabelText('Excel or CSV file'),
      csv('Code,Name,Colour,Last price\nNUT,Nut,red,3\n,Washer,blue,1\n'),
    );
    const map = await within(dialog).findByRole('table', { name: 'Field' });
    const chosen = within(map)
      .getAllByRole('combobox')
      .map((c) => (c as HTMLSelectElement).selectedOptions[0]!.textContent);
    expect(chosen).toEqual(['Code', 'Name', 'not in this object', 'Last price']);
    expect(within(map).getAllByText('skipped (not writable)')).toHaveLength(1);
    const alert = within(dialog).getByRole('alert');
    expect(alert.textContent).toContain('2 problems; nothing will be written');
    expect(alert.textContent).toContain(
      'Line 1 · Colour · The column “Colour” does not belong here.',
    );
    expect(alert.textContent).toContain('Line 3 · Code · Please fill this in.');
    expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Import' }).disabled).toBe(
      true,
    );
    expect(source.writes).toEqual(['import item dry']);
  });

  it('says what a column that is not taken would have said', async () => {
    const source = setup();
    const plain = source.importFile!.bind(source);
    source.importFile = async (...args) => ({
      ...(await plain(...args)),
      differs: [{ field: 'last_price', rows: 4, first: [{ line: 2, file: '3', record: '' }] }],
    });
    const dialog = within(await open());
    await userEvent.upload(
      dialog.getByLabelText('Excel or CSV file'),
      csv('Code,Name,Last price\nNUT,Nut,3\n'),
    );
    await dialog.findByText('These columns are not taken, and the records get something else:');
    expect(dialog.getByText('Last price (4): line 2 says 3, the record —')).toBeDefined();
  });

  it('takes the state from the file when an admin says so, for new records only', async () => {
    const source = setup();
    const dialog = within(await open());
    await userEvent.upload(
      dialog.getByLabelText('Excel or CSV file'),
      csv('Code,Name,Last price\nNUT,Nut,3\n'),
    );
    const box = await dialog.findByRole('checkbox', { name: /Take the state/ });
    expect(dialog.getByText('skipped (not writable)')).toBeDefined();
    await userEvent.click(box);
    await waitFor(() => expect(dialog.queryByText('skipped (not writable)')).toBeNull());
    expect(source.writes.at(-1)).toBe('import item dry under way');
    await userEvent.selectOptions(dialog.getByRole('combobox', { name: /records/i }), 'item_code');
    await waitFor(() => expect(source.writes.at(-1)).toBe('import item dry by item_code'));
    expect(dialog.queryByRole('checkbox', { name: /Take the state/ })).toBeNull();
  });

  it('imports after a clean dry run, upserting by a unique field, and reloads the list', async () => {
    const source = setup();
    const dialog = await open();
    await userEvent.selectOptions(
      within(dialog).getByRole('combobox', { name: 'Existing records' }),
      'item_code',
    );
    await userEvent.upload(
      within(dialog).getByLabelText('Excel or CSV file'),
      csv('item_code,item_name\nBOLT,Hex bolt\nNUT,Nut\n'),
    );
    expect((await within(dialog).findByRole('status')).textContent).toBe(
      '2 rows ready: 1 to add, 1 to update',
    );
    const run = within(dialog).getByRole('button', { name: 'Import' });
    expect((run as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(run);
    await within(dialog).findByText('Imported: 1 added, 1 updated');
    expect(source.writes).toEqual(['import item dry by item_code', 'import item by item_code']);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    const table = screen.getByRole('table');
    await waitFor(() => expect(within(table).getByText('Hex bolt')).toBeTruthy());
    expect(within(table).getByText('Nut')).toBeTruthy();
  });

  it('takes close names over, asks for the rest, and knows them the next time', async () => {
    const source = setup();
    let dialog = await open();
    const file = csv('item_code,item_name (long),Colour,unit\nNUT,Nut,red,box of ten\n');
    await userEvent.upload(within(dialog).getByLabelText('Excel or CSV file'), file);
    const field = (name: string) =>
      within(dialog).findByRole<HTMLSelectElement>('combobox', { name: `Field of ${name}` });
    expect((await field('item_name (long)')).value).toBe('item_name');
    expect((await field('Colour')).getAttribute('aria-invalid')).toBe('true');
    await userEvent.selectOptions(await field('Colour'), 'Leave out');
    const value = await within(dialog).findByRole('combobox', { name: 'Unit: box of ten' });
    await userEvent.selectOptions(value, 'Pieces');
    expect((await within(dialog).findByRole('status')).textContent).toContain('1 row ready');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    await within(dialog).findByText('Imported: 1 added, 0 updated');
    const list = await source.list('item', '');
    expect(list.rows.find((d) => d['item_code'] === 'NUT')).toMatchObject({
      item_name: 'Nut',
      unit: 'pcs',
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    dialog = await open();
    await userEvent.upload(within(dialog).getByLabelText('Excel or CSV file'), file);
    expect((await within(dialog).findByRole('status')).textContent).toContain('1 row ready');
    // What was chosen can be changed again.
    expect((await field('Colour')).value).toBe('-');
    expect(within(dialog).getByRole('combobox', { name: 'Unit: box of ten' })).toBeTruthy();
  });

  it('shows the answer to the last choice, not a late one to an earlier choice', async () => {
    const source = setup();
    const dialog = await open();
    await userEvent.upload(
      within(dialog).getByLabelText('Excel or CSV file'),
      csv('item_code,Colour,item_name\nNUT,red,Nut\n'),
    );
    const colour = await within(dialog).findByRole('combobox', { name: 'Field of Colour' });
    const ask = source.importFile!.bind(source);
    let late = () => {};
    source.importFile = async (...a) => {
      const r = await ask(...a);
      if (a[2].columns?.['Colour']) await new Promise<void>((done) => (late = done));
      return r;
    };
    await userEvent.selectOptions(colour, 'Unit');
    await userEvent.selectOptions(colour, 'Leave out');
    await within(dialog).findByText(/1 row ready/);
    late();
    await new Promise((r) => setTimeout(r, 20));
    expect(within(dialog).getByText(/1 row ready/)).toBeTruthy();
  });

  it('says how many records are as in the file already (faz-37/03)', async () => {
    const source = setup();
    const dialog = await open();
    const ask = source.importFile!.bind(source);
    source.importFile = async (...a) => ({ ...(await ask(...a)), unchanged: 2 });
    await userEvent.upload(
      within(dialog).getByLabelText('Excel or CSV file'),
      csv('item_code,item_name,unit\nNUT,Nut,pcs\n'),
    );
    expect((await within(dialog).findByRole('status')).textContent).toMatch(
      /1 row ready.*; 2 are already as in the file$/,
    );
  });

  it('lists earlier imports and takes one back, or names what is in the way', async () => {
    const source = setup();
    const one = (id: string, file: string) => ({
      id,
      file,
      inserted: 1,
      updated: 0,
      at: '2026-12-24T10:00:00.000Z',
      by: { id: 'u1', name: 'Ada' },
      undone_at: null,
      undone_by: null,
    });
    source.importEntries['item'] = [one('m1', 'march.csv'), one('m2', 'april.csv')];
    source.undoAnswer = {
      ok: false,
      deleted: 0,
      reset: 0,
      problems: [{ id: 'i1', title: 'Bolt', code: 'DA021', message: 'was changed' }],
    };
    const dialog = await open();
    const back = async () => {
      await userEvent.click(
        await within(dialog).findByRole('button', { name: 'Take back march.csv' }),
      );
      const ask = within(dialog).getByRole('group', { name: 'Take back march.csv?' });
      await userEvent.click(within(ask).getByRole('button', { name: 'Take back' }));
    };
    await back();
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toContain('Bolt · changed after the import');
    expect(within(alert).getByRole('link', { name: 'Bolt' }).getAttribute('href')).toBe('/item/i1');
    source.undoAnswer = undefined;
    await back();
    await within(dialog).findByText('Taken back: 1 deleted, 0 as before');
    await within(dialog).findByText(/^Taken back by Test/);
    expect(within(dialog).queryByRole('button', { name: 'Take back march.csv' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Take back april.csv' })).toBeTruthy();
    expect(source.writes).toEqual(['undo import item m1', 'undo import item m1']);
  });

  it('speaks Turkish', async () => {
    localStorage.setItem('specdesk.prefs', JSON.stringify({ lang: 'tr' }));
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'İçe aktar' }));
    const dialog = screen.getByRole('dialog', { name: 'Malzeme içine aktar' });
    expect(within(dialog).getByRole('option', { name: 'Kod eşleşirse güncelle' })).toBeTruthy();
  });
});
