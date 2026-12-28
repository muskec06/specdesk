// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addActionOps,
  addBlockOps,
  addLinkOps,
  blockOps,
  linkOps,
  linkTargets,
  moveBlockOps,
  newPageOps,
  pageNames,
  removePageOps,
  pageOf,
  pageOps,
  pictureListOps,
  pictureOps,
  removeActionOps,
  removeBlockOps,
  removeRowOps,
  renderPage,
  tabOps,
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
    expect(pageNames(appYaml)).toEqual(['catalog', 'activity', 'home', 'overview']);
    expect(home).toMatchObject({ type: 'page', label: 'Ana sayfa', labelMap: true });
    expect(home.blocks.map((b) => b.kind)).toEqual([
      'text',
      'links',
      'kpi',
      'kpi',
      'attention',
      'list',
    ]);
    expect(home.blocks[0]!.settings['text']).toMatch(/^# Satınalma/);
    expect(home.blocks[1]!.settings['links']).toBe(
      'Yeni talep | /purchase_request/new\nAcil talep | /purchase_request/new?reason=Urgent\nGenel bakış | /p/overview',
    );
    expect(home.blocks[2]!.settings).toMatchObject({
      label: 'Onay bekleyen talepler',
      object: 'purchase_request',
      measure: 'count',
      filter: 'status=submitted',
      span: '',
    });
    expect(home.blocks[2]!.maps).toEqual(['label']);
    expect(home.blocks[1]!.links!.map((l) => l.text.labelMap)).toEqual([true, true, true]);
    expect(pageOf(appYaml, 'nope')).toBeUndefined();
  });

  it('turns setting edits into ops', () => {
    const kpi = home.blocks[2]!;
    expect(blockOps('home', kpi, 'label', 'Onaylanacaklar', 'tr')).toEqual([
      { at: 'pages.home.blocks.2.kpi.label.tr', set: 'Onaylanacaklar' },
    ]);
    expect(blockOps('home', kpi, 'span', '2')).toEqual([
      { at: 'pages.home.blocks.2.kpi.span', set: 2 },
    ]);
    expect(blockOps('home', kpi, 'span', 'x')).toMatch(/whole number/);
    expect(blockOps('home', kpi, 'filter', '')).toEqual([
      { at: 'pages.home.blocks.2.kpi.filter', remove: true },
    ]);
    expect(blockOps('home', kpi, 'measure', 'count')).toEqual([]);
    expect(blockOps('home', home.blocks[0]!, 'text', '# Buying', 'en')).toEqual([
      { at: 'pages.home.blocks.0.text.en', set: '# Buying' },
    ]);
  });

  it('edits links and page actions as rows (faz-21/05)', () => {
    const [first] = home.blocks[1]!.links!;
    expect(linkOps(first!, { label: 'Talep' }, 'tr')).toEqual([
      { at: 'pages.home.blocks.1.links.0.label.tr', set: 'Talep' },
    ]);
    expect(linkOps(first!, { to: '/item' })).toEqual([
      { at: 'pages.home.blocks.1.links.0.to', set: '/item' },
    ]);
    expect(linkOps(first!, { to: first!.to })).toEqual([]);
    const targets = linkTargets(model, 'tr');
    const link = (to: string) => targets.find((x) => x.to === to)!.link;
    expect(link('/p/home').label).toEqual({ en: 'Home', tr: 'Ana sayfa' });
    expect(link('/item/new').label).toEqual({ en: 'New Item', tr: 'Yeni Malzeme' });
    expect(targets.map((x) => x.to)).toEqual(
      expect.arrayContaining(['/p/overview', '/item', '/purchase_order/views/board']),
    );
    expect(addLinkOps(home.blocks[1]!, link('/item'))).toEqual([
      { at: 'pages.home.blocks.1.links.-', set: link('/item') },
    ]);
    const to = { label: 'New', to: '/item/new' };
    // No header yet, a header without actions, and one that has some.
    expect(addActionOps(home, to)).toEqual([{ at: 'pages.home.header', set: { actions: [to] } }]);
    expect(overview.actions.length).toBeGreaterThan(0);
    expect(addActionOps(overview, to)).toEqual([
      { at: 'pages.overview.header.actions.-', set: to },
    ]);
    const page = (header: string) => pageOf(`pages:\n  p:\n    header: ${header}\n`, 'p')!;
    expect(addActionOps(page('{ subtitle: Hi }'), to)).toEqual([
      { at: 'pages.p.header.actions', set: [to] },
    ]);
    const one = '{ label: New, to: /item/new }';
    expect(removeActionOps(page(`{ actions: [${one}] }`), 0)).toEqual([
      { at: 'pages.p.header', remove: true },
    ]);
    expect(removeActionOps(page(`{ band: true, actions: [${one}] }`), 0)).toEqual([
      { at: 'pages.p.header.actions', remove: true },
    ]);
    expect(removeActionOps(page(`{ actions: [${one}, ${one}] }`), 1)).toEqual([
      { at: 'pages.p.header.actions.1', remove: true },
    ]);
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
    expect(info.blocks[5]).toMatchObject({ kind: '', problems: [{ code: 'VW007' }] });
    expect(blockOps('home', info.blocks[5]!, 'label', 'x')).toMatch(/YAML source/);
    expect(renderPage(info).split('\n').slice(-2)).toEqual([
      '  6. unknown ?',
      `    ! ${line} VW007 unknown block 'lst'`,
    ]);
    expect(renderPage(overview).split('\n')[0]).toMatch(
      /^page overview: dashboard "Overview" icon=\S+ columns=3 subtitle=Orders, requests/,
    );
  });

  it('reads sections and tabs and edits the layout (faz-12/02b)', () => {
    const [, , , section, tabs] = overview.blocks;
    expect(section!.children!.map((c) => [c.path, c.settings['span']])).toEqual([
      ['pages.overview.blocks.3.section.blocks.0', '2'],
      ['pages.overview.blocks.3.section.blocks.1', '1'],
    ]);
    expect(tabs!.tabs!.map((t) => [t.label, t.blocks.length])).toEqual([
      ['Waiting for approval', 1],
      ['Open orders', 1],
      ['Suppliers', 2],
    ]);
    expect(blockOps('overview', section!, 'collapsed', 'true')).toEqual([
      { at: 'pages.overview.blocks.3.section.collapsed', set: true },
    ]);
    expect(blockOps('overview', section!.children![1]!, 'span_md', '2')).toEqual([
      { at: 'pages.overview.blocks.3.section.blocks.1.chart.span_md', set: 2 },
    ]);
    expect(blockOps('overview', section!, 'card', 'yes')).toMatch(/true or false/);
    expect(tabOps(tabs!, 'rename', 1, 'Orders', 'tr')).toEqual([
      { at: 'pages.overview.blocks.4.tabs.1.label.tr', set: 'Orders' },
    ]);
    expect(tabOps(tabs!, 'add')).toEqual([
      {
        at: 'pages.overview.blocks.4.tabs.-',
        set: { label: 'Tab 4', blocks: [{ text: 'New text' }] },
      },
    ]);
    expect(tabOps(tabs!, 'down', 0)).toEqual([{ at: 'pages.overview.blocks.4.tabs.0', move: 1 }]);
    expect(removeRowOps(tabs!.tabs![0]!.blocks[0]!)).toMatch(/needs a block/);
    expect(
      addBlockOps('overview', 'tabs', '', 'en', 'pages.overview.blocks.3.section.blocks'),
    ).toMatch(/top of the page/);
    expect(pageOps(overview, 'columns', '2')).toEqual([{ at: 'pages.overview.columns', set: 2 }]);
    expect(pageOps(overview, 'subtitle', 'Hi', 'tr')).toEqual([
      { at: 'pages.overview.header.subtitle.tr', set: 'Hi' },
    ]);
    expect(pageOps(home, 'band', 'true')).toEqual([
      { at: 'pages.home.header', set: { band: true } },
    ]);
  });
});

