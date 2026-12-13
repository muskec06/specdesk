// SPDX-License-Identifier: AGPL-3.0-or-later
/** The purchasing flow through the real UI, HTTP adapter and server (faz-3/08). */
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, inject, it } from 'vitest';
import { App } from '../app/app.js';
import { createHttpSource } from '../model/source.js';
import { PASSWORD } from './users.js';

beforeEach(() => {
  localStorage.clear();
});

/** A browser: the HTTP source with its own cookie jar (Node's fetch keeps no cookies). */
function browser() {
  const jar = new Map<string, string>();
  const doFetch: typeof fetch = async (url, init = {}) => {
    const headers = new Headers(init.headers);
    if (jar.size) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    const res = await fetch(url, { ...init, headers });
    for (const c of res.headers.getSetCookie()) {
      const [k = '', v = ''] = (c.split(';')[0] ?? '').split('=');
      if (/max-age=0/i.test(c)) jar.delete(k);
      else jar.set(k, v);
    }
    return res;
  };
  return createHttpSource({ baseUrl: `${inject('apiUrl')}/api/v1`, fetch: doFetch });
}

async function signIn(email: string) {
  render(<App source={browser()} initialPath="/" />);
  await userEvent.type(await screen.findByLabelText('Email'), email);
  await userEvent.type(screen.getByLabelText('Password'), PASSWORD);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByRole('heading', { name: 'Home', level: 1 });
}

async function pick(box: HTMLElement, search: string, option: RegExp) {
  await userEvent.click(box);
  await userEvent.type(box, search);
  await waitFor(() =>
    expect(within(screen.getByRole('listbox')).getAllByRole('option')[0]?.textContent).toMatch(
      option,
    ),
  );
  await userEvent.keyboard('{Enter}');
}

const nav = () => screen.getByRole('navigation', { name: 'Main navigation' });

describe('purchasing flow over HTTP', () => {
  it('a requester creates a request with lines and sees it in the list', async () => {
    await signIn('rita@example.com');
    await userEvent.click(within(nav()).getByRole('link', { name: 'Purchase Request' }));
    await screen.findByRole('heading', { name: 'Purchase Request' });
    await userEvent.click(await screen.findByRole('button', { name: 'New' }));
    await screen.findByRole('heading', { name: 'New Purchase Request' });
    await userEvent.type(screen.getByLabelText('Subject'), 'Safety gloves');
    await userEvent.click(screen.getByRole('button', { name: '+ Add row' }));
    await pick(screen.getByRole('combobox', { name: 'Item 1' }), 'bolt', /^Bolt M10/);
    await userEvent.type(screen.getByRole('textbox', { name: 'Quantity 1' }), '50');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('heading', { name: 'Safety gloves' })).toBeTruthy();
    expect(screen.getByLabelText('Status').textContent).toBe('Draft');
    expect(screen.getByRole('combobox', { name: 'Item 1' })).toHaveProperty('value', 'Bolt M10');

    await userEvent.click(screen.getByRole('link', { name: '← Purchase Request' }));
    const table = await screen.findByRole('table', { name: 'Purchase Request' });
    expect(within(table).getByText('Safety gloves')).toBeTruthy();
    expect(within(table).getByRole('link', { name: /^PR-\d{4}-\d{5}$/ })).toBeTruthy();
  });

  it('a requester may not create orders', async () => {
    await signIn('rita@example.com');
    await userEvent.click(within(nav()).getByRole('link', { name: 'Purchase Order' }));
    await screen.findByRole('heading', { name: 'Purchase Order' });
    await screen.findByText('Nothing here yet');
    expect(screen.queryByRole('button', { name: 'New' })).toBeNull();
    await userEvent.keyboard('{Control>}k{/Control}');
    const news = (await screen.findAllByRole('option'))
      .map((o) => o.textContent)
      .filter((t) => t?.startsWith('New'));
    expect(news).toEqual(['New Purchase Request']);
  });

  it('a buyer orders from the request', async () => {
    await signIn('bob@example.com');
    await userEvent.click(within(nav()).getByRole('link', { name: 'Purchase Order' }));
    await userEvent.click(await screen.findByRole('button', { name: 'New' }));
    await screen.findByRole('heading', { name: 'New Purchase Order' });
    await pick(screen.getByRole('combobox', { name: 'Supplier' }), 'acme', /^Acme Tools/);
    await pick(screen.getByRole('combobox', { name: 'Purchase request' }), 'gloves', /^Safety/);
    await userEvent.click(screen.getByRole('button', { name: '+ Add row' }));
    await pick(screen.getByRole('combobox', { name: 'Item 1' }), 'nut', /^Nut M8/);
    await userEvent.type(screen.getByRole('textbox', { name: 'Quantity 1' }), '3');
    await userEvent.type(screen.getByRole('textbox', { name: 'Unit price 1' }), '1.25');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const heading = await screen.findByRole('heading', { name: /^PO-\d{4}-\d{5}$/ });
    expect(screen.getByRole('combobox', { name: 'Purchase request' })).toHaveProperty(
      'value',
      'Safety gloves',
    );

    await userEvent.click(screen.getByText('History'));
    expect(await screen.findByText(/Bob Buyer created/)).toBeTruthy();
    await userEvent.click(within(nav()).getByRole('link', { name: 'Purchase Order' }));
    const table = await screen.findByRole('table', { name: 'Purchase Order' });
    expect(within(table).getByRole('link', { name: heading.textContent! })).toBeTruthy();
    expect(within(table).getByText('Acme Tools')).toBeTruthy();
  });

  it('shows server errors at their fields', async () => {
    await signIn('bob@example.com');
    await userEvent.click(within(nav()).getByRole('link', { name: 'Item' }));
    await userEvent.click(await screen.findByRole('button', { name: 'New' }));
    await userEvent.type(await screen.findByLabelText('Code'), 'B-10');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Name').getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText("DV001 'item_name' is required")).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Name'), 'Another bolt');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Code').getAttribute('aria-invalid')).toBe('true'),
    );
  });

  it('an approver reads items without editing', async () => {
    await signIn('ada@example.com');
    await userEvent.click(within(nav()).getByRole('link', { name: 'Item' }));
    await userEvent.click(await screen.findByRole('link', { name: 'Bolt M10' }));
    await screen.findByRole('heading', { name: 'Bolt M10' });
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByLabelText('Code').textContent).toBe('B-10');
  });
});
