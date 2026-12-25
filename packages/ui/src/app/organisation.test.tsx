// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Organisation } from '../model/source.js';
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
    expect((await form.findByRole('alert')).textContent).toBe('not an email address');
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
});