describe('data block settings (faz-12/03a)', () => {
  it('reads and writes timeline, progress and compare settings', () => {
    const activity = pageOf(appYaml, 'activity')!;
    const [, progress, , , compare, , timeline] = activity.blocks;
    expect(progress!.settings).toMatchObject({
      goal: 'count',
      goal_filter: 'status[ne]=cancelled',
    });
    expect(compare!.settings).toMatchObject({
      date: 'order_date',
      group: 'status',
      period: 'month',
    });
    expect(timeline!.settings['fields']).toBe('supplier, status, grand_total');
    expect(blockOps('activity', timeline!, 'fields', 'status, supplier')).toEqual([
      { at: 'pages.activity.blocks.6.timeline.fields', set: ['status', 'supplier'] },
    ]);
    expect(blockOps('activity', progress!, 'goal', '12.5')).toEqual([
      { at: 'pages.activity.blocks.1.progress.goal', set: 12.5 },
    ]);
    // A funnel and a scatter chart have settings of their own (D-321): the others go.
    const bars = {
      ...activity.blocks.find((b) => b.kind === 'chart')!,
      settings: { object: 'item', chart: 'bar', group: 'unit', measure: 'count', filter: 'a=1' },
    };
    expect(blockOps('activity', bars, 'chart', 'scatter')).toEqual([
      { at: `${bars.path}.chart.chart`, set: 'scatter' },
      { at: `${bars.path}.chart.group`, remove: true },
      { at: `${bars.path}.chart.measure`, remove: true },
    ]);
    expect(blockOps('activity', bars, 'chart', 'line')).toHaveLength(1);
    expect(blockOps('activity', bars, 'steps', 'draft, sent')).toEqual([
      { at: `${bars.path}.chart.steps`, set: ['draft', 'sent'] },
    ]);
    // The year so far, beside the one before (faz-30/05a).
    const year = activity.blocks.find((b) => b.kind === 'chart')!;
    expect(year.settings).toMatchObject({ running: 'true', before: 'year' });
    expect(blockOps('activity', year, 'before', '')).toEqual([
      { at: `${year.path}.chart.before`, remove: true },
    ]);
    expect(blockOps('activity', year, 'running', '')).toHaveLength(1);
    const tile = { ...activity.blocks.findLast((b) => b.kind === 'kpi')!, settings: {} };
    expect(blockOps('activity', tile, 'running', 'true')).toEqual([
      { at: `${tile.path}.kpi.running`, set: true },
    ]);
    expect(addBlockOps('activity', 'compare', 'item')).toEqual([
      {
        at: 'pages.activity.blocks.-',
        set: { compare: { object: 'item', date: 'created_at', period: 'month' } },
      },
    ]);
    expect(renderPage(activity).split('\n')[2]).toBe(
      '  2. progress label=Orders past draft object=purchase_order measure=count filter=status[ne]=draft goal=count goal_filter=status[ne]=cancelled',
    );
  });
});

