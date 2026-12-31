// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SourceError, type Organisation } from '../model/source.js';
import type { TakeOutFile, TakeOutSource } from '../model/source-people.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  await import('./organisation.js');
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});
beforeEach(() => {
  localStorage.clear();
});

const blank: Organisation = {
  name: 'Acme',
  filled: false,
  address: null,
  tax_no: null,
  phone: null,
  email: null,
  website: null,
  logo: null,
};
const open = (admin: boolean) =>
  render(
    <App
      source={fakeSource({
        model,
        roles: admin ? ['admin', 'buyer'] : ['buyer'],
        signedIn: true,
        organisation: blank,
        ...(admin ? { people: [] } : {}),
      })}
      initialPath="/admin/organisation"
    />,
  );

describe('organisation page (faz-25/04)', () => {
  it('saves what changed and shows the new name in the menu', async () => {
    open(true);
    const form = within(await screen.findByRole('form', { name: 'Organisation' }));
    const save = form.getByRole('button', { name: 'Save' });
    expect(save).toHaveProperty('disabled', true);
    await userEvent.type(form.getByLabelText('Name'), ' Ltd');
    await userEvent.type(form.getByLabelText('Address'), 'Road 1{Enter}Oslo');
    await userEvent.type(form.getByLabelText('Email'), 'x');
    // A wrong address keeps everything that was typed.
    form.getByLabelText<HTMLInputElement>('Email').type = 'text';
    await userEvent.click(save);
    expect((await form.findByRole('alert')).textContent).toBe('Give a valid email address.');
    expect(form.getByLabelText<HTMLInputElement>('Name').value).toBe('Acme Ltd');
    await userEvent.clear(form.getByLabelText('Email'));
    await userEvent.click(save);
    expect((await screen.findByRole('status')).textContent).toBe('Saved.');
    expect((await screen.findAllByText('Acme Ltd')).length).toBeGreaterThan(0);
  });

  it('uploads and removes the logo', async () => {
    open(true);
    const box = within(await screen.findByRole('region', { name: 'Logo' }));
    const file = new File(['abc'], 'l.png', { type: 'image/png' });
    await userEvent.upload(box.getByLabelText('Choose a logo'), file);
    expect(await box.findByRole('img', { name: 'Logo' })).toHaveProperty(
      'src',
      expect.stringContaining('/logo/tag3'),
    );
    await userEvent.click(box.getByRole('button', { name: 'Remove logo' }));
    await waitFor(() => expect(box.queryByRole('img')).toBeNull());
  });

  it('is not there for others', async () => {
    open(false);
    await screen.findByRole('heading', { name: 'Home', level: 1 });
    expect(screen.queryByRole('link', { name: 'Organisation' })).toBeNull();
  });

  it('makes a file with everything and asks for the password to fetch it (faz-26/05b)', async () => {
    let file: TakeOutFile | null = null;
    const takeOut = {
      state: async () => ({ asks: { password: true, code: true }, file }),
      ask: vi.fn(async () => {
        file = {
          id: 'f1',
          status: 'ready',
          asked_at: '2026-12-25T10:00:00Z',
          expires_at: '2026-12-27T10:00:00Z',
          bytes: 12_340_000,
          files: 3,
          missing: 1,
        };
      }),
      link: vi.fn<TakeOutSource['link']>(async (_id, given) => {
        if (given.password !== 'right')
          throw new SourceError(400, [
            { target: 'password', code: 'AP001', message: 'the password is wrong' },
          ]);
        return '#file';
      }),
      remove: vi.fn(async () => {
        file = null;
      }),
    };
    render(
      <App
        source={fakeSource({
          model,
          roles: ['admin'],
          signedIn: true,
          organisation: blank,
          people: [],
          takeOut,
        })}
        initialPath="/admin/organisation"
      />,
    );
    const part = within(await screen.findByRole('region', { name: 'Take everything out' }));
    await userEvent.click(part.getByRole('button', { name: 'Make the file' }));
    expect((await part.findByText(/The file is ready/)).textContent).toBe(
      'The file is ready (12.3 MB)',
    );
    expect(part.getByText('It is deleted at 2026-12-27 10:00 UTC.')).toBeTruthy();
    expect(part.getByText(/^1 attachment is missing/)).toBeTruthy();
    await userEvent.type(part.getByLabelText('Your password'), 'wrong');
    await userEvent.type(part.getByLabelText('Six digits, or a recovery code'), ' 123456 ');
    await userEvent.click(part.getByRole('button', { name: 'Download' }));
    expect(await part.findByText('The password is wrong.')).toBeTruthy();
    await userEvent.clear(part.getByLabelText('Your password'));
    await userEvent.type(part.getByLabelText('Your password'), 'right');
    await userEvent.click(part.getByRole('button', { name: 'Download' }));
    await waitFor(() =>
      expect(part.getByLabelText<HTMLInputElement>('Your password').value).toBe(''),
    );
    expect(takeOut.link).toHaveBeenLastCalledWith('f1', { password: 'right', code: '123456' });
    await userEvent.click(part.getByRole('button', { name: 'Delete the file' }));
    expect(await part.findByRole('button', { name: 'Make the file' })).toBeTruthy();
  });
});
