// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSource, unauthorized } from '../testing/fake-source.js';
import { withoutViews } from '../testing/fake-source.js';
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

/** A fake backend: signed out until `login`, with the given roles after. */
function fake(roles: string[], signedIn = false) {
  const s = fakeSource({ model, roles, signedIn });
  vi.spyOn(s, 'login');
  vi.spyOn(s, 'logout');
  return s;
}

const navLinks = () =>
  within(screen.getByRole('navigation', { name: 'Main navigation' }))
    .getAllByRole('link')
    .map((a) => a.textContent);

it('an address with the old name of an object leads to the new one (faz-41/01)', async () => {
  const moved = { ...model, app: { ...model.app, renamed: { vendor: 'supplier' } } };
  const source = fakeSource({ model: moved, roles: ['buyer'], signedIn: true });
  render(<App source={source} initialPath="/vendor/new?supplier_name=Acme" />);
  expect(await screen.findByRole('heading', { name: 'New Supplier' })).toBeTruthy();
});

describe('sign in', () => {
  it('shows the login page when signed out, then the shell after signing in', async () => {
    const source = fake(['requester']);
    render(<App source={source} initialPath="/" />);
    const email = await screen.findByLabelText('Email');
    await userEvent.type(email, 'rita@acme.test');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/password is wrong/)).toBeTruthy();

    await userEvent.clear(screen.getByLabelText('Password'));
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Welcome, Rita Requester' })).toBeTruthy();
    expect(source.login).toHaveBeenLastCalledWith('rita@acme.test', 'secret', undefined);
    expect(screen.getByText('Acme')).toBeTruthy();
  });

  it('offers one-click demo sign-in per role and shows the demo banner (D-123)', async () => {
    const resets = new Date(Date.now() + 42.5 * 60_000).toISOString();
    const source = fakeSource({
      model,
      roles: ['buyer'],
      demo: {
        roles: ['requester', 'buyer', 'purchase_manager'],
        role_labels: { requester: { en: 'Who asks', tr: 'Talep eden' } },
        resets_at: resets,
      },
    });
    render(<App source={source} initialPath="/" />);
    const demo = await screen.findByRole('region', { name: 'Try the demo — sign in as' });
    expect(
      within(demo)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Who asks', 'Buyer', 'Purchase manager']);
    await userEvent.click(within(demo).getByRole('button', { name: 'Buyer' }));
    expect(await screen.findByRole('status')).toHaveProperty(
      'textContent',
      'Demo with sample data; it resets in 42 min. Changes are not kept.',
    );
  });

  it('shows no demo section or banner outside demo mode', async () => {
    render(<App source={fake(['buyer'], true)} initialPath="/" />);
    await screen.findByRole('navigation', { name: 'Main navigation' });
    expect(screen.queryByText(/Demo with sample data/)).toBeNull();
  });

  it('offers provider sign-in and shows why it failed (faz-13/01)', async () => {
    window.history.replaceState(null, '', '/o/purchase_order?sso_error=AU010');
    const source = fake(['buyer']);
    source.brand = () => Promise.resolve({ label: model.app.label, sso: { name: 'Keycloak' } });
    source.ssoUrl = (next) => `/api/v1/_auth/oidc/start?next=${encodeURIComponent(next)}`;
    render(<App source={source} initialPath="/" />);
    const link = await screen.findByRole('link', { name: 'Sign in with Keycloak' });
    expect(link.getAttribute('href')).toBe('/api/v1/_auth/oidc/start?next=%2Fo%2Fpurchase_order');
    expect(screen.getByText(/has no access to this app/)).toBeTruthy();
    expect(window.location.search).toBe('');
    expect(screen.getByLabelText('Email')).toBeTruthy();
    window.history.replaceState(null, '', '/');
  });

  it('hides the password form when password sign-in is off', async () => {
    const source = fake(['buyer']);
    source.brand = () =>
      Promise.resolve({ label: model.app.label, sso: { name: 'SSO' }, password: false });
    source.ssoUrl = () => '/api/v1/_auth/oidc/start?next=%2F';
    render(<App source={source} initialPath="/" />);
    await screen.findByRole('link', { name: 'Sign in with SSO' });
    expect(screen.queryByLabelText('Email')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });

  it('signs out back to the login page', async () => {
    const source = fake(['buyer'], true);
    render(<App source={source} initialPath="/" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByLabelText('Email')).toBeTruthy();
    expect(source.logout).toHaveBeenCalledOnce();
  });
});