describe('picture block settings (faz-12/03b)', () => {
  it('reads and writes image and gallery settings', () => {
    const catalog = pageOf(appYaml, 'catalog')!;
    const [hero, groups, photos] = catalog.blocks;
    expect(hero!.settings).toMatchObject({
      src: 'assets/catalog/warehouse.svg',
      alt: 'Our central warehouse',
      height: 'large',
    });
    expect(groups!.settings['images']).toBe(
      'assets/catalog/pieces.svg\nassets/catalog/bulk.svg\nassets/catalog/services.svg',
    );
    const at = 'pages.catalog.blocks.1.gallery.images';
    expect(pictureOps(groups!, 1, { src: 'assets/x.png' })).toEqual([
      { at: `${at}.1.src`, set: 'assets/x.png' },
    ]);
    expect(pictureListOps(groups!, { remove: 2 })).toEqual([{ at: `${at}.2`, remove: true }]);
    expect(pictureListOps(groups!, { move: 2, by: -1 })).toEqual([{ at: `${at}.2`, move: -1 }]);
    expect(pictureListOps(groups!, { add: ' assets/x.png ' })).toEqual([
      { at: `${at}.-`, set: { src: 'assets/x.png' } },
    ]);
    expect(pictureListOps(photos!, { add: 'assets/x.png' })).toEqual([
      { at: 'pages.catalog.blocks.2.gallery.images', set: [{ src: 'assets/x.png' }] },
    ]);
    expect(blockOps('catalog', photos!, 'limit', '4')).toEqual([
      { at: 'pages.catalog.blocks.2.gallery.limit', set: 4 },
    ]);
    expect(addBlockOps('catalog', 'image', 'item', 'en', undefined, 'image')).toEqual([
      {
        at: 'pages.catalog.blocks.-',
        set: { image: { object: 'item', field: 'image', fit: 'cover' } },
      },
    ]);
    expect(renderPage(catalog).split('\n')[2]).toBe(
      '  2. gallery label=Item groups images=assets/catalog/pieces.svg · assets/catalog/bulk.svg · assets/catalog/services.svg fit=contain height=small',
    );
  });
});

