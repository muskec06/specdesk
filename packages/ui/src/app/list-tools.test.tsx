// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel, type ViewDef } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SourceError, type DocLike } from '../model/source.js';
import { loadListView } from '../model/list-view.js';
import { fakeSource, withoutViews, type FakeSource } from '../testing/fake-source.js';
import { renderList } from '../text/render.js';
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
  ['Bolt', 'Nut', 'Washer'].map((n, k) => ({
    id: `i${k + 1}`,
    record_name: `ITM-0000${k + 1}`,
    version: 1,
    item_code: n.toUpperCase(),
    item_name: n,
    unit: 'pcs',
    active: true,
  }));

function setup(path: string, roles = ['buyer']): FakeSource {
  const source = fakeSource({ model, roles, signedIn: true, records: { item: items() } });
  render(<App source={source} initialPath={path} />);
  return source;
}

const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
const select = (name: string) =>
  userEvent.click(screen.getByRole('checkbox', { name: `Select ${name}` }));

describe('saved filters', () => {
  it('saves the current query, applies it and deletes it', async () => {
    const source = setup('/item?unit=kg&offset=0');
    await screen.findByText(/No rows match/);
    expect(screen.queryByRole('combobox', { name: 'Saved filters' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save filter' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Filter name' }), 'Bulk goods');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Share with everyone' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const picker = await screen.findByRole('combobox', { name: 'Saved filters' });
    expect(source.saved).toEqual([
      expect.objectContaining({ name: 'Bulk goods', query: 'unit=kg', shared: true }),
    ]);
    // Active filter: no save button, the picker shows it.
    expect((picker as HTMLSelectElement).selectedOptions[0]!.textContent).toBe(
      'Bulk goods · shared',
    );
    expect(screen.queryByRole('button', { name: 'Save filter' })).toBeNull();

    await userEvent.selectOptions(picker, '');
    await waitFor(() => expect(rows()).toHaveLength(3));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Saved filters' }), [
      'Bulk goods · shared',
    ]);
    await waitFor(() => expect(source.calls.at(-1)).toBe('item?unit=kg'));
    await userEvent.click(screen.getByRole('button', { name: 'Delete saved filter Bulk goods' }));
    await waitFor(() =>
      expect(screen.queryByRole('combobox', { name: 'Saved filters' })).toBeNull(),
    );
    expect(source.saved).toEqual([]);
  });

  it('lists saved filters in the text render and applies shared ones', async () => {
    const source = setup('/item?active=true');
    source.saved.push(
      { id: 'a', object: 'item', name: 'Active', query: 'active=true', shared: false, mine: true },
      { id: 'b', object: 'item', name: 'Team', query: 'unit=h', shared: true, mine: false },
    );
    await screen.findByRole('table');
    const vm = await loadListView(source, model, 'item', 'active=true', {
      lang: 'en',
      roles: ['buyer'],
    });
    expect(renderList(vm).split('\n')[0]).toBe(
      '[list item] 3 of 3 · filter active=true · saved Active (active), Team (shared)',
    );
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Saved filters' }), [
      'Team · shared',
    ]);
    await waitFor(() => expect(source.calls.at(-1)).toBe('item?unit=h'));
    expect(screen.queryByRole('button', { name: 'Save filter' })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: /Remove filter/ }));
    await waitFor(() => expect(source.calls.at(-1)).toBe('item?'));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Saved filters' }), [
      'Active',
    ]);
    await waitFor(() => expect(source.calls.at(-1)).toBe('item?active=true'));
    expect(screen.getByRole('button', { name: 'Delete saved filter Active' })).toBeTruthy();
  });

  it('refuses a taken name', async () => {
    const source = setup('/item?active=true&unit=pcs');
    source.saved.push({
      id: 'a',
      object: 'item',
      name: 'Active',
      query: 'active=true',
      shared: false,
      mine: true,
    });
    await screen.findByRole('table');
    await userEvent.click(await screen.findByRole('button', { name: 'Save filter' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Filter name' }), 'Active');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'There is one called “Active” already.',
    );
  });

  it('does not offer sharing without create permission', async () => {
    setup('/item?unit=kg', ['approver']);
    await screen.findByText(/No rows match/);
    await userEvent.click(screen.getByRole('button', { name: 'Save filter' }));
    expect(screen.queryByRole('checkbox', { name: 'Share with everyone' })).toBeNull();
  });
});