describe('navigation', () => {
  it('lists the objects the roles can read and opens them', async () => {
    render(<App source={fake(['buyer'], true)} initialPath="/" />);
    await screen.findByRole('navigation', { name: 'Main navigation' });
    expect(navLinks()).toEqual([
      'Home',
      'My work',
      'Contact',
      'Item',
      'Purchase Order',
      'Purchase Request',
      'Supplier',
    ]);
    await userEvent.click(screen.getByRole('link', { name: 'Purchase Order' }));
    expect(await screen.findByRole('heading', { name: 'Purchase Order' })).toBeTruthy();
    expect(await screen.findByText('Nothing here yet')).toBeTruthy();
  });

  it('shows only home and their work to a role without read access', async () => {
    render(<App source={fake(['visitor'], true)} initialPath="/" />);
    await screen.findByRole('navigation', { name: 'Main navigation' });
    expect(navLinks()).toEqual(['Home', 'My work']);
  });

  it('sends unknown objects home', async () => {
    render(<App source={fake(['buyer'], true)} initialPath="/nothing" />);
    expect(await screen.findByRole('heading', { name: /Welcome/ })).toBeTruthy();
  });

  it('switches language and remembers it', async () => {
    render(<App source={fake(['buyer'], true)} initialPath="/" />);
    await userEvent.click(await screen.findByRole('button', { name: /Türkçe/ }));
    expect(await screen.findByRole('heading', { name: 'Hoş geldin, Rita Requester' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Satınalma Siparişi' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('tr');
    expect(localStorage.getItem('specdesk.prefs')).toContain('"tr"');
  });
});

describe('command palette', () => {
  it('opens with Ctrl+K, filters and runs a command', async () => {
    render(<App source={fake(['requester'], true)} initialPath="/" />);
    await screen.findByRole('heading', { name: /Welcome/ });
    await userEvent.keyboard('{Control>}k{/Control}');
    const input = await screen.findByRole('combobox', { name: 'Type a command…' });
    const options = () => screen.getAllByRole('option').map((o) => o.textContent);
    // A requester can create purchase requests only.
    expect(options().filter((o) => o?.startsWith('New'))).toEqual(['New Purchase Request']);
    await userEvent.type(input, 'new purch');
    expect(options()).toEqual(['New Purchase Request']);
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'New Purchase Request' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Type a command…' })).toBeNull();
  });

  it('moves the selection with arrow keys and says when nothing matches', async () => {
    render(<App source={fake(['buyer'], true)} initialPath="/" />);
    await screen.findByRole('heading', { name: /Welcome/ });
    await userEvent.keyboard('{Meta>}k{/Meta}');
    const input = await screen.findByRole('combobox');
    await userEvent.type(input, 'go to');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(await screen.findByRole('heading', { name: 'Purchase Order' })).toBeTruthy();
    await userEvent.keyboard('{Control>}k{/Control}');
    await userEvent.type(await screen.findByRole('combobox'), 'zzz');
    expect(await screen.findByText('No matching command or record')).toBeTruthy();
  });

  it('opens what a scanner types with Enter before the search answers (D-312)', async () => {
    const records = {
      supplier: ['Acme', 'Bolt Co'].map((supplier_name, i) => ({
        id: `s${i + 1}`,
        record_name: `SUP-0000${i + 1}`,
        version: 1,
        supplier_name,
      })),
    };
    const source = fakeSource({ model, roles: ['buyer'], signedIn: true, records });
    render(<App source={source} initialPath="/" />);
    await screen.findByRole('heading', { name: /Welcome/ });
    await userEvent.keyboard('{Control>}k{/Control}');
    const input = await screen.findByRole('combobox');
    // Two hits: nobody knows which one was meant.
    fireEvent.change(input, { target: { value: 'SUP-0000' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByRole('group', { name: 'Supplier (2)' });
    expect(screen.queryByRole('heading', { name: 'Bolt Co' })).toBeNull();
    fireEvent.change(input, { target: { value: 'SUP-00002' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('heading', { name: 'Bolt Co' })).toBeTruthy();
  });

  it('finds records under the commands and opens them (faz-16/02b)', async () => {
    const records = {
      supplier: Array.from({ length: 7 }, (_, i) => ({
        id: `s${i + 1}`,
        record_name: `SUP-0000${i + 1}`,
        version: 1,
        supplier_name: i ? `Bolt maker ${i + 1}` : 'Acme bolts',
      })),
    };
    const source = fakeSource({ model, roles: ['buyer'], signedIn: true, records });
    render(<App source={source} initialPath="/" />);
    await screen.findByRole('heading', { name: /Welcome/ });
    await userEvent.keyboard('{Control>}k{/Control}');
    await userEvent.type(await screen.findByRole('combobox'), 'bolt');
    const group = await screen.findByRole('group', { name: 'Supplier (7)' });
    const names = within(group)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(names).toEqual([
      'Bolt maker 2SUP-00002',
      'Bolt maker 3SUP-00003',
      'Bolt maker 4SUP-00004',
      'Bolt maker 5SUP-00005',
      'Bolt maker 6SUP-00006',
      'All 7',
    ]);
    expect(source.calls).toContain('_search?q=bolt');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(await screen.findByRole('heading', { name: 'Bolt maker 3' })).toBeTruthy();

    // The record opened is the first recent one when the palette opens empty.
    await userEvent.keyboard('{Control>}k{/Control}');
    const recent = await screen.findByRole('group', { name: 'Recently opened' });
    expect(
      within(recent)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Bolt maker 3Supplier']);
    await userEvent.type(screen.getByRole('combobox'), 'bolt');
    await userEvent.click(await screen.findByRole('option', { name: 'All 7' }));
    expect(await screen.findByRole('searchbox')).toHaveProperty('value', 'bolt');
  });
});

describe('session end', () => {
  it('returns to login with a notice when a data query gets 401', async () => {
    const source = fake(['buyer'], true);
    source.listError = unauthorized();
    render(<App source={source} initialPath="/item" />);
    expect(await screen.findByText('Your session ended; sign in again.')).toBeTruthy();
    expect(screen.getByLabelText('Email')).toBeTruthy();
  });
});

describe('language (D-116)', () => {
  it('starts in the language saved on the user and saves a switch', async () => {
    const s = fakeSource({ model, roles: ['buyer'], signedIn: true, userLang: 'tr' });
    render(<App source={s} initialPath="/" />);
    const en = await screen.findByRole('button', { name: /English/ });
    expect(screen.getByRole('link', { name: 'Ana sayfa' })).toBeTruthy();
    await userEvent.click(en);
    expect(await screen.findByRole('button', { name: /Türkçe/ })).toBeTruthy();
    expect(s.userLang).toBe('en');
  });

  it('offers only the languages the app declares', async () => {
    const one = { ...model, app: { ...model.app, languages: ['tr'] } };
    const s = fakeSource({ model: one, roles: ['buyer'], signedIn: true });
    render(<App source={s} initialPath="/" />);
    expect(await screen.findByRole('link', { name: 'Ana sayfa' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /English/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Türkçe/ })).toBeNull();
  });
});
