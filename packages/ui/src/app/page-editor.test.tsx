// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addBlockOps,
  blockOps,
  moveBlockOps,
  newPageOps,
  pageNames,
  pageOf,
  removeBlockOps,
  renderPage,
} from '../model/page-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const appYaml = readFileSync(resolve(APP, 'views/_app.yaml'), 'utf8');
let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(APP)).model!;
});
beforeEach(() => {
  localStorage.clear();
});

describe('page editor model', () => {
  const home = pageOf(appYaml, 'home', 'tr')!;
  const overview = pageOf(appYaml, 'overview')!;

  it('reads blocks with their settings in the language', () => {
    expect(pageNames(appYaml)).toEqual(['home', 'overview']);
    expect(home).toMatchObject({ type: 'page', label: 'Ana sayfa', labelMap: true });
    expect(home.blocks.map((b) => b.kind)).toEqual(['text', 'links', 'kpi', 'kpi', 'list']);
    expect(home.blocks[0]!.settings['text']).toMatch(/^# Satınalma/);
    expect(home.blocks[1]!.settings['links']).toBe(
      'Yeni talep | /purchase_request/new\nAcil talep | /purchase_request/new?reason=Urgent\nGenel bakış | /p/overview',
    );
    expect(home.blocks[2]!.settings).toMatchObject({
      label: 'Onay bekleyen talepler',
      object: 'purchase_request',
      measure: 'count',
      filter: 'status=submitted',
      width: '',
    });
    expect(home.blocks[2]!.maps).toEqual(['label']);
    expect(home.blocks[1]!.maps).toEqual(['links.0', 'links.1', 'links.2']);
    expect(pageOf(appYaml, 'nope')).toBeUndefined();
  });

  it('turns setting edits into ops', () => {
    const kpi = home.blocks[2]!;
    expect(blockOps('home', kpi, 'label', 'Onaylanacaklar', 'tr')).toEqual([
      { at: 'pages.home.blocks.2.kpi.label.tr', set: 'Onaylanacaklar' },
    ]);
    expect(blockOps('home', kpi, 'width', '2')).toEqual([
      { at: 'pages.home.blocks.2.kpi.width', set: 2 },
    ]);
    expect(blockOps('home', kpi, 'width', 'x')).toMatch(/whole number/);
    expect(blockOps('home', kpi, 'filter', '')).toEqual([
      { at: 'pages.home.blocks.2.kpi.filter', remove: true },
    ]);
    expect(blockOps('home', kpi, 'measure', 'count')).toEqual([]);
    expect(blockOps('home', home.blocks[0]!, 'text', '# Buying', 'en')).toEqual([
      { at: 'pages.home.blocks.0.text.en', set: '# Buying' },
    ]);
    const links = home.blocks[1]!;
    expect(
      blockOps(
        'home',
        links,
        'links',
        'Talep | /purchase_request/new\nAcil talep | /purchase_request/new?reason=Urgent',
        'tr',
      ),
    ).toEqual([
      { at: 'pages.home.blocks.1.links.0.label.tr', set: 'Talep' },
      { at: 'pages.home.blocks.1.links.2', remove: true },
    ]);
    expect(
      blockOps('home', links, 'links', `${links.settings['links']}\nItems | /item`, 'tr'),
    ).toEqual([{ at: 'pages.home.blocks.1.links.-', set: { label: 'Items', to: '/item' } }]);
    expect(blockOps('home', links, 'links', 'no route')).toMatch(/label \| \/route/);
  });

  it('adds, moves and removes blocks and pages', () => {
    expect(addBlockOps('overview', 'kpi', 'item')).toEqual([
      {
        at: 'pages.overview.blocks.-',
        set: { kpi: { object: 'item', measure: 'count', label: 'Count' } },
      },
    ]);
    expect(addBlockOps('overview', 'chart', '')).toMatch(/pick an object/);
    expect(addBlockOps('overview', 'text', '', 'tr')).toEqual([
      { at: 'pages.overview.blocks.-', set: { text: 'Yeni metin' } },
    ]);
    expect(moveBlockOps('overview', 3, -1)).toEqual([{ at: 'pages.overview.blocks.3', move: -1 }]);
    expect(removeBlockOps('overview', overview, 7)).toEqual([
      { at: 'pages.overview.blocks.7', remove: true },
    ]);
    expect(removeBlockOps('x', { ...overview, blocks: [overview.blocks[0]!] }, 0)).toMatch(
      /needs a block/,
    );
    expect(newPageOps(appYaml, 'stock', 'dashboard')).toEqual([
      { at: 'pages.stock', set: { type: 'dashboard', blocks: [{ text: 'New text' }] } },
    ]);
    expect(newPageOps(appYaml, 'home', 'page')).toBe("'home' already exists");
  });

  it('puts check messages on the block they point at and renders text', () => {
    const bad = appYaml.replace(
      '      - list:\n          object: purchase_request\n          limit: 5',
      '      - lst:\n          object: purchase_request\n          limit: 5',
    );
    const line = bad.split('\n').findIndex((l) => l.includes('- lst:')) + 1;
    const info = pageOf(bad, 'home', 'en', [
      { file: 'views/_app.yaml', line, code: 'VW007', message: "unknown block 'lst'", hint: '' },
    ])!;
    expect(info.blocks[4]).toMatchObject({ kind: '', problems: [{ code: 'VW007' }] });
    expect(blockOps('home', info.blocks[4]!, 'label', 'x')).toMatch(/YAML source/);
    expect(renderPage(info).split('\n').slice(-2)).toEqual([
      '  5. unknown ?',
      `    ! ${line} VW007 unknown block 'lst'`,
    ]);
    expect(renderPage(overview).split('\n')[0]).toBe('page overview: dashboard "Overview"');
  });
});

describe('page editor screen', () => {
  function setup(files: Record<string, string>, path: string) {
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      studio: { ok: true, summary: 'ok purchasing', diagnostics: [] },
      studioFiles: files,
      studioRender: (_path, text, route) => {
        const page = pageOf(text, route.slice(3));
        return page ? renderPage(page) : `no page ${route}`;
      },
    });
    render(<App source={source} initialPath={path} />);
  }

  it('adds a KPI that shows in the preview and is written to the file', async () => {
    const files = { 'views/_app.yaml': appYaml };
    setup(files, '/studio/page/overview');
    const blocks = await screen.findByRole('region', { name: 'Blocks' });
    await userEvent.selectOptions(
      within(blocks).getByRole('combobox', { name: 'Object…' }),
      'item',
    );
    await userEvent.click(within(blocks).getByRole('button', { name: 'Add block' }));
    const kpi = await within(blocks).findByRole('group', { name: 'Block 9 (kpi)' });
    await waitFor(() =>
      expect(within(kpi).getByRole('textbox', { name: 'Block 9 (kpi) label' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    const label = within(kpi).getByRole('textbox', { name: 'Block 9 (kpi) label' });
    await userEvent.clear(label);
    await userEvent.type(label, 'Items');
    await userEvent.tab();
    await waitFor(() =>
      expect(within(blocks).getByLabelText('Preview').textContent).toContain(
        '9. kpi label=Items object=item measure=count',
      ),
    );
    expect(files['views/_app.yaml']).toBe(appYaml);
    await waitFor(() =>
      expect(within(blocks).getByRole('button', { name: 'Save' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await userEvent.click(within(blocks).getByRole('button', { name: 'Save' }));
    expect(await within(blocks).findByText('Saved.')).toBeTruthy();
    expect(pageOf(files['views/_app.yaml'], 'overview')!.blocks[8]!.settings).toMatchObject({
      label: 'Items',
      object: 'item',
      measure: 'count',
    });
  });

  it('creates a page and opens it', async () => {
    const files = { 'views/_app.yaml': appYaml };
    setup(files, '/studio');
    const form = await screen.findByRole('form', { name: 'New page' });
    await userEvent.type(within(form).getByRole('textbox', { name: 'Page name' }), 'stock');
    await userEvent.click(within(form).getByRole('button', { name: 'Create' }));
    const blocks = await screen.findByRole('region', { name: 'Blocks' });
    expect(within(blocks).getByRole('group', { name: 'Block 1 (text)' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'stock' })).toBeTruthy();
    expect(pageNames(files['views/_app.yaml'])).toEqual(['home', 'overview', 'stock']);
  });
});
