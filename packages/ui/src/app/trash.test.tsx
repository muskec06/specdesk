// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { SourceError, type DocLike } from '../model/source.js';
import { loadDeleted } from '../model/trash.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderDeleted } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});
beforeEach(() => localStorage.clear());

const items = (n = 3): DocLike[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `i${i + 1}`,
    record_name: `Item ${i + 1}`,
    version: 1,
    item_code: `C-${i + 1}`,
    item_name: `Item ${i + 1}`,
  }));
const source = (roles = ['buyer'], app: Partial<SpecModel['app']> = {}, n = 3) =>
  fakeSource({
    model: { ...model, app: { ...model.app, ...app } },
    roles,
    signedIn: true,
    records: { item: items(n) },
  });
const clash = new SourceError(422, [
  { target: 'item.item_code', code: 'DV023', message: "'C-1' is now used by Item 9" },
]);
const click = (name: string | RegExp, role = 'button') =>
  userEvent.click(screen.getByRole(role, { name }));

it('takes back a delete from the form', async () => {
  const src = source(['buyer'], { keep_deleted: 30 });
  render(<App source={src} initialPath="/item/i1" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  const ask = await screen.findByRole('dialog');
  expect(ask.textContent).toContain('Deleted records can be restored for 30 days.');
  await userEvent.click(within(ask).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText('Item 1 was deleted.')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('link', { name: 'Item 1' })).toBeNull());
  await click('Undo');
  expect(await screen.findByText('Item 1 is back.')).toBeTruthy();
  expect(src.writes).toEqual(['remove item i1 1', 'restore item i1']);
  expect((await screen.findByRole('link', { name: 'Open' })).getAttribute('href')).toBe('/item/i1');
  expect(await screen.findAllByText('C-1')).toBeTruthy();
  // While the record is on its way, the page from before the delete does not show: its version is old.
  const get = src.get.bind(src);
  let answer = () => {};
  const waits = new Promise<void>((done) => (answer = done));
  src.get = (...a) => waits.then(() => get(...a));
  await click('Open', 'link');
  // The notice goes when the user leaves the screen.
  await waitFor(() => expect(screen.queryByText('Item 1 is back.')).toBeNull());
  expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  answer();
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  const again = await screen.findByRole('dialog');
  await userEvent.click(within(again).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText('Item 1 was deleted.')).toBeTruthy();
  expect(src.writes.at(-1)).toBe('remove item i1 2');
});

it('offers Undo after a delete beside a list, and answers where the user is by then', async () => {
  // The example lets nobody delete suppliers.
  const own = structuredClone(model);
  const supplier = own.objects.find((o) => o.name === 'supplier')!;
  supplier.permissions = own.objects.find((o) => o.name === 'item')!.permissions;
  const src = fakeSource({
    model: own,
    roles: ['buyer'],
    signedIn: true,
    records: {
      supplier: [{ id: 's1', record_name: 'Acme', version: 1, supplier_name: 'Acme' }],
    },
  });
  render(<App source={src} initialPath="/supplier/views/browse/s1" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  await userEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }),
  );
  await screen.findByText('Acme was deleted.');
  // The answer comes after the user went on to another screen.
  const real = src.restore!.bind(src);
  let answer: () => void = () => undefined;
  src.restore = async (object, id) => {
    await new Promise<void>((r) => (answer = r));
    return real(object, id);
  };
  await click('Undo');
  await userEvent.click(await screen.findByRole('link', { name: 'Deleted' }));
  await screen.findByRole('heading', { name: 'Deleted: Supplier', level: 1 });
  expect(screen.queryByText('Acme was deleted.')).toBeNull();
  answer();
  expect(await screen.findByText('Acme is back.')).toBeTruthy();
  await click('Open', 'link');
  await waitFor(() => expect(screen.queryByText('Acme is back.')).toBeNull());
});

it('takes back a selection and names what does not come back', async () => {
  const src = source();
  render(<App source={src} initialPath="/item" />);
  await userEvent.click(await screen.findByRole('checkbox', { name: /^Select all/ }));
  await click('Delete selected');
  await userEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }),
  );
  expect(await screen.findByText('3 records were deleted.')).toBeTruthy();
  src.failures.set('i1', clash);
  await click('Undo');
  expect(await screen.findByText('2 records are back. 1 could not be restored.')).toBeTruthy();
  expect(
    screen.getByText(/“C-1” is now used by Item 9\. Change that record first/).textContent,
  ).toMatch(/– Code: “C-1”/);
  await click('Close');
  expect(screen.queryByText(/could not be restored/)).toBeNull();
});

it('lists deleted records for who may delete, and brings one back', async () => {
  const src = source();
  await src.remove('item', 'i1', 1);
  await src.remove('item', 'i2', 1);
  render(<App source={src} initialPath="/item" />);
  await userEvent.click(await screen.findByRole('link', { name: 'Deleted' }));
  expect(await screen.findByRole('heading', { name: 'Deleted: Item', level: 1 })).toBeTruthy();
  const rows = await screen.findAllByRole('listitem');
  expect(rows.map((r) => within(r).getAllByRole('paragraph')[0]!.textContent)).toEqual([
    'Item 2',
    'Item 1',
  ]);
  expect(rows[0]!.textContent).toMatch(/Code: C-2.*Deleted by .+, Dec 23, 2026/);
  src.failures.set('i1', clash);
  await click('Restore Item 1');
  expect(await screen.findByText('Item 1 could not be restored.')).toBeTruthy();
  await click('Restore Item 2');
  expect(await screen.findByText('Item 2 is back.')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Restore Item 2' })).toBeNull());
  expect(screen.getByRole('button', { name: 'Restore Item 1' })).toBeTruthy();
});

it('is not there for others', async () => {
  render(<App source={source(['approver'])} initialPath="/item/_deleted" />);
  await screen.findByRole('link', { name: 'Item 1' });
  expect(screen.queryByRole('link', { name: 'Deleted' })).toBeNull();
});

it('pages and searches; the text form shows the same', async () => {
  const src = source(['buyer'], {}, 60);
  for (const r of items(60)) await src.remove('item', r.id, 1);
  const load = (query: string, lang: 'en' | 'tr' = 'en') =>
    loadDeleted(src, model, 'item', query, { lang, roles: ['buyer'] });
  const second = await load('offset=50');
  expect([second.rows.length, second.total, second.offset]).toEqual([10, 60, 50]);
  expect(src.calls.at(-1)).toBe('item/_deleted?sort=-updated_at&limit=50&offset=50');
  const text = renderDeleted(await load('q=C-60', 'tr'));
  expect(text.split('\n').slice(0, 2)).toEqual([
    '[deleted] Silinenler: Malzeme · 1',
    'Silinen kayıtlar geri getirilebilir.',
  ]);
  expect(text).toContain('Item 60');
  expect(renderDeleted(await load('q=nothing'))).toContain('(No rows match');
  render(<App source={src} initialPath="/item/_deleted" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Next page' }));
  expect(await screen.findByRole('button', { name: 'Restore Item 1' })).toBeTruthy();
});
