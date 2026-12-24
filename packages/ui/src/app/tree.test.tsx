// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadTree } from '../model/tree.js';
import { newViewOps, openView, renderViews } from '../model/view-editor.js';
import { modelRows } from '../model/object-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderTree } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/inventory')))
    .model!;
});
beforeEach(() => localStorage.clear());

const place = (id: string, name: string, part_of?: string) => ({
  id,
  record_name: name,
  name,
  code: id.toUpperCase(),
  part_of: part_of ?? null,
  version: 1,
});
const places = () => [
  place('m', 'Main'),
  place('a', 'Aisle', 'm'),
  place('s', 'Shelf', 'a'),
  place('n', 'North'),
  place('g', 'Gate', 'gone'),
];

function setup(roles = ['manager']) {
  const source = fakeSource({ model, roles, signedIn: true, records: { warehouse: places() } });
  render(<App source={source} initialPath="/warehouse/views/places" />);
  return source;
}
const rows = () =>
  [...document.querySelectorAll('tr[aria-level]')].map(
    (r) => `${r.getAttribute('aria-level')} ${r.querySelector('a')?.textContent}`,
  );

describe('tree view', () => {
  it('loads a level when its record is opened, and remembers what was open', async () => {
    setup();
    await screen.findByRole('treegrid');
    expect(rows()).toEqual(['1 Gate', '1 Main', '1 North']);
    await userEvent.click(screen.getByRole('button', { name: 'Open Main' }));
    await screen.findByText('Aisle');
    expect(rows()).toEqual(['1 Gate', '1 Main', '2 Aisle', '1 North']);
    expect(screen.getByRole('link', { name: 'New under Main' }).getAttribute('href')).toBe(
      '/warehouse/new?part_of=m',
    );
    // To the record and back.
    await userEvent.click(screen.getByText('Aisle'));
    await waitFor(() => expect(screen.queryByRole('treegrid')).toBeNull());
    cleanup();
    setup();
    await screen.findByText('Aisle');
    await userEvent.click(screen.getByRole('button', { name: 'Close Main' }));
    expect(rows()).toEqual(['1 Gate', '1 Main', '1 North']);
  });

  it('marks records of an old loop at the top, on the screen and in the text', async () => {
    const records = { warehouse: [...places(), place('x', 'Xeno', 'y'), place('y', 'Yard', 'x')] };
    const source = fakeSource({ model, roles: ['manager'], signedIn: true, records });
    render(<App source={source} initialPath="/warehouse/views/places" />);
    await screen.findByRole('treegrid');
    expect(rows()).toEqual(['1 Gate', '1 Main', '1 North', '1 Xeno', '1 Yard']);
    expect(screen.getAllByText('In a loop')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Open Xeno' })).toBeNull();
    const { top, nodes } = await loadTree(source, model, 'warehouse', 'places', '', {
      lang: 'en',
      roles: ['manager'],
    });
    expect(renderTree(top, nodes)).toContain('Xeno (in a loop)');
  });

  it('opens and closes with the arrow keys', async () => {
    setup(['storekeeper']);
    await screen.findByRole('treegrid');
    const row = (name: string) => screen.getByText(name).closest('tr')!;
    row('Main').focus();
    await userEvent.keyboard('{ArrowRight}');
    await screen.findByText('Aisle');
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(row('Aisle'));
    await userEvent.keyboard('{ArrowRight}');
    await screen.findByText('Shelf');
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(row('Shelf'));
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    expect(rows()).toEqual(['1 Gate', '1 Main', '1 North']);
    expect(document.activeElement).toBe(row('Main'));
    // Who may only read makes nothing here.
    expect(screen.queryByRole('link', { name: /New/ })).toBeNull();
  });

  it('lists what a search finds, with the record above', async () => {
    setup();
    await screen.findByRole('treegrid');
    await userEvent.type(screen.getByRole('searchbox'), 'shelf{Enter}');
    await waitFor(() => expect(rows()).toEqual(['1 Shelf']));
    expect(screen.getByRole('row', { name: /Shelf/ }).textContent).toContain('Aisle');
  });

  it('has a text form', async () => {
    const source = fakeSource({
      model,
      roles: ['manager'],
      signedIn: true,
      records: { warehouse: places() },
    });
    const { top, nodes } = await loadTree(
      source,
      model,
      'warehouse',
      'places',
      '',
      { lang: 'en' },
      2,
    );
    expect(renderTree(top, nodes)).toBe(
      [
        '[tree warehouse] 3 of 3 at the top · view places · sort name',
        '| Name          | Code | Address |',
        '| Gate          | G    |         |',
        '| ▾ Main (1)    | M    |         |',
        '|   ▸ Aisle (1) | A    |         |',
        '| North         | N    |         |',
        'actions: new, new under a row',
      ].join('\n'),
    );
  });

  it('is made in the studio where an object links to itself', () => {
    const of = (name: string) => modelRows(model.objects.find((o) => o.name === name)!);
    expect(newViewOps([], '', 'tree', of('warehouse'), 'en', 'warehouse')).toEqual([
      {
        at: 'views.tree',
        set: { type: 'tree', parent: 'part_of', columns: ['code', 'name', 'address'] },
      },
    ]);
    expect(newViewOps([], '', 'tree', of('item'), 'en', 'item')).toMatch(/link field to the same/);
    const text = 'object: warehouse\nviews:\n  t: { type: tree, parent: part_of, sort: name }\n';
    const view = { name: 't', type: 'tree', label: 't', problems: [] } as unknown as Parameters<
      typeof renderViews
    >[1][0];
    expect(renderViews('warehouse', [view], openView(text, 't', 'tree'))).toContain(
      '    parent: part_of\n    sort: name',
    );
  });
});
