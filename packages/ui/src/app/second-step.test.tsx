// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ACCOUNT_MESSAGES } from '../i18n-account.js';
import { accountView } from '../model/account.js';
import { peopleView } from '../model/people.js';
import type { PersonItem } from '../model/source.js';
import { fakeSource, fakeUser, type FakeOptions } from '../testing/fake-source.js';
import { renderAccount, renderPeople } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  await Promise.all([import('./second-step.js'), import('./people.js')]);
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});
beforeEach(() => {
  localStorage.clear();
});

const open = (path: string, o: Partial<FakeOptions> = {}) => {
  const source = fakeSource({ model, roles: ['buyer'], signedIn: true, ...o });
  render(<App source={source} initialPath={path} />);
  return source;
};
const people = (): PersonItem[] => [
  { ...fakeUser, roles: ['admin'], status: 'active', last_seen_at: null, link: null },
  {
    id: 'p2',
    email: 'ayse@acme.test',
    full_name: 'Ayşe Demir',
    roles: ['buyer'],
    status: 'active',
    last_seen_at: null,
    link: null,
    second_step: true,
  },
];

describe('second step of a password sign-in (faz-26/01b)', () => {
  it('asks for the code after the password', async () => {
    open('/', { signedIn: false, secondStep: { on: true, codes: 10 } });
    await userEvent.type(await screen.findByLabelText('Email'), 'rita@acme.test');
    await userEvent.type(screen.getByLabelText('Password'), 'secret{Enter}');
    const code = await screen.findByLabelText('Code from your authenticator app');
    expect(screen.queryByLabelText('Password')).toBeNull();
    await userEvent.type(code, '000000{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('This code does not work');
    expect(screen.getByLabelText<HTMLInputElement>(/^Code from/).value).toBe('');
    await userEvent.type(screen.getByLabelText(/^Code from/), '123456{Enter}');
    expect(await screen.findByRole('heading', { name: 'Home', level: 1 })).toBeTruthy();
  });

  it('is set up on the own account page', async () => {
    open('/', { secondStep: { on: false } });
    await userEvent.click(await screen.findByRole('link', { name: 'Rita Requester' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Set it up' }));
    const box = within(await screen.findByRole('dialog'));
    await userEvent.type(box.getByLabelText('Your password'), 'wrong{Enter}');
    expect((await box.findByRole('alert')).textContent).toContain('The password is wrong.');
    await userEvent.clear(box.getByLabelText('Your password'));
    await userEvent.type(box.getByLabelText('Your password'), 'secret{Enter}');
    expect(await box.findByRole('img', { name: /^QR picture/ })).toBeTruthy();
    expect(box.getByText('JBSW Y3DP EHPK 3PXP')).toBeTruthy();
    await userEvent.type(box.getByLabelText('Six digits the app shows'), '123456{Enter}');
    expect((await box.findAllByRole('listitem')).length).toBe(10);
    // Closing by mistake must not lose the codes.
    await userEvent.keyboard('{Escape}');
    await userEvent.click(box.getByRole('button', { name: 'I have kept them' }));
    expect(await screen.findByText('On since 2026-12-01')).toBeTruthy();
    expect(screen.getByText(/10 recovery codes left/)).toBeTruthy();
  });

  it('is turned off with the password and a code', async () => {
    open('/_account', { secondStep: { on: true, codes: 2 } });
    expect(await screen.findByText('Make new recovery codes before they run out.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    const box = within(await screen.findByRole('dialog'));
    await userEvent.type(box.getByLabelText('Your password'), 'secret');
    await userEvent.type(box.getByLabelText(/^Six digits, or/), '1{Enter}');
    expect((await box.findByRole('alert')).textContent).toContain('This code does not work');
    await userEvent.type(box.getByLabelText(/^Six digits, or/), '123456{Enter}');
    expect(await screen.findByText('Off')).toBeTruthy();
  });

  it('is all there is until it is set up, where the organisation asks for it', async () => {
    open('/', { secondStep: { on: false }, secondStepRoles: ['*'] });
    expect(await screen.findByText(/^Your organisation asks for a second step/)).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
    await userEvent.type(screen.getByLabelText('Your password'), 'secret{Enter}');
    await userEvent.type(await screen.findByLabelText('Six digits the app shows'), '123456{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: 'I have kept them' }));
    expect(await screen.findByRole('heading', { name: 'Home', level: 1 })).toBeTruthy();
  });

  it('lets admins ask for it and reset it', async () => {
    open('/admin/people', { roles: ['admin'], people: people(), secondStep: { on: false } });
    const more = await screen.findByRole('button', { name: 'More for Ayşe Demir' });
    await userEvent.click(more);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Turn off second step' }));
    const sure = within(await screen.findByRole('dialog'));
    await userEvent.click(sure.getByRole('button', { name: 'Turn off second step' }));
    await waitFor(() => expect(screen.queryByText('second step')).toBeNull());

    await userEvent.click(await screen.findByRole('button', { name: 'Second step: optional' }));
    const box = within(await screen.findByRole('dialog'));
    await userEvent.click(box.getByRole('checkbox', { name: 'Buyer' }));
    expect(box.queryByText(/^You have none yet/)).toBeNull();
    await userEvent.click(box.getByRole('button', { name: 'Save' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Second step: Buyer' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Everybody' }));
    expect(screen.getByText(/^You have none yet/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/^Your organisation asks for a second step/)).toBeTruthy();
  });

  it('speaks the language of the browser before anybody chose one', async () => {
    const was = Object.getOwnPropertyDescriptor(Navigator.prototype, 'language')!;
    Object.defineProperty(navigator, 'language', { value: 'tr-TR', configurable: true });
    try {
      open('/', { signedIn: false });
      expect(await screen.findByLabelText('E-posta')).toBeTruthy();
    } finally {
      delete (navigator as { language?: string }).language;
    }
    expect(Object.getOwnPropertyDescriptor(Navigator.prototype, 'language')).toEqual(was);
  });

  it('has no page where the server has none', async () => {
    open('/_account');
    expect(await screen.findByRole('heading', { name: 'Home', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Rita Requester' })).toBeNull();
  });

  it('is there as text', () => {
    const user = { email: 'a@b.test', full_name: null };
    const state = { available: true, on: true, since: '2026-12-01T10:00:00Z', recovery_codes: 2 };
    expect(renderAccount(accountView(user, state, 'en'))).toBe(
      `[account] My account
a@b.test
Second step at sign-in: On since 2026-12-01 · 2 recovery codes left
Make new recovery codes before they run out.
actions: New recovery codes, Turn off`,
    );
    const off = { available: false, on: false, since: null, recovery_codes: 0 };
    expect(renderAccount(accountView(user, off, 'tr'))).toContain('Kapalı\nBu sunucu');
    const view = peopleView({ people: people(), roles: [], links: true }, 'en');
    expect(renderPeople(view)).toContain('active · second step');
  });

  it('has the same placeholders in both languages', () => {
    const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const [k, v] of Object.entries(ACCOUNT_MESSAGES.en))
      expect(holes(ACCOUNT_MESSAGES.tr[k as keyof typeof ACCOUNT_MESSAGES.tr]), k).toEqual(
        holes(v),
      );
  });
});