describe('record block settings (faz-12/03c)', () => {
  it('reads and writes record settings', () => {
    const activity = pageOf(appYaml, 'activity')!;
    const [largest, quick] = activity.blocks.filter((b) => b.kind === 'record');
    expect(largest!.settings).toMatchObject({
      sort: '-grand_total',
      fields: 'supplier, status, order_date, grand_total',
      history: '3',
    });
    expect(quick!.settings['form']).toBe('true');
    expect(blockOps('activity', largest!, 'history', '5')).toEqual([
      { at: 'pages.activity.blocks.7.record.history', set: 5 },
    ]);
    expect(blockOps('activity', largest!, 'mine', 'true')).toEqual([
      { at: 'pages.activity.blocks.7.record.mine', set: true },
    ]);
    expect(addBlockOps('activity', 'record', 'supplier')).toEqual([
      { at: 'pages.activity.blocks.-', set: { record: { object: 'supplier', mine: true } } },
    ]);
  });
});

describe('component block settings (faz-12/04a)', () => {
  it('reads the component name and adds a component block', () => {
    const activity = pageOf(appYaml, 'activity')!;
    expect(activity.blocks[0]!.settings).toMatchObject({ name: 'order_steps', span: '3' });
    expect(renderPage(activity).split('\n')[1]).toBe(
      '  1. component label=Order pipeline name=order_steps span=3',
    );
    expect(addBlockOps('activity', 'component', '')).toBe('pick a component');
    expect(addBlockOps('activity', 'component', 'order_steps')).toEqual([
      { at: 'pages.activity.blocks.-', set: { component: { name: 'order_steps' } } },
    ]);
  });
});

