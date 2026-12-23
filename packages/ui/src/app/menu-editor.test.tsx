// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addGroupOps,
  groupOps,
  menuChoices,
  menuOf,
  moveGroupOps,
  moveItemOps,
  putOnMenuOps,
  removeGroupOps,
  renderMenu,
} from '../model/menu-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const appYaml = readFileSync(resolve(APP, 'views/_app.yaml'), 'utf8');
const itemYaml = readFileSync(resolve(APP, 'objects/item.yaml'), 'utf8');
let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(APP)).model!;
});
beforeEach(() => {
  localStorage.clear();
});

describe('menu model', () => {
  const menu = menuOf(appYaml, 'tr')!;

  it('reads groups and items', () => {
    expect(menu.map((g) => [g.label, g.labelMap, g.items])).toEqual([
      ['', false, ['page:overview']],
      ['Satınalma', true, ['purchase_request', 'purchase_order']],
      ['Ana veriler', true, ['supplier', 'contact', 'item']],
    ]);
    expect(menuOf('pages: {}\n')).toBeUndefined();
    expect(menuChoices(['a'], ['home'])).toEqual(['a', 'page:home']);
  });

  it('turns edits into ops', () => {
    expect(groupOps(menu[1]!, { label: 'Alım', items: ['purchase_order'] }, 'tr')).toEqual([
      { at: 'menu.1.group.tr', set: 'Alım' },
      { at: 'menu.1.items', set: ['purchase_order'] },
    ]);
    expect(groupOps(menu[0]!, { label: 'Start' })).toEqual([{ at: 'menu.0.group', set: 'Start' }]);
    expect(groupOps(menu[1]!, { label: '' })).toEqual([{ at: 'menu.1.group', remove: true }]);
    expect(groupOps(menu[0]!, { roles: ['buyer'] })).toEqual([
      { at: 'menu.0.roles', set: ['buyer'] },
    ]);
    expect(groupOps({ ...menu[0]!, roles: ['buyer'] }, { roles: [] })).toEqual([
      { at: 'menu.0.roles', remove: true },
    ]);
    expect(groupOps(menu[0]!, { items: [] })).toMatch(/remove the group/);
    expect(moveItemOps(menu, 'item', 2, 1)).toEqual([
      { at: 'menu.2.items', set: ['supplier', 'contact'] },
      { at: 'menu.1.items', set: ['purchase_request', 'purchase_order', 'item'] },
    ]);
    expect(moveItemOps(menu, 'page:overview', 0, 1)).toMatch(/last item/);
    expect(addGroupOps(menu, 'Reports', 'page:home')).toEqual([
      { at: 'menu.-', set: { group: 'Reports', items: ['page:home'] } },
    ]);
    expect(addGroupOps(menu, '', 'item')).toEqual([
      { at: 'menu.2.items', set: ['supplier', 'contact'] },
      { at: 'menu.-', set: { items: ['item'] } },
    ]);
    expect(addGroupOps(undefined, 'All', 'item')).toEqual([
      { at: 'menu', set: [{ group: 'All', items: ['item'] }] },
    ]);
    expect(addGroupOps(menu, 'x', '')).toMatch(/pick a first item/);
    expect(removeGroupOps(menu, 0)).toEqual([{ at: 'menu.0', remove: true }]);
    expect(removeGroupOps([menu[0]!], 0)).toEqual([{ at: 'menu', remove: true }]);
    expect(moveGroupOps(2, -1)).toEqual([{ at: 'menu.2', move: -1 }]);
    expect(putOnMenuOps(menu, 'page:home')).toEqual([{ at: 'menu.2.items.-', set: 'page:home' }]);
    expect(putOnMenuOps(menu, 'item')).toEqual([]);
    expect(putOnMenuOps(undefined, 'x')).toEqual([{ at: 'menu', set: [{ items: ['x'] }] }]);
  });

  it('renders as text with messages on their group', () => {
    const line = appYaml.split('\n').findIndex((l) => l.includes('Master data')) + 1;
    const own = menuOf(appYaml, 'en', [
      {
        file: 'views/_app.yaml',
        line: line + 1,
        code: 'VW006',
        message: "unknown menu item 'x'",
        hint: '',
      },
    ]);
    expect(renderMenu(own, menuChoices(['item', 'supplier'], ['home', 'overview']))).toBe(
      [
        'menu:',
        '  (no heading): page:overview',
        '  "Buying": purchase_request, purchase_order',
        '  "Master data": supplier, contact, item',
        `    ! ${line + 1} VW006 unknown menu item 'x'`,
        '  not on the menu: page:home',
      ].join('\n'),
    );
    expect(renderMenu(undefined)).toBe('menu: default (every object)');
  });
});

describe('menu editor screen', () => {
  function setup(files: Record<string, string>, path: string) {
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      studio: { ok: true, summary: 'ok purchasing', diagnostics: [] },
      studioFiles: files,
    });
    render(<App source={source} initialPath={path} />);
  }
  const ready = (region: HTMLElement) =>
    waitFor(() =>
      expect(within(region).getByRole('button', { name: 'Add group' })).toHaveProperty(
        'disabled',
        false,
      ),
    );

  it('moves an item, adds a group and saves the menu', async () => {
    const files = { 'views/_app.yaml': appYaml };
    setup(files, '/studio');
    await userEvent.click(await screen.findByRole('link', { name: 'Menu' }));
    const region = await screen.findByRole('region', { name: 'Menu' });
    const g3 = within(region).getByRole('group', { name: 'Group 3' });
    await userEvent.selectOptions(
      within(g3).getByRole('combobox', { name: 'item Move to…' }),
      'Buying',
    );
    expect(await within(region).findByText('2 unsaved changes')).toBeTruthy();
    await ready(region);
    await userEvent.click(
      within(region).getByRole('checkbox', { name: 'Group 3 Shown to approver' }),
    );
    expect(await within(region).findByText('3 unsaved changes')).toBeTruthy();
    await ready(region);
    await userEvent.type(
      within(region).getByRole('textbox', { name: 'New group heading' }),
      'Start',
    );
    await userEvent.selectOptions(
      within(region).getByRole('combobox', { name: 'First item…' }),
      'page:home',
    );
    await userEvent.click(within(region).getByRole('button', { name: 'Add group' }));
    expect(await within(region).findByRole('group', { name: 'Group 4' })).toBeTruthy();
    await waitFor(() =>
      expect(within(region).getByRole('button', { name: 'Save' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await userEvent.click(within(region).getByRole('button', { name: 'Save' }));
    expect(await within(region).findByText('Saved.')).toBeTruthy();
    expect(menuOf(files['views/_app.yaml'])!.map((g) => g.items)).toEqual([
      ['page:overview'],
      ['purchase_request', 'purchase_order', 'item'],
      ['supplier', 'contact'],
      ['page:home'],
    ]);
  });

  it('puts an object on the menu from its editor', async () => {
    const files = {
      'views/_app.yaml': appYaml.replace('[supplier, contact, item]', '[supplier, contact]'),
      'objects/item.yaml': itemYaml,
    };
    setup(files, '/studio/object/item');
    await userEvent.click(await screen.findByRole('button', { name: 'Put on the menu' }));
    await waitFor(() =>
      expect(menuOf(files['views/_app.yaml'])![2]!.items).toEqual(['supplier', 'contact', 'item']),
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Put on the menu' })).toBeNull(),
    );
  });
});
