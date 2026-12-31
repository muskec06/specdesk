// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DocLike } from '../model/source.js';
import { fakeSource, withoutViews } from '../testing/fake-source.js';
import { fakeUser } from '../testing/fake-parts.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  model = withoutViews(
    (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing'))).model!,
  );
});

const bolt = (extra: Record<string, unknown> = {}): DocLike => ({
  id: 'i1',
  record_name: 'i1',
  version: 1,
  created_by: fakeUser.id,
  item_code: 'B-10',
  item_name: 'Bolt M10',
  unit: 'pcs',
  active: true,
  ...extra,
});

function setup(path: string, roles = ['buyer'], item = bolt()) {
  const source = fakeSource({
    model,
    roles,
    signedIn: true,
    records: { item: [item], supplier: [] },
  });
  render(<App source={source} initialPath={path} />);
  return source;
}

const imageGroup = async () => screen.findByRole('group', { name: 'Image' });
const png = (name = 'bolt.png', size = 10) =>
  new File([new Uint8Array(size)], name, { type: 'image/png' });

describe('attachment field on the form', () => {
  it('uploads, previews, replaces and removes an image', async () => {
    const source = setup('/item/i1');
    const group = await imageGroup();
    expect(within(group).getByText('No file.')).toBeTruthy();
    await userEvent.upload(screen.getByTestId('file-image'), png());
    expect(await within(group).findByText('bolt.png uploaded.')).toBeTruthy();
    expect(within(group).getByRole('link', { name: 'bolt.png' }).getAttribute('href')).toBe(
      '/files/item/i1/image',
    );
    expect(within(group).getByRole('img', { name: 'Preview of bolt.png' })).toBeTruthy();
    expect(within(group).getByText('10 B')).toBeTruthy();

    await userEvent.upload(screen.getByTestId('file-image'), png('new.png'));
    expect(await within(group).findByRole('link', { name: 'new.png' })).toBeTruthy();
    expect(within(group).queryByRole('link', { name: 'bolt.png' })).toBeNull();
    expect(source.records['item']![0]!.version).toBe(3);

    await userEvent.click(within(group).getByRole('button', { name: 'Remove new.png' }));
    expect(await within(group).findByText('new.png removed.')).toBeTruthy();
    expect(source.writes.filter((w) => !w.startsWith('insert'))).toEqual([
      'upload item i1 image bolt.png',
      'upload item i1 image new.png',
      'unfile item i1 image',
    ]);
  });

  it('keeps edits made before an upload and saves them on the new version', async () => {
    const source = setup('/item/i1');
    const name = await screen.findByLabelText<HTMLInputElement>('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Bolt M12');
    await userEvent.upload(screen.getByTestId('file-image'), png());
    await within(await imageGroup()).findByText('bolt.png uploaded.');
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Bolt M12');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(source.records['item']![0]!['item_name']).toBe('Bolt M12'));
    expect(source.writes.at(-1)).toBe('update item i1 {"version":2,"item_name":"Bolt M12"}');
  });

  it('checks type and size before uploading', async () => {
    const source = setup('/item/i1');
    const group = await imageGroup();
    const input = screen.getByTestId<HTMLInputElement>('file-image');
    expect(input.accept).toBe('image/png,image/jpeg');
    await userEvent.upload(input, new File(['x'], 'notes.txt', { type: 'text/plain' }), {
      applyAccept: false,
    });
    expect(
      await within(group).findByText('notes.txt is not accepted (allowed: image/png, image/jpeg).'),
    ).toBeTruthy();
    await userEvent.upload(input, png('huge.png', 2 * 1024 * 1024 + 1));
    expect(await within(group).findByText('huge.png is 2 MB; the limit is 2 MB.')).toBeTruthy();
    expect(source.writes).toEqual([]);
  });

  it('shows files without controls to read-only users and asks to save new records first', async () => {
    const ref = { id: 'f1', name: 'bolt.png', size: 2048, type: 'image/png' };
    setup('/item/i1', ['approver'], bolt({ image: ref }));
    const group = await imageGroup();
    expect(within(group).getByRole('link', { name: 'bolt.png' })).toBeTruthy();
    expect(within(group).queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('file-image')).toBeNull();
  });

  it('asks to save a new record before adding files', async () => {
    setup('/item/new');
    const group = await imageGroup();
    expect(within(group).getByText('Save the record to add files.')).toBeTruthy();
    expect(screen.queryByTestId('file-image')).toBeNull();
  });

  it('appends to a multiple field and removes one file', async () => {
    const source = fakeSource({
      model,
      roles: ['requester'],
      signedIn: true,
      records: {
        purchase_request: [
          {
            id: 'r1',
            record_name: 'PR-1',
            version: 1,
            created_by: fakeUser.id,
            subject: 'Files',
            status: 'draft',
            lines: [],
          },
        ],
        item: [],
      },
    });
    render(<App source={source} initialPath="/purchase_request/r1" />);
    const group = await screen.findByRole('group', { name: 'Attachments' });
    const input = screen.getByTestId<HTMLInputElement>('file-attachments');
    expect(input.multiple).toBe(true);
    await userEvent.upload(input, [
      new File(['a'], 'a.pdf', { type: 'application/pdf' }),
      new File(['bb'], 'b.txt', { type: 'text/plain' }),
    ]);
    expect(await within(group).findByRole('link', { name: 'b.txt' })).toBeTruthy();
    const a = within(group).getByRole('link', { name: 'a.pdf' });
    expect(a.getAttribute('href')).toMatch(/^\/files\/purchase_request\/r1\/attachments\/file\d+$/);
    await userEvent.click(within(group).getByRole('button', { name: 'Remove a.pdf' }));
    await waitFor(() => expect(within(group).queryByRole('link', { name: 'a.pdf' })).toBeNull());
    expect(within(group).getByRole('link', { name: 'b.txt' })).toBeTruthy();
  });

  it('shows a picture on kanban cards', async () => {
    const full = (
      await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing'))
    ).model!;
    // The example board shows no picture: put the image on its cards for this test.
    for (const v of full.views ?? [])
      if (v.object === 'item' && v.name === 'by_unit' && v.type === 'kanban')
        v.card = [...(v.card ?? []), 'image'];
    const ref = { id: 'f1', name: 'bolt.png', size: 2048, type: 'image/png' };
    const source = fakeSource({
      model: full,
      roles: ['buyer'],
      signedIn: true,
      records: { item: [bolt({ image: ref })], supplier: [] },
    });
    render(<App source={source} initialPath="/item/views/by_unit" />);
    const img = await screen.findByRole('img', { name: 'Preview of bolt.png' });
    expect(img.getAttribute('src')).toBe('/files/item/i1/image?small=f1');
  });
});