describe('page editor screen', () => {
  function setup(files: Record<string, string>, path: string, ahead?: SpecModel) {
    const source = fakeSource({
      model,
      ...(ahead ? { studioModel: ahead } : {}),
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

  it('picks screens for links, and fields that are saved but not applied (faz-21/05)', async () => {
    const files = { 'views/_app.yaml': appYaml };
    const item = model.objects.find((o) => o.name === 'item')!;
    const shelf = { ...item.fields.find((f) => f.type === 'select')!, name: 'shelf' };
    const ahead = {
      ...model,
      objects: [
        ...model.objects.map((o) => (o === item ? { ...o, fields: [...o.fields, shelf] } : o)),
        { ...item, name: 'crate', label: { en: 'Crate' } },
      ],
    } as SpecModel;
    setup(files, '/studio/page/home', ahead);
    const blocks = await screen.findByRole('region', { name: 'Blocks' });
    const pick = async (name: string, option: string) => {
      const box = await within(blocks).findByRole('combobox', { name });
      await waitFor(() => expect(box.closest('fieldset')?.disabled ?? false).toBe(false));
      await userEvent.selectOptions(within(blocks).getByRole('combobox', { name }), option);
    };
    await pick('Block 2 (Links) Links: Add link to…', 'New Crate');
    await pick('Block 2 (Links) Links 4 Opens', '/p/overview');
    // An address the pickers do not know is typed.
    const address = within(blocks).getByLabelText('Block 2 (Links) Links 2 Opens address');
    expect((address as HTMLInputElement).value).toBe('/purchase_request/new?reason=Urgent');
    await pick('Block kind', 'chart');
    await pick('Add block for…', 'item');
    await pick('Block 7 (Chart) One for each', 'shelf');
    await waitFor(() =>
      expect(within(blocks).getByLabelText('Preview').textContent).toContain('group=shelf'),
    );
    await pick('Block 7 (Chart) One for each', 'Default supplier › Name');
    await pick('Block 7 (Chart) One for each', 'shelf');
    await userEvent.click(within(blocks).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(files['views/_app.yaml']).toMatch(/group: shelf/));
    const saved = pageOf(files['views/_app.yaml'], 'home')!;
    expect(saved.blocks[1]!.links![3]).toMatchObject({
      text: { label: 'New Crate' },
      to: '/p/overview',
    });
  });

  it('adds a KPI that shows in the preview and is written to the file', async () => {
    const files = { 'views/_app.yaml': appYaml };
    setup(files, '/studio/page/overview');
    const blocks = await screen.findByRole('region', { name: 'Blocks' });
    await userEvent.selectOptions(
      within(blocks).getByRole('combobox', { name: 'Add block for…' }),
      'item',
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
    await userEvent.type(label, 'Items');
    await userEvent.tab();
    await waitFor(() =>
      expect(within(blocks).getByLabelText('Preview').textContent).toContain(
        '6. kpi label=Items object=item measure=count',
      ),
    );
    // The same preview with the eyes of one role, and the roles that get to see the page.
    await userEvent.selectOptions(
      within(blocks).getByRole('combobox', { name: 'View as' }),
      'As buyer',
    );
    await waitFor(() =>
      expect(within(blocks).getByLabelText('Preview').textContent).toContain('as buyer: page'),
    );
    await userEvent.click(within(blocks).getByRole('checkbox', { name: 'Page Shown to buyer' }));
    expect(files['views/_app.yaml']).toBe(appYaml);
    await waitFor(() =>
      expect(within(blocks).getByRole('button', { name: 'Save' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await userEvent.click(within(blocks).getByRole('button', { name: 'Save' }));
    expect(await within(blocks).findByText('Saved.')).toBeTruthy();
    expect(pageOf(files['views/_app.yaml'], 'overview')!.settings['roles']).toBe('buyer');
    expect(pageOf(files['views/_app.yaml'], 'overview')!.blocks[5]!.settings).toMatchObject({
      label: 'Items',
      object: 'item',
      measure: 'count',
    });
  });

  it('picks measure, goal, date and view of a block (faz-20/05b)', async () => {
    const start =
      'pages:\n  start:\n    type: dashboard\n    blocks:\n      - progress: { object: purchase_order, measure: count, goal: 10 }\n      - timeline: { object: purchase_order, date: created_at }\n';
    const files = { 'views/_app.yaml': start };
    setup(files, '/studio/page/start');
    const one = 'Block 1 (Progress)';
    const box = async (name: string, value: string) => {
      const find = () => screen.getByRole('combobox', { name });
      await waitFor(() => expect(find().closest('fieldset')).toHaveProperty('disabled', false));
      await userEvent.selectOptions(find(), value);
    };
    await screen.findByRole('group', { name: one });
    await box(`${one} Figure`, 'sum');
    await waitFor(() => expect(screen.getByText('1 unsaved change')).toBeTruthy());
    await box(`${one} Figure Field`, 'grand_total');
    await box(`${one} Goal kind`, 'measure');
    await waitFor(() => expect(screen.getByRole('combobox', { name: `${one} Goal` })).toBeTruthy());
    await box('Block 2 (Timeline) By date', 'order_date');
    await box('Block 2 (Timeline) Fields: Add column…', 'supplier');
    const save = () => screen.getAllByRole('button', { name: 'Save' })[0]!;
    await waitFor(() => expect(save()).toHaveProperty('disabled', false));
    await userEvent.click(save());
    await screen.findByText('Saved.');
    const [a, b] = pageOf(files['views/_app.yaml'], 'start')!.blocks;
    expect(a!.settings).toMatchObject({ measure: 'sum:grand_total', goal: 'count' });
    expect(b!.settings).toMatchObject({ date: 'order_date', fields: 'supplier' });
  });

  it('writes what needs attention: another source, its reason and what counts (faz-32/03)', async () => {
    const start =
      'pages:\n  start:\n    type: dashboard\n    blocks:\n      - attention: { from: [{ object: item, where: active=true, why: Active }] }\n';
    const files = { 'views/_app.yaml': start };
    setup(files, '/studio/page/start');
    const one = 'Block 1 (Needs attention)';
    const box = async (name: string, value: string) => {
      await screen.findByRole('combobox', { name });
      const find = () => screen.getByRole('combobox', { name });
      await waitFor(() => expect(find().closest('fieldset')).toHaveProperty('disabled', false));
      await userEvent.selectOptions(find(), value);
    };
    await box(`${one} Add records of…`, 'purchase_order');
    const two = `${one} source 2`;
    // Items have no approvals and no watched report, orders have the first.
    await box(`${two} What counts`, 'approvals');
    await box(`${two} How bad`, 'danger');
    const kinds = screen.getByRole('combobox', { name: `${one} source 1 What counts` });
    expect(within(kinds).getAllByRole('option')).toHaveLength(1);
    const why = () => screen.getByRole('textbox', { name: `${one} source 1 Reason people read` });
    await waitFor(() => expect(why().closest('fieldset')).toHaveProperty('disabled', false));
    await userEvent.clear(why());
    await userEvent.type(why(), 'To check');
    await userEvent.tab();
    const save = () => screen.getAllByRole('button', { name: 'Save' })[0]!;
    await waitFor(() => expect(save()).toHaveProperty('disabled', false));
    await userEvent.click(save());
    await screen.findByText('Saved.');
    const { sources } = pageOf(files['views/_app.yaml'], 'start')!.blocks[0]!;
    expect(sources!.map((s) => [s.object, s.kind, s.why.label, s.tone])).toEqual([
      ['item', 'where', 'To check', ''],
      ['purchase_order', 'approvals', '', 'danger'],
    ]);
  });

  it('deletes a page and its menu entry', async () => {
    const files = {
      'views/_app.yaml':
        'menu:\n  - items: [page:a, item]\n  - items: [page:a]\npages:\n  a: { type: page, blocks: [{ text: A }] }\n  b: { type: page, blocks: [{ text: B }] }\n',
    };
    setup(files, '/studio/page/a');
    await userEvent.click(await screen.findByRole('button', { name: 'Delete a' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await screen.findByRole('form', { name: 'New page' });
    expect(pageNames(files['views/_app.yaml'])).toEqual(['b']);
    expect(files['views/_app.yaml']).not.toContain('page:a');
    // The last page takes `pages` with it, a menu of only that page `menu`.
    expect(removePageOps('menu:\n  - items: [page:b]\npages:\n  b: {}\n', 'b')).toEqual([
      { at: 'pages', remove: true },
      { at: 'menu', remove: true },
    ]);
  });

  it('creates a page and opens it', async () => {
    const files = { 'views/_app.yaml': appYaml };
    setup(files, '/studio');
    const form = await screen.findByRole('form', { name: 'New page' });
    await userEvent.type(within(form).getByRole('textbox', { name: 'Page name' }), 'stock');
    await userEvent.click(within(form).getByRole('button', { name: 'Create page' }));
    const blocks = await screen.findByRole('region', { name: 'Blocks' });
    expect(within(blocks).getByRole('group', { name: 'Block 1 (Text)' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'stock' })).toBeTruthy();
    expect(pageNames(files['views/_app.yaml'])).toEqual([
      'catalog',
      'activity',
      'home',
      'overview',
      'stock',
    ]);
  });

  it('builds a section and two tabs from scratch and saves them (faz-12/02b)', async () => {
    const start = 'pages:\n  start:\n    type: dashboard\n    blocks:\n      - text: Hello\n';
    const files = { 'views/_app.yaml': start };
    setup(files, '/studio/page/start');
    const blocks = await screen.findByRole('region', { name: 'Blocks' });
    const ready = () =>
      waitFor(() =>
        expect(
          within(blocks).getByRole('combobox', { name: 'Block kind' }).closest('fieldset'),
        ).toHaveProperty('disabled', false),
      );
    await userEvent.selectOptions(
      within(blocks).getByRole('combobox', { name: 'Page Columns' }),
      '3',
    );
    await ready();
    await userEvent.selectOptions(
      within(blocks).getByRole('combobox', { name: 'Block kind' }),
      'section',
    );
    await userEvent.click(within(blocks).getByRole('button', { name: 'Add block' }));
    const section = await within(blocks).findByRole('group', { name: 'Block 2 (Section)' });
    expect(within(section).getByRole('group', { name: 'Block 2.1 (Text)' })).toBeTruthy();
    await ready();
    await userEvent.selectOptions(
      within(section).getByRole('combobox', { name: 'Block 2 (Section) Block kind' }),
      'kpi',
    );
    await userEvent.selectOptions(
      within(section).getByRole('combobox', { name: 'Block 2 (Section) Add block for…' }),
      'item',
    );
    expect(await within(blocks).findByRole('group', { name: 'Block 2.2 (Figure)' })).toBeTruthy();
    await ready();
    await userEvent.selectOptions(
      within(blocks).getByRole('combobox', { name: 'Block kind' }),
      'tabs',
    );
    await userEvent.click(within(blocks).getByRole('button', { name: 'Add block' }));
    const tabs = await within(blocks).findByRole('group', { name: 'Block 3 (Tabs)' });
    await ready();
    await userEvent.click(within(tabs).getByRole('button', { name: 'Block 3 (Tabs) Add tab' }));
    const tab2 = await within(blocks).findByRole('group', { name: 'Block 3 tab 2' });
    await ready();
    const label = within(tab2).getByRole('textbox', { name: 'Block 3 tab 2 label' });
    await userEvent.clear(label);
    await userEvent.type(label, 'Items');
    await userEvent.tab();
    await waitFor(() =>
      expect(within(blocks).getByLabelText('Preview').textContent).toContain('tab 2 "Items"'),
    );
    await waitFor(() =>
      expect(within(blocks).getByRole('button', { name: 'Save' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await userEvent.click(within(blocks).getByRole('button', { name: 'Save' }));
    expect(await within(blocks).findByText('Saved.')).toBeTruthy();
    const page = pageOf(files['views/_app.yaml'], 'start')!;
    expect(page.settings['columns']).toBe('3');
    expect(renderPage(page).split('\n').slice(1)).toEqual([
      '  1. text "Hello"',
      '  2. section label=New section',
      '     1. text "New text"',
      '     2. kpi label=Count object=item measure=count',
      '  3. tabs (2)',
      '     tab 1 "Tab 1"',
      '       1. text "New text"',
      '     tab 2 "Items"',
      '       1. text "New text"',
    ]);
  });
});
