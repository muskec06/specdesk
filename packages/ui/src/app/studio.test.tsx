// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { renderStudio, studioModel, type StudioCheck } from '../model/studio.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  // Its own chunk: load it here, not within a find's second.
  await import('./studio.js');
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

beforeEach(() => {
  localStorage.clear();
});

const broken: StudioCheck = {
  ok: false,
  summary: '1 error in 1 file',
  diagnostics: [
    {
      file: 'views/item.yaml',
      line: 4,
      code: 'VW002',
      message: "unknown field 'nope'",
      hint: 'fields: item_code, item_name',
    },
  ],
};

describe('studio model and text dump', () => {
  it('lists items with their error counts and the check', () => {
    const vm = studioModel(model, broken, 'en', { kind: 'view', name: 'item' });
    expect(vm.items.filter((i) => i.errors)).toEqual([
      expect.objectContaining({ kind: 'view', name: 'item', file: 'views/item.yaml', errors: 1 }),
    ]);
    expect(vm.groups[0]!.item?.route).toBe('/studio/view/item');
    // With the app's extend file on disk, the package object is edited there (faz-10/05).
    const ext = studioModel(model, broken, 'en', undefined, ['objects/contact.yaml']);
    expect(ext.items.find((i) => i.name === 'contact')).toMatchObject({
      package: 'contacts@1.0.0',
      source: 'extend',
    });
    expect(renderStudio(vm)).toBe(
      [
        '[studio purchasing] view item',
        'objects: contact [contacts@1.0.0, read-only], item, purchase_order, purchase_request, supplier',
        'views: contact, item (1 error), purchase_order, purchase_request, supplier',
        'pages: activity, catalog, home, overview',
        'app: menu',
        'file: views/item.yaml',
        'check: 1 error in 1 file',
        "  views/item.yaml:4 VW002 unknown field 'nope'",
      ].join('\n'),
    );
  });
});

describe('studio screen', () => {
  it('is reachable from the menu for the studio role and shows check results', async () => {
    const source = fakeSource({ model, roles: ['buyer'], signedIn: true, studio: broken });
    render(<App source={source} initialPath="/" />);
    await userEvent.click(await screen.findByRole('link', { name: 'Studio' }));
    expect(await screen.findByRole('heading', { name: 'Studio' })).toBeTruthy();
    const check = screen.getByRole('region', { name: 'Check' });
    expect(within(check).getByText("unknown field 'nope'")).toBeTruthy();
    expect(within(check).getByText('fields: item_code, item_name')).toBeTruthy();
    await userEvent.click(within(check).getByRole('link', { name: 'views/item.yaml' }));
    expect(await screen.findByText('views/item.yaml', { selector: 'code' })).toBeTruthy();
  });

  it('shows no problems in Turkish', async () => {
    localStorage.setItem('specdesk.prefs', JSON.stringify({ lang: 'tr' }));
    const ok: StudioCheck = { ok: true, summary: 'ok purchasing', diagnostics: [] };
    const source = fakeSource({ model, roles: ['buyer'], signedIn: true, studio: ok });
    render(<App source={source} initialPath="/studio/object/item" />);
    expect(await screen.findByText('Sorun yok')).toBeTruthy();
    expect(screen.getByText('objects/item.yaml', { selector: 'code' })).toBeTruthy();
  });

  it('lists missing translations as warnings', async () => {
    const warned: StudioCheck = {
      ok: true,
      summary: 'ok purchasing; 1 warning',
      diagnostics: [],
      warnings: [
        {
          file: 'objects/item.yaml',
          line: 2,
          code: 'IN001',
          message: "label has no 'tr' text",
          hint: 'add the language',
        },
      ],
    };
    const source = fakeSource({ model, roles: ['buyer'], signedIn: true, studio: warned });
    render(<App source={source} initialPath="/studio" />);
    expect(await screen.findByText('Warnings (1)')).toBeTruthy();
    expect(screen.getByText('No problems')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'objects/item.yaml' }).getAttribute('href')).toBe(
      '/studio/object/item',
    );
    expect(screen.getByText(/label has no 'tr' text/)).toBeTruthy();
  });

  it('is hidden and redirects without the studio', async () => {
    const source = fakeSource({ model, roles: ['buyer'], signedIn: true });
    render(<App source={source} initialPath="/studio" />);
    expect(await screen.findByRole('link', { name: 'Home' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Studio' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Studio' })).toBeNull();
  });
});
