// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PersonalSource } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  await import('./personal.js');
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});
beforeEach(() => {
  localStorage.clear();
});

const hit = (id: string, title: string, deleted = false) => ({
  object: 'supplier',
  id,
  title,
  record_name: id,
  deleted,
  in: ['record' as const, 'history' as const],
});

const PLAN = {
  records: 1,
  fields: 2,
  history: 0,
  comments: 1,
  messages: 0,
  notices: 0,
  proposals: 0,
  files: 0,
  kept: [{ object: 'supplier', field: 'name' }],
};

describe('personal data (faz-26/03a)', () => {
  it('finds somebody, lets the admin pick and saves a file', async () => {
    const personal = {
      fields: vi.fn<PersonalSource['fields']>(async () => [
        { object: 'supplier', fields: [{ field: 'name' }] },
      ]),
      find: vi.fn<PersonalSource['find']>(async (q) => ({
        records: q === 'jonas' ? [hit('s1', 'Jonas Weber'), hit('s2', 'Jonas Old', true)] : [],
        more: false,
        accounts: [],
      })),
      takeOut: vi.fn<PersonalSource['takeOut']>(async () => ({ records: [] })),
      erase: vi.fn<PersonalSource['erase']>(async () => PLAN),
    };
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(
      <App
        source={fakeSource({ model, roles: ['admin'], signedIn: true, people: [], personal })}
        initialPath="/admin/personal"
      />,
    );
    expect(await screen.findByText(/^Searched fields: Supplier \(.*[Nn]ame\)$/)).toBeTruthy();
    const box = screen.getByLabelText('Name, email address or phone');
    await userEvent.type(box, 'jo{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('at least 3 letters');
    expect(personal.find).not.toHaveBeenCalled();
    await userEvent.type(box, 'nas{Enter}');
    expect(await screen.findByRole('link', { name: 'Jonas Weber' })).toBeTruthy();
    // A deleted record has no page.
    expect(screen.queryByRole('link', { name: 'Jonas Old' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Take out 0' })).toHaveProperty('disabled', true);
    await userEvent.click(screen.getByRole('checkbox', { name: 'All' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Jonas Old' }));
    await userEvent.click(screen.getByRole('button', { name: 'Take out 1' }));
    expect((await screen.findByRole('status')).textContent).toContain('The file was saved.');
    expect(personal.takeOut).toHaveBeenCalledWith('jonas', [{ object: 'supplier', id: 's1' }]);
    expect(click).toHaveBeenCalledOnce();
    click.mockRestore();
    await userEvent.clear(box);
    await userEvent.type(box, 'nobody{Enter}');
    expect(await screen.findByText('Nothing found.')).toBeTruthy();
  });

  it('tells what goes and erases only after the words were typed again', async () => {
    let gone = false;
    const personal: PersonalSource = {
      fields: async () => [],
      find: async () => ({
        records: gone ? [] : [hit('s1', 'Jonas Weber')],
        more: false,
        accounts: [],
      }),
      takeOut: async () => ({}),
      erase: vi.fn<PersonalSource['erase']>(async (_q, _r, again) => {
        gone = again !== undefined;
        return PLAN;
      }),
    };
    render(
      <App
        source={fakeSource({ model, roles: ['admin'], signedIn: true, people: [], personal })}
        initialPath="/admin/personal"
      />,
    );
    await userEvent.type(
      await screen.findByLabelText('Name, email address or phone'),
      'jonas{Enter}',
    );
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Jonas Weber' }));
    await userEvent.click(screen.getByRole('button', { name: 'Erase 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Erase this person from 1 record?' });
    const ref = [{ object: 'supplier', id: 's1' }];
    expect(personal.erase).toHaveBeenCalledWith('jonas', ref);
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((x) => x.textContent),
    ).toEqual(['2 values in 1 record', '1 comment']);
    expect(dialog.textContent).toContain('Required links stay as well');
    const go = within(dialog).getByRole('button', { name: 'Erase for good' });
    const box = within(dialog).getByLabelText('Type “jonas” to confirm');
    await userEvent.type(box, 'jona{Enter}');
    expect(go).toHaveProperty('disabled', true);
    expect(personal.erase).toHaveBeenCalledTimes(1);
    await userEvent.type(box, 's');
    await userEvent.click(go);
    expect((await screen.findByRole('status')).textContent).toContain('Erased.');
    expect(personal.erase).toHaveBeenLastCalledWith('jonas', ref, 'jonas');
    expect(screen.getByText('Nothing found.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is not there for others', async () => {
    render(
      <App
        source={fakeSource({ model, roles: ['buyer'], signedIn: true })}
        initialPath="/admin/personal"
      />,
    );
    expect(await screen.findByRole('heading', { name: 'Home', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Personal data' })).toBeNull();
  });
});
