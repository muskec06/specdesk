// SPDX-License-Identifier: AGPL-3.0-or-later
/** The purchasing flow through the real UI, HTTP adapter and server (faz-3/08). */
import { cleanup, configure, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, inject, it } from 'vitest';
import { App } from '../app/app.js';
import { createHttpSource } from '../model/http-source.js';
import { PASSWORD } from './users.js';

// Real HTTP round trips: CI runners can be slow, so wait longer than the 1 s default.
configure({ asyncUtilTimeout: 5000 });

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
    await userEvent.click(screen.getByRole('button', { name: 'Add row' }));
    await pick(screen.getByRole('combobox', { name: 'Item 1' }), 'bolt', /^Bolt M10/);
    await userEvent.type(screen.getByRole('textbox', { name: 'Quantity 1' }), '50');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('heading', { name: 'Safety gloves' })).toBeTruthy();
    expect(screen.getByLabelText('Status').textContent).toBe('Draft');
    expect(screen.getByRole('combobox', { name: 'Item 1' })).toHaveProperty('value', 'Bolt M10');

    const main = within(screen.getByRole('main'));
    await userEvent.click(main.getByRole('link', { name: 'Purchase Request' }));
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
    await userEvent.click(screen.getByRole('button', { name: 'Add row' }));
    await pick(screen.getByRole('combobox', { name: 'Item 1' }), 'nut', /^Nut M8/);
    await userEvent.type(screen.getByRole('textbox', { name: 'Quantity 1' }), '3');
    await userEvent.type(screen.getByRole('textbox', { name: 'Unit price 1' }), '1.25');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const heading = await screen.findByRole('heading', { name: /^PO-\d{4}-\d{5}$/ });
    expect(screen.getByRole('combobox', { name: 'Purchase request' })).toHaveProperty(
      'value',
      'Safety gloves',
    );

    const activity = await screen.findByRole('region', { name: 'Activity' });
    expect(await within(activity).findByText(/created the record/)).toBeTruthy();
    expect(within(activity).getByText('Bob Buyer')).toBeTruthy();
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
    expect(screen.getByText('Please fill this in.')).toBeTruthy();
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

  it('a buyer works with views: board, saved filter, bulk update, dashboard', async () => {
    await signIn('bob@example.com');
    await userEvent.click(within(nav()).getByRole('link', { name: 'Item' }));
    const tabs = () => screen.getByRole('navigation', { name: 'Views' });
    await screen.findByRole('table', { name: 'Item' });
    await userEvent.click(within(tabs()).getByRole('link', { name: 'By unit' }));
    await screen.findByRole('region', { name: /^Pieces/ });
    screen.getByRole('button', { name: /^Bolt M10/ }).focus();
    await userEvent.keyboard(' {ArrowRight} ');
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: /^Kilogram/ })).getAllByRole('button', {
          name: /^(Bolt M10|Nut M8)/,
        }),
      ).toHaveLength(2),
    );

    await userEvent.click(within(tabs()).getByRole('link', { name: 'List' }));
    await screen.findByRole('table', { name: 'Item' });
    await userEvent.click(await screen.findByRole('button', { name: 'Add filter' }));
    const form = await screen.findByRole('form', { name: 'Add filter' });
    await userEvent.selectOptions(within(form).getByLabelText('Field'), 'unit');
    await userEvent.selectOptions(within(form).getByLabelText('Value'), 'kg');
    await userEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    await screen.findByRole('button', { name: 'Remove filter Unit is Kilogram' });
    await userEvent.click(await screen.findByRole('button', { name: 'Save filter' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Filter name' }), 'Bulk goods');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('combobox', { name: 'Saved filters' });

    await userEvent.click(await screen.findByRole('checkbox', { name: 'Select Bolt M10' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Nut M8' }));
    const bar = screen.getByRole('toolbar', { name: 'Selected rows' });
    await userEvent.selectOptions(within(bar).getByRole('combobox', { name: 'Set field…' }), [
      'Unit',
    ]);
    await userEvent.selectOptions(within(bar).getByRole('combobox', { name: 'New value' }), [
      'Metre',
    ]);
    await userEvent.click(within(bar).getByRole('button', { name: 'Apply' }));
    expect((await screen.findByRole('status')).textContent).toContain('2 done');
    await waitFor(() =>
      expect(screen.queryByRole('checkbox', { name: 'Select Bolt M10' })).toBeNull(),
    );

    await userEvent.click(within(nav()).getByRole('link', { name: 'Overview' }));
    await screen.findByRole('heading', { name: 'Overview', level: 1 });
    await userEvent.click(await screen.findByRole('tab', { name: 'Suppliers' }));
    expect((await screen.findByRole('link', { name: /^Active suppliers/ })).textContent).toBe(
      'Active suppliers2',
    );
  });
});

/** Business logic end to end (faz-5/09): workflows, notifications, fetched and computed values. */
describe('purchasing logic over HTTP', () => {
  const bell = () => screen.getByRole('button', { name: /^Notifications, \d+ unread$/ });

  it('a requester submits a request with a fetched price', async () => {
    await signIn('rita@example.com');
    await userEvent.click(within(nav()).getByRole('link', { name: 'Purchase Request' }));
    await userEvent.click(await screen.findByRole('button', { name: 'New' }));
    await screen.findByRole('heading', { name: 'New Purchase Request' });
    await userEvent.type(screen.getByLabelText('Subject'), 'Hard hats');
    await userEvent.click(screen.getByRole('button', { name: 'Add row' }));
    await pick(screen.getByRole('combobox', { name: 'Item 1' }), 'hard', /^Hard hat/);
    await waitFor(() =>
      expect(
        (screen.getByRole('textbox', { name: 'Estimated price 1' }) as HTMLInputElement).value,
      ).toMatch(/^12\.50*$/),
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'Quantity 1' }), '4');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Hard hats' });
    expect(screen.getByLabelText('Estimated total').textContent).toMatch(/50\.00/);

    // Submitting needs a "needed by" date: the button says why it is disabled.
    const submit = screen.getByRole('button', { name: 'Submit' });
    expect(submit).toHaveProperty('disabled', true);
    await userEvent.type(screen.getByLabelText('Needed by'), '2027-03-01');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Submit' })).toHaveProperty('disabled', false),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(screen.getByLabelText('Status').textContent).toBe('Submitted'));
    expect(screen.queryByRole('button', { name: 'Submit' })).toBeNull();
  });

  it('the approver is notified and approves the request', async () => {
    await signIn('ada@example.com');
    await waitFor(() => expect(bell().getAttribute('aria-label')).toBe('Notifications, 1 unread'));
    await userEvent.click(bell());
    const panel = screen.getByRole('region', { name: 'Notifications' });
    await userEvent.click(
      await within(panel).findByRole('button', { name: /Hard hats needs approval/ }),
    );
    await screen.findByRole('heading', { name: 'Hard hats' });
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(screen.getByLabelText('Status').textContent).toBe('Approved'));
    await waitFor(() => expect(bell().getAttribute('aria-label')).toBe('Notifications, 0 unread'));
    const activity = await screen.findByRole('region', { name: 'Activity' });
    expect(await within(activity).findByText(/ran Approve/)).toBeTruthy();
  });

  it('a buyer orders the request with fetched prices and computed totals', async () => {
    await signIn('bob@example.com');
    await userEvent.click(within(nav()).getByRole('link', { name: 'Purchase Order' }));
    await userEvent.click(await screen.findByRole('button', { name: 'New' }));
    await screen.findByRole('heading', { name: 'New Purchase Order' });
    await pick(screen.getByRole('combobox', { name: 'Supplier' }), 'bolt', /^Bolt & Co/);
    await pick(screen.getByRole('combobox', { name: 'Purchase request' }), 'hard', /^Hard hats/);
    await userEvent.type(screen.getByLabelText('Delivery date'), '2099-03-01');
    await userEvent.click(screen.getByRole('button', { name: 'Add row' }));
    await pick(screen.getByRole('combobox', { name: 'Item 1' }), 'hard', /^Hard hat/);
    await waitFor(() =>
      expect(
        (screen.getByRole('textbox', { name: 'Unit price 1' }) as HTMLInputElement).value,
      ).toMatch(/^12\.50*$/),
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'Quantity 1' }), '4');
    await waitFor(() => expect(screen.getByLabelText('Total').textContent).toMatch(/60\.00/));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: /^PO-\d{4}-\d{5}$/ });
    expect(screen.getByLabelText('Subtotal').textContent).toMatch(/50\.00/);
    expect(screen.getByLabelText('Tax').textContent).toMatch(/10\.00/);
    expect(screen.getByLabelText('Total').textContent).toMatch(/60\.00/);

    await userEvent.click(screen.getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Status').textContent).toBe('Pending approval'),
    );
  });

  it('the approver approves on the board, the buyer sends it there', async () => {
    const move = async (from: RegExp, to: RegExp) => {
      await userEvent.click(within(nav()).getByRole('link', { name: 'Purchase Order' }));
      const tabs = await screen.findByRole('navigation', { name: 'Views' });
      await userEvent.click(within(tabs).getByRole('link', { name: 'Board' }));
      const card = within(await screen.findByRole('region', { name: from })).getByRole('button', {
        name: /Bolt & Co/,
      });
      card.focus();
      await userEvent.keyboard(' {ArrowRight} ');
      await waitFor(() =>
        expect(
          within(screen.getByRole('region', { name: to })).getAllByRole('button', {
            name: /Bolt & Co/,
          }),
        ).toHaveLength(1),
      );
    };
    await signIn('ada@example.com');
    await waitFor(() => expect(bell().getAttribute('aria-label')).toBe('Notifications, 1 unread'));
    await move(/^Pending approval/, /^Approved/);
    cleanup();

    await signIn('bob@example.com');
    await waitFor(() => expect(bell().getAttribute('aria-label')).toBe('Notifications, 1 unread'));
    await userEvent.click(bell());
    expect(
      within(screen.getByRole('region', { name: 'Notifications' })).getByRole('button', {
        name: /PO-\d{4}-\d{5} was approved/,
      }),
    ).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    await move(/^Approved/, /^Sent to supplier/);
    await userEvent.click(within(nav()).getByRole('link', { name: 'Purchase Order' }));
    // Wait until the list shows the moved order, so the row is not re-rendered under the click.
    const row = await waitFor(() => {
      const table = screen.getByRole('table', { name: 'Purchase Order' });
      const tr = within(table).getByText('Bolt & Co').closest('tr')!;
      expect(tr.textContent).toContain('Sent to supplier');
      return tr;
    });
    await userEvent.click(within(row).getByRole('link', { name: /^PO-\d{4}-\d{5}$/ }));
    await screen.findByRole('heading', { name: /^PO-\d{4}-\d{5}$/ });
    expect(screen.getByLabelText('Status').textContent).toBe('Sent to supplier');
    expect(screen.getByLabelText('Approved by').textContent).toBe('Ada Approver');
  });

  it('a buyer takes back a delete, at once and later (faz-21/02b)', async () => {
    await signIn('bob@example.com');
    await userEvent.click(within(nav()).getByRole('link', { name: 'Item' }));
    await userEvent.click(await screen.findByRole('button', { name: 'New' }));
    await userEvent.type(await screen.findByLabelText('Code'), 'TMP-1');
    await userEvent.type(screen.getByLabelText('Name'), 'Short lived');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const remove = async () => {
      await screen.findByRole('heading', { name: 'Short lived' });
      await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
      const ask = await screen.findByRole('dialog');
      await userEvent.click(within(ask).getByRole('button', { name: 'Delete' }));
      await screen.findByText('Short lived was deleted.');
    };
    await remove();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await screen.findByText('Short lived is back.');
    await userEvent.click(screen.getByRole('link', { name: 'Open' }));
    await remove();
    await userEvent.click(await screen.findByRole('link', { name: 'Deleted' }));
    const restore = await screen.findByRole('button', { name: 'Restore Short lived' });
    expect(restore.closest('li')!.textContent).toMatch(/Code: TMP-1.*Deleted by /);
    await userEvent.click(restore);
    await screen.findByText('Short lived is back.');
    await screen.findByText('Nothing deleted.');
  });

  it('takes a new colleague from the invitation to a first record (faz-20/02b)', async () => {
    await signIn('olga@example.com');
    await userEvent.click(within(nav()).getByRole('link', { name: 'People' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    await userEvent.type(screen.getByLabelText('Email'), 'nora@example.com');
    await userEvent.type(screen.getByLabelText('Full name'), 'Nora New');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Requester' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    const url = new URL((await screen.findByLabelText('password link')).textContent!);
    expect(url.hash).toMatch(/^#sdl_/);
    cleanup();

    render(<App source={browser()} initialPath={`${url.pathname}${url.hash}`} />);
    await screen.findByRole('heading', { name: 'Welcome! Choose a password' });
    expect(screen.getByText('For Nora New (nora@example.com)')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('New password'), 'nora chose this');
    await userEvent.click(screen.getByRole('button', { name: 'Set password' }));
    await screen.findByText('Your password is set. Sign in with it.');
    expect(screen.getByLabelText('Email')).toHaveProperty('value', 'nora@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'nora chose this');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Home', level: 1 });
    expect(within(nav()).queryByRole('link', { name: 'People' })).toBeNull();
    await userEvent.click(within(nav()).getByRole('link', { name: 'Purchase Request' }));
    await userEvent.click(await screen.findByRole('button', { name: 'New' }));
    await userEvent.type(await screen.findByLabelText('Subject'), 'A chair');
    await userEvent.click(screen.getByRole('button', { name: 'Add row' }));
    await pick(screen.getByRole('combobox', { name: 'Item 1' }), 'bolt', /^Bolt M10/);
    await userEvent.type(screen.getByRole('textbox', { name: 'Quantity 1' }), '1');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'A chair' });
    const record = await screen.findByRole('region', { name: 'Activity' });
    expect(await within(record).findByText('Nora New')).toBeTruthy();
  });
});
