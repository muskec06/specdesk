// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { peopleView, personHistory } from '../model/people.js';
import { SourceError } from '../model/source.js';
import type { PersonItem } from '../model/source-people.js';
import { fakeSource } from '../testing/fake-source.js';
import { fakeUser } from '../testing/fake-parts.js';
import { renderPeople } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  // Their own chunks: load them here, not within a find's second.
  await Promise.all([import('./people.js'), import('./set-password.js'), import('./confirm.js')]);
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

beforeEach(() => {
  localStorage.clear();
});

const people = (): PersonItem[] => [
  {
    ...fakeUser,
    roles: ['admin'],
    status: 'active',
    last_seen_at: '2026-12-23T09:30:12Z',
    link: null,
  },
  {
    id: 'p2',
    email: 'dan@acme.test',
    full_name: null,
    roles: ['buyer', 'requester'],
    status: 'invited',
    last_seen_at: null,
    link: { kind: 'invite', expires_at: '2026-12-30T08:00:00Z' },
  },
  {
    id: 'p3',
    email: 'eve@acme.test',
    full_name: 'Eve Ex',
    roles: ['approver'],
    status: 'deactivated',
    last_seen_at: '2026-11-01T12:00:00Z',
    link: null,
  },
];

async function open(o: { mail?: boolean } = {}) {
  const items = people();
  const source = fakeSource({
    model,
    roles: ['admin'],
    signedIn: true,
    people: items,
    ...(o.mail ? { peopleMail: true } : {}),
  });
  render(<App source={source} initialPath="/" />);
  await userEvent.click(await screen.findByRole('link', { name: 'People' }));
  await screen.findByRole('table', { name: 'People' });
  return items;
}
const row = (text: string) =>
  screen.getAllByRole('row').find((r) => r.textContent.includes(text)) as HTMLElement;
const more = async (name: string, item: string) => {
  await userEvent.click(screen.getByRole('button', { name: `More for ${name}` }));
  await userEvent.click(await screen.findByRole('menuitem', { name: item }));
};

