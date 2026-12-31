// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The studio flow through the real UI, HTTP adapter and `serve --studio` (faz-7/09): create an
 * object, add a field, apply, edit the list view, insert a record and add a KPI.
 */
import { configure, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, inject, it } from 'vitest';
import { App } from '../app/app.js';
import { createHttpSource } from '../model/http-source.js';
import { PASSWORD } from './users.js';

// A save loads the spec, the migration plan and every open query again; on a busy CI machine that
// took over 10 s (faz-17/04b2).
configure({ asyncUtilTimeout: 30_000 });

beforeEach(() => {
  localStorage.clear();
});

/** The HTTP source with its own cookie jar (Node's fetch keeps no cookies). */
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
  return createHttpSource({ baseUrl: `${inject('studioUrl')}/api/v1`, fetch: doFetch });
}

const nav = () => screen.getByRole('navigation', { name: 'Main navigation' });
const studioLink = (group: string, name: string) =>
  within(screen.getByRole('group', { name: group })).getByRole('link', { name });

async function save(region: HTMLElement) {
  await waitFor(() =>
    expect(within(region).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false),
  );
  await userEvent.click(within(region).getByRole('button', { name: 'Save' }));
  expect(await within(region).findByText('Saved.')).toBeTruthy();
}

describe('studio flow over HTTP', () => {
  it('builds a book object, migrates, edits its list, adds a record and a KPI', async () => {
    render(<App source={browser()} initialPath="/" />);
    await userEvent.type(await screen.findByLabelText('Email'), 'sam@example.com');
    await userEvent.type(screen.getByLabelText('Password'), PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Home', level: 1 });

    // 1. A new object from the new object form.
    await userEvent.click(within(nav()).getByRole('link', { name: 'Studio' }));
    const form = await screen.findByRole('form', { name: 'New object' });
    await userEvent.type(within(form).getByRole('textbox', { name: 'Object name' }), 'book');
    const name = (n: number) => within(form).getByRole('textbox', { name: `New field ${n} Name` });
    await userEvent.clear(name(1));
    await userEvent.type(name(1), 'Title');
    await userEvent.type(name(2), 'Pages');
    await userEvent.selectOptions(
      within(form).getByRole('combobox', { name: 'New field 2 Type' }),
      'int',
    );
    for (const box of within(form).getAllByRole('checkbox', { name: /^May change it/ }))
      await userEvent.click(box);
    await userEvent.click(within(form).getByRole('button', { name: 'Create object' }));

    // 2. One more field, saved.
    const fields = await screen.findByRole('region', { name: 'Fields' });
    await userEvent.type(within(fields).getByRole('textbox', { name: 'New field 1 Name' }), 'isbn');
    await userEvent.click(within(fields).getByRole('button', { name: 'Add fields' }));
    await save(fields);

    // 3. The database is behind the spec: apply from the banner.
    const db = await screen.findByRole('region', { name: 'Database' });
    await userEvent.click(await within(db).findByRole('button', { name: 'Apply' }));
    expect((await within(db).findByRole('status')).textContent).toMatch(/^Applied:/);
    expect(await within(nav()).findByRole('link', { name: 'Book' })).toBeTruthy();

    // 4. The list view shows the new field (live: no migration needed).
    await userEvent.click(studioLink('Views', 'Book'));
    // Views start on request with the fields there are now (faz-19/04).
    await userEvent.click(await screen.findByRole('button', { name: 'Start with a list view' }));
    // The start screen is a region of the same name: wait for the editor's own control.
    await userEvent.selectOptions(
      await screen.findByRole('combobox', { name: 'Sort by…' }),
      'isbn',
    );
    const views = screen.getByRole('region', { name: 'Views' });
    await save(views);

    // 5. A record through the app.
    await userEvent.click(within(nav()).getByRole('link', { name: 'Book' }));
    await userEvent.click(await screen.findByRole('button', { name: 'New Book' }));
    await userEvent.type(await screen.findByLabelText(/^Title/), 'Dune');
    await userEvent.type(screen.getByLabelText(/^Isbn/), '978-0441013593');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    // Saved: the form now offers Delete (the first text field is the title).
    expect(await screen.findByRole('button', { name: 'Delete' })).toBeTruthy();
    await userEvent.click(within(nav()).getByRole('link', { name: 'Book' }));
    expect(await screen.findByRole('columnheader', { name: /Isbn/ })).toBeTruthy();
    expect(await screen.findByText('978-0441013593')).toBeTruthy();

    // 6. A KPI on the overview dashboard.
    await userEvent.click(within(nav()).getByRole('link', { name: 'Studio' }));
    await screen.findByRole('group', { name: 'Pages' });
    await userEvent.click(studioLink('Pages', 'Overview'));
    const blocks = await screen.findByRole('region', { name: 'Blocks' });
    await userEvent.selectOptions(
      within(blocks).getByRole('combobox', { name: 'Add block for…' }),
      'book',
    );
    const kpi = await within(blocks).findByRole('group', { name: 'Block 6 (Figure)' });
    await waitFor(() =>
      expect(within(kpi).getByRole('textbox', { name: 'Block 6 (Figure) Title' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    const label = within(kpi).getByRole('textbox', { name: 'Block 6 (Figure) Title' });
    await userEvent.clear(label);
    await userEvent.type(label, 'Books');
    await userEvent.tab();
    // The frame of the real screen needs a browser (scripts/ui-preview.mjs); here its text.
    await userEvent.click(within(blocks).getByRole('button', { name: 'Text' }));
    await waitFor(() =>
      expect(within(blocks).getByLabelText('Preview').textContent).toMatch(/^# Books: \d+$/m),
    );
    await save(blocks);
    await userEvent.click(within(nav()).getByRole('link', { name: 'Overview' }));
    const card = await screen.findByRole('link', { name: /^Books/ });
    expect(card.textContent).toBe('Books1');
  }, 120_000);

  it('makes two linked objects with their rows from two sheets (faz-25/03b)', async () => {
    // A slow model: the links to the new objects must wait for it.
    const source = browser();
    const spec = source.spec.bind(source);
    source.spec = async () => {
      await new Promise((r) => setTimeout(r, 1500));
      return spec();
    };
    render(<App source={source} initialPath="/studio" />);
    await userEvent.type(await screen.findByLabelText('Email'), 'sam@example.com');
    await userEvent.type(screen.getByLabelText('Password'), PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const form = await screen.findByRole('form', { name: 'From a sheet' });
    const sheet = (name: string, text: string) => new File([text], name, { type: 'text/csv' });
    await userEvent.upload(within(form).getByLabelText(/^From a sheet/), [
      sheet(
        'visits.csv',
        'Visit no;Place;Day;Hours;Memo\nV1;Oslo;24.12.2026;2;x\nV2;Bergen;1.1.2027;3;\n',
      ),
      sheet('places.csv', 'Name;Fee\nOslo;1.250,50\nBergen;90,00\nMolde;10,00\n'),
    ]);
    const places = await within(form).findByRole('table', { name: 'Places' });
    expect(within(places).getByLabelText<HTMLSelectElement>('Fee Type').value).toBe('money');
    const visits = within(form).getByRole('table', { name: 'Visits' });
    expect(within(visits).getByLabelText('Place Type').textContent).toContain('→ Places');
    await userEvent.click(within(visits).getByRole('checkbox', { name: 'Take Memo' }));
    await userEvent.selectOptions(within(visits).getByLabelText('Hours Type'), 'decimal');
    // The link follows the new name.
    const label = within(form).getAllByRole('textbox', { name: 'Object name' })[0]!;
    await userEvent.clear(label);
    await userEvent.type(label, 'Town');
    const create = () => within(form).getByRole('button', { name: 'Create 2 objects with 5 rows' });
    expect(create()).toHaveProperty('disabled', true);
    for (const box of within(form).getAllByRole('checkbox', { name: /^May change it/ }))
      await userEvent.click(box);
    await userEvent.click(create());
    expect((await within(form).findByRole('status')).textContent).toMatch(/^Done/);
    // The screens are read again before the form is free; leaving earlier outlives the test.
    await waitFor(
      () => expect(within(form).getByLabelText(/^From a sheet/)).toHaveProperty('disabled', false),
      {
        timeout: 20_000,
      },
    );
    await userEvent.click(within(form).getByRole('link', { name: 'Visits' }));
    expect(await screen.findByRole('link', { name: 'Oslo' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: /Memo/ })).toBeNull();
  }, 60_000);
});
