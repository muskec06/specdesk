// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ACCOUNT_MESSAGES } from '../i18n-account.js';
import { accountView } from '../model/account.js';
import { peopleView } from '../model/people.js';
import type { AccountData, PersonItem } from '../model/source-people.js';
import { fakeSource } from '../testing/fake-source.js';
import { fakeUser, type FakeOptions } from '../testing/fake-parts.js';
import { renderAccount, renderPeople } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  await Promise.all([import('./second-step.js'), import('./account.js'), import('./people.js')]);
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

const account = (): AccountData => ({
  password: true,
  sessions: [
    {
      id: 's1',
      device: 'Firefox · Linux',
      created_at: '2026-12-24T08:00:00.000Z',
      last_used_at: '2026-12-25T08:00:00.000Z',
      expires_at: null,
      current: true,
    },
    {
      id: 's2',
      device: 'Safari · iPhone',
      created_at: '2026-12-20T08:00:00.000Z',
      last_used_at: '2026-12-23T21:30:00.000Z',
      expires_at: null,
      tenant: 'Other Ltd',
    },
  ],
  events: [
    { at: '2026-12-24T08:00:00.000Z', what: 'signed_in', device: 'Firefox · Linux' },
    { at: '2026-12-24T07:59:00.000Z', what: 'refused_password', device: 'Firefox · Linux' },
    { at: '2026-12-01T10:00:00.000Z', what: 'second_step_off', other: true },
  ],
});

describe('own account (faz-26/02)', () => {
  it('ends a session', async () => {
    open('/_account', { account: account() });
    const box = within(await screen.findByRole('region', { name: 'Where you are signed in' }));
    expect(box.getAllByRole('listitem')).toHaveLength(2);
    expect(box.getByRole('button', { name: 'End all others' })).toBeTruthy();
    await userEvent.click(box.getByRole('button', { name: 'End Safari · iPhone' }));
    await waitFor(() => expect(box.getAllByRole('listitem')).toHaveLength(1));
    expect(box.queryByRole('button')).toBeNull();
    // Without a second step on the server there is no card for it.
    expect(screen.queryByRole('region', { name: 'Second step at sign-in' })).toBeNull();
  });

  it('changes the password', async () => {
    open('/_account', { account: account() });
    await userEvent.click(await screen.findByRole('button', { name: 'Change password' }));
    await userEvent.type(screen.getByLabelText('Your password'), 'wrong');
    await userEvent.type(screen.getByLabelText('New password'), 'short{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('The password is wrong.');
    await userEvent.clear(screen.getByLabelText('Your password'));
    await userEvent.type(screen.getByLabelText('Your password'), 'secret{Enter}');
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Use 10 to 200 characters'),
    );
    await userEvent.type(screen.getByLabelText('New password'), ' but longer{Enter}');
    expect((await screen.findByRole('status')).textContent).toContain('The password was changed.');
    expect(screen.queryByText('Safari · iPhone')).toBeNull();
  });

  it('shows an admin the sign-ins of a person and the email rule', async () => {
    open('/admin/people', {
      roles: ['admin'],
      people: people(),
      account: account(),
      signInRules: { new_device_mail: true, mail: true },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'More for Ayşe Demir' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sign-ins' }));
    const box = within(await screen.findByRole('dialog', { name: 'Sign-ins of Ayşe Demir' }));
    expect(await box.findByText('Wrong password · Firefox · Linux')).toBeTruthy();
    await userEvent.click(box.getAllByRole('button', { name: 'Close' })[0]!);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign-in rules' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /^Email people about/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(await screen.findByRole('button', { name: 'Sign-in rules' }));
    expect(
      screen.getByRole('checkbox', { name: /^Email people about/ }).getAttribute('aria-checked'),
    ).toBe('false');
  });
});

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
    expect(renderAccount(accountView(user, account(), state, { lang: 'en' }))).toBe(
      `[account] My account
a@b.test
Second step at sign-in: On since 2026-12-01 · 2 recovery codes left
Make new recovery codes before they run out.
[sessions] 2
- Firefox · Linux (this browser) · since 2026-12-24 08:00 UTC
- Safari · iPhone · since 2026-12-20 08:00 UTC · last used 2026-12-23 21:30 UTC · Other Ltd
[events] 3
- 2026-12-24 08:00 UTC Signed in · Firefox · Linux
- 2026-12-24 07:59 UTC Wrong password · Firefox · Linux
- 2026-12-01 10:00 UTC Second step turned off · by an admin
actions: change password, New recovery codes, Turn off, end session`,
    );
    const off = { available: false, on: false, since: null, recovery_codes: 0 };
    const tr = accountView(user, account(), off, { lang: 'tr', zone: 'Europe/Istanbul' });
    expect(renderAccount(tr)).toContain('Kapalı\nBu sunucu');
    expect(renderAccount(tr)).toContain('- 2026-12-24 11:00 Giriş yapıldı');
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