describe('people screen (faz-20/02b)', () => {
  it('adds a person and shows the link once', async () => {
    await open();
    expect(row('dan@').textContent).toContain('invitedlink until 2026-12-30 08:00 UTCnever');
    await userEvent.click(screen.getByRole('button', { name: 'Add person' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Add person' }));
    expect(dialog.getByRole('button', { name: 'Add' })).toHaveProperty('disabled', true);
    await userEvent.type(dialog.getByLabelText('Email'), 'dan@acme.test');
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Buyer' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Add' }));
    expect(await dialog.findByText('This person is already in the list.')).toBeTruthy();
    await userEvent.clear(dialog.getByLabelText('Email'));
    await userEvent.type(dialog.getByLabelText('Email'), 'fay@acme.test');
    // The first of the app until the admin chooses (faz-38/05b).
    const reads = dialog.getByRole('combobox', { name: 'Language' });
    expect(reads).toHaveProperty('value', 'en');
    await userEvent.selectOptions(reads, 'tr');
    await userEvent.click(dialog.getByRole('button', { name: 'Add' }));
    expect((await screen.findByLabelText('password link')).textContent).toBe(
      `${location.origin}/set-password#sdl_fake1`,
    );
    await waitFor(() => expect(row('fay@').textContent).toContain('Buyer'));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(/sdl_/)).toBeNull();
  });

  it('says where an emailed link went', async () => {
    await open({ mail: true });
    await more('dan@acme.test', 'New invitation link');
    expect((await screen.findByRole('status')).textContent).toContain(
      'A link to choose a password was emailed to dan@acme.test.',
    );
    expect(screen.queryByText(/sdl_/)).toBeNull();
  });

  it('changes roles, deactivates, activates and tells the history', async () => {
    const items = await open();
    await userEvent.click(within(row('dan@')).getByRole('button', { name: 'Roles' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Roles of dan@acme.test' }));
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Buyer' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(items[1]!.roles).toEqual(['requester']));
    await waitFor(() => expect(row('dan@').textContent).not.toContain('Buyer'));

    await more('dan@acme.test', 'Deactivate');
    const off = within(await screen.findByRole('dialog', { name: 'Deactivate dan@acme.test?' }));
    await userEvent.click(off.getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(row('dan@').textContent).toContain('deactivated'));
    await more('dan@acme.test', 'Activate');
    await waitFor(() => expect(row('dan@').textContent).not.toContain('deactivated'));

    await more('dan@acme.test', 'History');
    const history = await screen.findByRole('dialog', { name: 'History of dan@acme.test' });
    const lines = await within(history).findAllByRole('listitem');
    expect(lines.map((l) => l.querySelector('p')!.textContent)).toEqual([
      'activated',
      'deactivated',
      'roles: Buyer, Requester → Requester',
    ]);
    expect(lines[0]!.textContent).toContain('Rita Requester · 2026-12-23 10:00 UTC');
  });

  it('keeps the last admin and says why', async () => {
    await open();
    await more('Rita Requester', 'Deactivate');
    const off = within(await screen.findByRole('dialog', { name: 'Deactivate Rita Requester?' }));
    await userEvent.click(off.getByRole('button', { name: 'Deactivate' }));
    expect(await off.findByText(/^This is the last admin\./)).toBeTruthy();
  });

  it('shows cards on a phone', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      const source = fakeSource({ model, roles: ['admin'], signedIn: true, people: people() });
      render(<App source={source} initialPath="/admin/people" />);
      const list = await screen.findByRole('list', { name: 'People' });
      expect(within(list).getAllByRole('listitem')).toHaveLength(3);
      expect(screen.queryByRole('table')).toBeNull();
      expect(within(list).getByRole('button', { name: 'More for Eve Ex' })).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('is hidden from users without the admin role', async () => {
    const source = fakeSource({ model, roles: ['buyer'], signedIn: true });
    render(<App source={source} initialPath="/admin/people" />);
    await screen.findByRole('navigation', { name: 'Main navigation' });
    expect(screen.queryByRole('link', { name: 'People' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'People' })).toBeNull();
  });

  it('calls roles what the app calls them (D-376)', () => {
    const app = { role_labels: { admin: { en: 'Owner', tr: 'Sahip' } } };
    const data = {
      people: [{ ...people()[0]!, roles: ['admin', 'stock_keeper'] }],
      roles: [],
      links: true,
    };
    const roles = (lang: 'en' | 'tr') => peopleView(data, lang, app).rows.map((r) => r.roles);
    expect(roles('en')).toEqual(['Owner, Stock keeper']);
    expect(roles('tr')).toEqual(['Sahip, Stock keeper']);
    expect(peopleView(data, 'tr').rows[0]!.roles).toBe('Yönetici, Stock keeper');
  });

  it('dumps to text in both languages', () => {
    const data = { people: people(), roles: ['buyer'], links: true };
    expect(renderPeople(peopleView(data, 'en'))).toMatchInlineSnapshot(`
      "[people] People · 3
      | Name           | Email          | Roles            | Status                                    | Last used            |
      | Rita Requester | rita@acme.test | Admin            | active                                    | 2026-12-23 09:30 UTC |
      | dan@acme.test  | dan@acme.test  | Buyer, Requester | invited (link until 2026-12-30 08:00 UTC) | never                |
      | Eve Ex         | eve@acme.test  | Approver         | deactivated                               | 2026-11-01 12:00 UTC |
      actions: add person, roles, new link, history, deactivate, activate"
    `);
    expect(renderPeople(peopleView({ ...data, links: false }, 'tr'))).toMatchInlineSnapshot(`
      "[people] Kişiler · 3
      | Ad             | E-posta        | Roller           | Durum        | Son kullanım         |
      | Rita Requester | rita@acme.test | Yönetici         | etkin        | 2026-12-23 09:30 UTC |
      | dan@acme.test  | dan@acme.test  | Buyer, Requester | davet edildi | hiç                  |
      | Eve Ex         | eve@acme.test  | Approver         | devre dışı   | 2026-11-01 12:00 UTC |
      actions: add person, roles, history, deactivate, activate"
    `);
    const entry = { id: 'h1', at: '2026-12-23T10:00:00Z', user_id: null };
    expect(
      personHistory(
        [
          { ...entry, action: 'update', changes: { password: [null, 'set'] } },
          { ...entry, action: 'insert', changes: { email: [null, 'x'], roles: [null, ['buyer']] } },
        ],
        [],
        'tr',
      ).map((e) => `${e.who}: ${e.what}`),
    ).toEqual(['Sistem: şifre belirlendi', 'Sistem: eklendi: Buyer']);
  });
});

describe('password link (faz-20/02b)', () => {
  it('refuses a short password and a link that does not work', async () => {
    const source = fakeSource({ model, roles: ['buyer'], people: people() });
    const { path } = await source.people!.link('p2');
    const first = render(<App source={source} initialPath={path!} />);
    await userEvent.type(await screen.findByLabelText('New password'), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Set password' }));
    expect(await screen.findByText(/^Use 10 to 200 characters/)).toBeTruthy();
    expect(screen.getByLabelText('New password')).toHaveProperty('type', 'password');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show password' }));
    expect(screen.getByLabelText('New password')).toHaveProperty('type', 'text');
    first.unmount();

    for (const bad of ['/set-password#sdl_gone', '/set-password']) {
      const r = render(<App source={source} initialPath={bad} />);
      expect(await screen.findByText(/^This link was already used/)).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Back to sign-in' }));
      expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
      r.unmount();
    }
  });

  it('asks for a link on the sign-in page only when it can be emailed', async () => {
    const without = render(
      <App source={fakeSource({ model, roles: [], people: [] })} initialPath="/" />,
    );
    await screen.findByLabelText('Password');
    expect(screen.queryByRole('button', { name: 'Forgot password?' })).toBeNull();
    without.unmount();

    const source = fakeSource({ model, roles: [], people: [], peopleMail: true });
    const asked = vi.spyOn(source, 'forgotPassword');
    render(<App source={source} initialPath="/" />);
    await userEvent.type(await screen.findByLabelText('Email'), 'dan@acme.test');
    await userEvent.click(await screen.findByRole('button', { name: 'Forgot password?' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send link' }));
    expect((await screen.findByRole('status')).textContent).toBe(
      'If dan@acme.test has an account, an email is on its way. Its link works for one hour.',
    );
    expect(asked).toHaveBeenCalledWith('dan@acme.test');
    await userEvent.click(screen.getByRole('button', { name: 'Back to sign-in' }));
    expect(await screen.findByLabelText('Password')).toBeTruthy();
  });

  it('goes on after the password that the server asks for (faz-26/05b)', async () => {
    const source = fakeSource({ model, roles: ['admin'], signedIn: true, people: people() });
    let sure = false;
    const link = source.people!.link.bind(source.people);
    const stale = () =>
      new SourceError(403, [{ target: 'session', code: 'AU018', message: 'confirm' }]);
    source.confirm = {
      asks: async () => ({ password: true, code: false }),
      give: async ({ password }) => {
        if (password !== 'right')
          throw new SourceError(400, [{ target: 'password', code: 'AP001', message: 'wrong' }]);
        sure = true;
      },
    };
    // As the HTTP source does it.
    source.people!.link = async (id) => {
      if (!sure && !(await source.confirm!.ask!())) throw stale();
      return link(id);
    };
    render(<App source={source} initialPath="/admin/people" />);
    await screen.findByRole('table', { name: 'People' });
    // Somebody's own menu has neither: the account page asks for the old password.
    await userEvent.click(screen.getByRole('button', { name: 'More for Rita Requester' }));
    expect((await screen.findAllByRole('menuitem')).map((i) => i.textContent)).not.toContain(
      'New password link',
    );
    await userEvent.keyboard('{Escape}');
    const again = async () => {
      await more('dan@acme.test', 'New invitation link');
      return within(await screen.findByRole('dialog', { name: 'Is it you?' }));
    };
    await userEvent.click((await again()).getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Nothing was changed: it needs your password.')).toBeTruthy();
    const dialog = await again();
    await userEvent.type(await dialog.findByLabelText('Your password'), 'wrong{Enter}');
    expect(await dialog.findByText('The password is wrong.')).toBeTruthy();
    await userEvent.clear(dialog.getByLabelText('Your password'));
    await userEvent.type(dialog.getByLabelText('Your password'), 'right{Enter}');
    expect(await screen.findByLabelText('password link')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Is it you?' })).toBeNull();
  });
});