describe('printing the chosen records (faz-32/05)', () => {
  it('asks for the sheet and its first free place, and saves one PDF', async () => {
    const sheet = { columns: 2, rows: 3, margin: [0, 0], gap: [0, 0] };
    const label = { object: 'item', name: 'shelf', type: 'print', label: { en: 'Shelf' } };
    const empty = { header: [], sections: [], tables: [], totals: [] };
    const source = fakeSource({
      model: { ...model, views: [{ ...label, ...empty, sheet } as unknown as ViewDef] },
      roles: ['buyer'],
      signedIn: true,
      records: { item: items() },
    });
    const asked: unknown[] = [];
    source.printMany = (...a) => {
      asked.push(a);
      return asked.length > 1
        ? Promise.resolve(new Blob(['%PDF-']))
        : Promise.reject(
            new SourceError(404, [{ target: 'item', code: 'DA003', message: 'record not found' }]),
          );
    };
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    render(<App source={source} initialPath="/item" />);
    await waitFor(() => expect(rows()).toHaveLength(3));
    await select('Bolt');
    await select('Washer');
    await userEvent.click(await screen.findByRole('button', { name: 'Print' }));
    const box = await screen.findByRole('dialog', { name: 'Print 2 records' });
    expect(within(box).getAllByRole('button', { name: /^Place/ })).toHaveLength(6);
    await userEvent.click(within(box).getByRole('button', { name: 'Place 4' }));
    expect(within(box).getByText('First free place: 4')).toBeTruthy();
    const go = within(box).getByRole('button', { name: 'Download PDF' });
    await userEvent.click(go);
    expect(await within(box).findByRole('alert')).toBeTruthy();
    await userEvent.click(go);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(asked[1]).toEqual([
      'item',
      ['i1', 'i3'],
      { view: 'shelf', lang: 'en', paper: 'A4', first: 4 },
    ]);
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
  });

  it('asks for ZPL where the label printer is chosen (D-341)', async () => {
    const roll = { object: 'item', name: 'roll', type: 'print', paper: { width: 62, height: 29 } };
    const empty = { header: [], sections: [], tables: [], totals: [] };
    const source = fakeSource({
      model: { ...model, views: [{ ...roll, ...empty } as unknown as ViewDef] },
      roles: ['buyer'],
      signedIn: true,
      records: { item: items() },
    });
    const asked: unknown[] = [];
    source.printMany = (...a) => {
      asked.push(a[2]);
      return Promise.resolve(new Blob(['^XA']));
    };
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    render(<App source={source} initialPath="/item" />);
    await waitFor(() => expect(rows()).toHaveLength(3));
    await select('Bolt');
    await userEvent.click(await screen.findByRole('button', { name: 'Print' }));
    const box = await screen.findByRole('dialog', { name: 'Print 1 record' });
    await userEvent.selectOptions(within(box).getByRole('combobox', { name: 'File' }), '203');
    await userEvent.click(within(box).getByRole('button', { name: 'Download ZPL' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(asked).toEqual([{ view: 'roll', lang: 'en', paper: 'A4', zpl: 203 }]);
    localStorage.removeItem('specdesk.label-output');
  });
});

describe('bulk actions', () => {
  it('sets a field on the selected rows and reports failed rows', async () => {
    const source = setup('/item');
    await waitFor(() => expect(rows()).toHaveLength(3));
    source.failures.set(
      'i2',
      new SourceError(409, [
        { target: 'version', code: 'DA004', message: 'the record was changed by someone else' },
      ]),
    );
    await select('Bolt');
    await select('Nut');
    const bar = await screen.findByRole('toolbar', { name: 'Selected rows' });
    expect(within(bar).getByText('2 selected')).toBeTruthy();
    await userEvent.selectOptions(within(bar).getByRole('combobox', { name: 'Set field…' }), [
      'Unit',
    ]);
    await userEvent.selectOptions(within(bar).getByRole('combobox', { name: 'New value' }), [
      'Kilogram',
    ]);
    await userEvent.click(within(bar).getByRole('button', { name: 'Apply' }));
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('1 done, 1 failed');
    expect(within(status).getByRole('listitem').textContent).toBe(
      'Nut: Somebody changed this meanwhile. Reload the page and try again.',
    );
    expect(source.writes.filter((w) => w.startsWith('update'))).toEqual([
      'update item i1 {"unit":"kg","version":1}',
      'update item i2 {"unit":"kg","version":1}',
    ]);
    expect(source.records['item']!.find((r) => r.id === 'i1')!['unit']).toBe('kg');
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('deletes the selected rows after confirming', async () => {
    const source = setup('/item');
    await waitFor(() => expect(rows()).toHaveLength(3));
    await select('Bolt');
    await select('Washer');
    await userEvent.click(screen.getByRole('button', { name: 'Delete selected' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete 2 records?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('2 records were deleted.')).toBeTruthy();
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(source.writes).toEqual(['remove item i1 1', 'remove item i3 1']);
  });

  it('offers only what the roles allow', async () => {
    setup('/item', ['approver']);
    await waitFor(() => expect(rows()).toHaveLength(3));
    await select('Bolt');
    const bar = await screen.findByRole('toolbar', { name: 'Selected rows' });
    expect(within(bar).queryByRole('button', { name: 'Delete selected' })).toBeNull();
    expect(within(bar).queryByRole('combobox', { name: 'Set field…' })).toBeNull();
  });

  it('runs a workflow transition on the selected rows and shows state badges', async () => {
    const po = (id: string, status: string): DocLike => ({
      id,
      record_name: id.toUpperCase(),
      version: 1,
      status,
      order_date: '2026-01-05',
    });
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      records: { purchase_order: [po('po1', 'draft'), po('po2', 'sent')], supplier: [] },
    });
    render(<App source={source} initialPath="/purchase_order" />);
    await waitFor(() => expect(rows()).toHaveLength(2));
    const draft = within(rows()[0]!).getByText('Draft');
    expect(draft.className).toContain('text-muted');
    expect(within(rows()[1]!).getByText('Sent to supplier').className).toContain('text-accent');
    source.failures.set(
      'po2',
      new SourceError(422, [
        {
          target: 'purchase_order.status',
          code: 'DV015',
          message: "'submit' runs from draft, not sent",
        },
      ]),
    );
    await select('PO1');
    await select('PO2');
    const bar = await screen.findByRole('toolbar', { name: 'Selected rows' });
    await userEvent.selectOptions(within(bar).getByRole('combobox', { name: 'Run transition' }), [
      'Submit for approval',
    ]);
    await userEvent.click(within(bar).getByRole('button', { name: 'Run' }));
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('1 done, 1 failed');
    expect(within(status).getByRole('listitem').textContent).toBe(
      'PO2: Not possible while Status is Sent to supplier.',
    );
    expect(source.writes).toEqual([
      'transition purchase_order po1 submit 1',
      'transition purchase_order po2 submit 1',
    ]);
  });
});
