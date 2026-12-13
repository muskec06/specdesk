// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addListViewOps,
  listOps,
  listSettings,
  objectViews,
  removeViewOps,
  renderViews,
  viewRoute,
} from '../model/view-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const viewsYaml = readFileSync(resolve(APP, 'views/item.yaml'), 'utf8');
const itemYaml = readFileSync(resolve(APP, 'objects/item.yaml'), 'utf8');
let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(APP)).model!;
});
beforeEach(() => {
  localStorage.clear();
});

describe('view editor model', () => {
  it('reads the views with labels and lines, and a list view settings', () => {
    const { object, views } = objectViews(viewsYaml, 'tr');
    expect(object).toBe('item');
    expect(views.map((v) => `${v.name}:${v.type}`)).toEqual([
      'list:list',
      'form:form',
      'by_unit:kanban',
    ]);
    expect(views[2]!.label).toBe('Birime göre');
    expect(views[1]!.endLine).toBeGreaterThan(views[1]!.line);
    expect(listSettings(viewsYaml, 'list')).toEqual({
      columns: ['item_name', 'item_code', 'unit', 'default_supplier', 'last_price', 'active'],
      sort: [{ field: 'item_code', desc: false }],
      filter: '',
      pageSize: '',
    });
    expect(objectViews('views: [', 'en').error).toBeTruthy();
    expect(viewRoute('item', 'list')).toBe('/item');
    expect(viewRoute('item', 'cheap')).toBe('/item/views/cheap');
  });

  it('turns list edits into minimal ops', () => {
    const cur = listSettings(viewsYaml, 'list');
    expect(listOps('list', cur, { columns: cur.columns, filter: '' })).toEqual([]);
    expect(
      listOps('list', cur, {
        columns: ['item_code', 'item_name'],
        sort: [
          { field: 'last_price', desc: true },
          { field: 'item_code', desc: false },
        ],
        filter: ' active=true ',
        pageSize: '50',
      }),
    ).toEqual([
      { at: 'views.list.columns', set: ['item_code', 'item_name'] },
      { at: 'views.list.sort', set: '-last_price,item_code' },
      { at: 'views.list.filter', set: 'active=true' },
      { at: 'views.list.page_size', set: 50 },
    ]);
    expect(listOps('list', cur, { sort: [] })).toEqual([{ at: 'views.list.sort', remove: true }]);
    const { views } = objectViews(viewsYaml);
    expect(addListViewOps(views, 'cheap', ['item_code'])).toEqual([
      { at: 'views.cheap', set: { type: 'list', columns: ['item_code'] } },
    ]);
    expect(addListViewOps(views, 'form', [])).toBe("'form' already exists");
    expect(addListViewOps(views, 'Bad', [])).toMatch(/lower-case/);
    expect(removeViewOps('by_unit')).toEqual([{ at: 'views.by_unit', remove: true }]);
  });

  it('renders the views as text', () => {
    const { object, views } = objectViews(viewsYaml);
    expect(
      renderViews(object, views, { name: 'list', list: listSettings(viewsYaml, 'list') }),
    ).toBe(
      [
        'views of item:',
        '  list: list',
        '    columns: item_name, item_code, unit, default_supplier, last_price, active',
        '    sort: item_code',
        '  form: form',
        '  by_unit: kanban "By unit"',
      ].join('\n'),
    );
  });
});

/** Waits until the form takes edits again (the dry run of the last edit is back). */
async function ready(views: HTMLElement) {
  await waitFor(() =>
    expect(within(views).getByRole('combobox', { name: 'Sort by…' })).toHaveProperty(
      'disabled',
      false,
    ),
  );
}

describe('view editor screen', () => {
  function setup(files: Record<string, string>) {
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      studio: { ok: true, summary: 'ok purchasing', diagnostics: [] },
      studioFiles: files,
      studioRender: (_path, text, route) => {
        const view = /\/views\/(\w+)$/.exec(route)?.[1] ?? 'list';
        return `${route} | ${listSettings(text, view).columns.join(', ')}`;
      },
    });
    render(<App source={source} initialPath="/studio/view/item" />);
    return source;
  }

  it('shows a column change in the preview before saving, then saves it', async () => {
    const files = { 'views/item.yaml': viewsYaml, 'objects/item.yaml': itemYaml };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    const preview = await within(views).findByLabelText('Preview');
    await waitFor(() => expect(preview.textContent).toMatch(/^\/item \| item_name, item_code/));
    const cols = within(views).getByRole('group', { name: 'Columns' });
    await userEvent.click(within(cols).getByRole('button', { name: 'item_name Remove' }));
    await waitFor(() =>
      expect(within(views).getByLabelText('Preview').textContent).toMatch(/\| item_code/),
    );
    await ready(views);
    await userEvent.selectOptions(
      within(views).getByRole('combobox', { name: 'Add column…' }),
      'description',
    );
    expect(await within(views).findByText('2 unsaved change(s)')).toBeTruthy();
    await waitFor(() =>
      expect(within(views).getByLabelText('Preview').textContent).toBe(
        '/item | item_code, unit, default_supplier, last_price, active, description',
      ),
    );
    expect(files['views/item.yaml']).toBe(viewsYaml);
    await waitFor(() =>
      expect(within(views).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false),
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    expect(listSettings(files['views/item.yaml'], 'list').columns).toEqual([
      'item_code',
      'unit',
      'default_supplier',
      'last_price',
      'active',
      'description',
    ]);
    expect(files['views/item.yaml']).toContain('group_by: unit');
  });

  it('adds a list view and sorts it descending', async () => {
    const files = { 'views/item.yaml': viewsYaml, 'objects/item.yaml': itemYaml };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    await userEvent.type(
      within(views).getByRole('textbox', { name: 'New list view name' }),
      'cheap',
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Add list view' }));
    expect(await within(views).findByRole('tab', { name: /cheap/ })).toBeTruthy();
    await ready(views);
    await userEvent.selectOptions(
      within(views).getByRole('combobox', { name: 'Sort by…' }),
      'last_price',
    );
    await ready(views);
    await userEvent.click(within(views).getByRole('checkbox', { name: 'last_price Descending' }));
    await waitFor(() =>
      expect(within(views).getByLabelText('Preview').textContent).toMatch(/^\/item\/views\/cheap/),
    );
    await waitFor(() =>
      expect(within(views).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false),
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    expect(files['views/item.yaml']).toMatch(/cheap:\s+type: list[\s\S]*sort: -last_price/);
  });
});
