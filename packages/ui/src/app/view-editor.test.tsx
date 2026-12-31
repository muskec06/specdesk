// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { objectFields } from '../model/object-editor.js';
import {
  newViewOps,
  addSectionOps,
  formLayout,
  kanbanOps,
  kanbanSettings,
  moveFieldOps,
  moveSectionOps,
  newLayoutOps,
  openView,
  removeSectionOps,
  sectionOps,
  listOps,
  listSettings,
  objectViews,
  removeViewOps,
  renderViews,
  viewRolesOps,
  viewRoute,
} from '../model/view-editor.js';
import {
  measureLabel,
  reportFooterOps,
  reportOps,
  reportSignOps,
  printSettings,
  reportSettings,
  measureText,
} from '../model/view-editor-paper.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const viewsYaml = readFileSync(resolve(APP, 'views/item.yaml'), 'utf8');
const itemYaml = readFileSync(resolve(APP, 'objects/item.yaml'), 'utf8');
let model: SpecModel;

beforeAll(async () => {
  // Its own chunk: load it here, not within a find's second.
  await import('./studio.js');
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
      groupBy: '',
      marks: {},
      strip: '',
      edit: false,
      totals: [],
    });
    expect(objectViews('views: [', 'en').error).toBeTruthy();
    expect(viewRoute('item', 'list')).toBe('/item');
    expect(viewRoute('item', 'cheap')).toBe('/item/views/cheap');
    expect(viewRoute('item', 'form', 'form')).toBe('/item/@1');
    expect(viewRoute('item', 'short', 'form')).toBeUndefined();
    expect(viewRoute('item', 'by_unit', 'kanban')).toBe('/item/views/by_unit');
  });

  it('reads and sets who gets to see a view (D-350)', () => {
    const text = 'object: a\nviews:\n  r: { type: report, roles: [boss] }\n  k: { type: kanban }\n';
    const [r, k] = objectViews(text, 'en').views;
    expect([r!.roles, k!.roles]).toEqual([['boss'], []]);
    expect(viewRolesOps(k!, ['boss'])).toEqual([{ at: 'views.k.roles', set: ['boss'] }]);
    expect(viewRolesOps(r!, [])).toEqual([{ at: 'views.r.roles', remove: true }]);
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
    expect(listOps('list', cur, { edit: true })).toEqual([{ at: 'views.list.edit', set: true }]);
    expect(listOps('list', { ...cur, edit: true }, { edit: false })).toEqual([
      { at: 'views.list.edit', remove: true },
    ]);
    expect(listOps('list', cur, { sort: [] })).toEqual([{ at: 'views.list.sort', remove: true }]);
    const { views } = objectViews(viewsYaml);
    const fieldRows = objectFields(itemYaml).rows.filter((r) => r.type !== 'attachment');
    expect(newViewOps(views, 'cheap', 'list', fieldRows)).toEqual([
      {
        at: 'views.cheap',
        set: { type: 'list', columns: fieldRows.slice(0, 4).map((r) => r.name) },
      },
    ]);
    expect(newViewOps(views, 'form', 'list', [])).toBe("'form' already exists");
    expect(newViewOps(views, '2 bad', 'list', [])).toMatch(/start with a letter/);
    expect(newViewOps(views, 'By month', 'report', [])).toMatchObject([
      { at: 'views.by_month', set: { type: 'report', label: 'By month' } },
    ]);
    expect(newViewOps([], '', 'report', [])).toMatchObject([{ at: 'views.report' }]);
    expect(newViewOps(views, '', 'form', [])).toMatchObject([{ at: 'views.form_2' }]);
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
/** Waits until the last edit is checked (the form fieldset is enabled again). */
async function ready(views: HTMLElement, control = 'Sort by…') {
  await waitFor(() =>
    expect(within(views).getByRole('combobox', { name: control })).toHaveProperty(
      'disabled',
      false,
    ),
  );
}

describe('form and kanban editor model', () => {
  const layout = formLayout(viewsYaml, 'form', 'tr')!;

  it('reads sections and tabs', () => {
    expect(layout).toEqual([
      {
        kind: 'section',
        label: 'Malzeme',
        labelMap: true,
        columns: '',
        fields: ['item_code', 'item_name', 'unit', 'active'],
      },
      {
        kind: 'section',
        label: 'Satınalma',
        labelMap: true,
        columns: '',
        fields: ['default_supplier', 'last_price'],
      },
      {
        kind: 'tab',
        label: 'Ayrıntılar',
        labelMap: true,
        columns: '1',
        fields: ['description', 'image'],
      },
    ]);
    expect(formLayout('views: { form: { type: form } }', 'form')).toBeUndefined();
    expect(kanbanSettings(viewsYaml, 'by_unit')).toEqual({
      groupBy: 'unit',
      colorBy: '',
      limits: {},
      card: ['item_code', 'default_supplier'],
      filter: 'active=true',
    });
  });

  it('turns section edits into minimal ops', () => {
    const s0 = layout[0]!;
    expect(sectionOps('form', 0, s0, { label: 'Kart', columns: '1' }, 'tr')).toEqual([
      { at: 'views.form.layout.0.section.tr', set: 'Kart' },
      { at: 'views.form.layout.0.columns', set: 1 },
    ]);
    expect(sectionOps('form', 2, layout[2]!, { kind: 'section', columns: '' })).toEqual([
      { at: 'views.form.layout.2.tab', rename: 'section' },
      { at: 'views.form.layout.2.columns', remove: true },
    ]);
    const plain = { ...s0, label: '', labelMap: false };
    expect(sectionOps('form', 0, plain, { kind: 'tab', label: 'Main' })).toEqual([
      { at: 'views.form.layout.0.tab', set: 'Main' },
    ]);
    expect(sectionOps('form', 2, layout[2]!, { label: '' })).toBe('a tab needs a label');
    expect(sectionOps('form', 0, s0, { fields: [] })).toMatch(/remove the section/);
    expect(moveFieldOps('form', layout, 'active', 0, 1)).toEqual([
      { at: 'views.form.layout.0.fields', set: ['item_code', 'item_name', 'unit'] },
      { at: 'views.form.layout.1.fields', set: ['default_supplier', 'last_price', 'active'] },
    ]);
    const one = [{ ...s0, fields: ['x'] }, layout[1]!];
    expect(moveFieldOps('form', one, 'x', 0, 1)).toMatch(/last field/);
    expect(addSectionOps('form', layout, 'section', '', 'image')).toEqual([
      { at: 'views.form.layout.2.fields', set: ['description'] },
      { at: 'views.form.layout.-', set: { fields: ['image'] } },
    ]);
    expect(addSectionOps('form', layout, 'tab', '', 'image')).toBe('a tab needs a label');
    expect(addSectionOps('form', layout, 'section', 'X', '')).toMatch(/pick a field/);
    expect(removeSectionOps('form', layout, 1)).toEqual([
      { at: 'views.form.layout.1', remove: true },
    ]);
    expect(removeSectionOps('form', [s0], 0)).toEqual([{ at: 'views.form.layout', remove: true }]);
    expect(moveSectionOps('form', 2, -1)).toEqual([{ at: 'views.form.layout.2', move: -1 }]);
    expect(newLayoutOps('form', ['a', 'b'])).toEqual([
      { at: 'views.form.layout', set: [{ fields: ['a', 'b'] }] },
    ]);
  });

  it('turns board edits into ops and renders every view', () => {
    const k = kanbanSettings(viewsYaml, 'by_unit');
    expect(kanbanOps('by_unit', k, { groupBy: 'unit', card: ['item_name'], filter: '' })).toEqual([
      { at: 'views.by_unit.card', set: ['item_name'] },
      { at: 'views.by_unit.filter', remove: true },
    ]);
    const { object, views } = objectViews(viewsYaml);
    const open = views.map((v) => openView(viewsYaml, v.name, v.type));
    expect(renderViews(object, views, open).split('\n').slice(4)).toEqual([
      '  form: form',
      '    section "Item" (2 col): item_code, item_name, unit, active',
      '    section "Buying" (2 col): default_supplier, last_price',
      '    tab "Details" (1 col): description, image',
      '  by_unit: kanban "By unit"',
      '    group by: unit',
      '    card: item_code, default_supplier',
      '    filter: active=true',
    ]);
  });
});

describe('report editor model', () => {
  const poViews = readFileSync(resolve(APP, 'views/purchase_order.yaml'), 'utf8');

  it('reads a report view and turns edits into minimal ops', () => {
    const cur = reportSettings(poViews, 'spend');
    expect(cur).toMatchObject({
      steps: [],
      x: '',
      y: '',
      groupBy: [
        { field: 'supplier', by: '' },
        { field: 'order_date', by: 'month' },
      ],
      measures: [
        { measure: 'count', label: { en: 'Orders', tr: 'Sipariş' } },
        { measure: 'sum:grand_total', label: { en: 'Spend', tr: 'Harcama' } },
      ],
      columns: '',
      sort: '-sum:grand_total',
      filter: 'status[ne]=cancelled',
      totals: true,
      chart: 'bar',
    });
    // A group goes across; without it, or alone, it does not (faz-30/04).
    expect(reportOps('spend', cur, { columns: 'order_date' })).toEqual([
      { at: 'views.spend.columns', set: 'order_date' },
    ]);
    const wide = reportSettings(poViews, 'spend_by_month');
    expect(wide.columns).toBe('order_date');
    expect(reportOps('m', wide, { groupBy: [wide.groupBy[1]!] })).toContainEqual({
      at: 'views.m.columns',
      remove: true,
    });
    expect(reportOps('m', wide, { groupBy: [...wide.groupBy].reverse() })).toHaveLength(1);
    expect(reportOps('spend', cur, { ...cur })).toEqual([]);
    // The year so far beside the one before (D-297) stays with a measure when its label changes.
    const year = reportSettings(poViews, 'spend_this_year');
    const [so, month] = year.measures;
    expect(so).toMatchObject({ running: true, before: 'year' });
    expect(
      reportOps('y', year, { measures: [measureLabel(so!, 'Spend', 'en'), month!] })[0],
    ).toMatchObject({ set: [{ running: true, before: 'year', label: { en: 'Spend' } }, {}] });
    expect(
      reportOps(
        'y',
        { ...year, measures: [{ measure: 'count' }] },
        {
          measures: [{ measure: 'count', running: true }],
        },
      ),
    ).toEqual([{ at: 'views.y.measures', set: [{ measure: 'count', running: true }] }]);
    // Two groups that read one date go by their units (D-320).
    const heat = reportSettings(
      "object: x\nviews:\n  y:\n    type: report\n    group_by: ['at:weekday', 'at:hour']\n    columns: 'at:hour'\n    chart: heat\n",
      'y',
    );
    expect(heat).toMatchObject({ columns: 'at:hour', chart: 'heat' });
    expect(reportOps('y', heat, { groupBy: [...heat.groupBy].reverse() })).toHaveLength(1);
    // A chart of its own has settings of its own (D-348): the others go with it.
    const dots = reportSettings(
      'object: x\nviews:\n  y: { type: report, chart: scatter, x: a, y: b }\n',
      'y',
    );
    expect(dots).toMatchObject({ chart: 'scatter', x: 'a', y: 'b' });
    expect(reportOps('y', dots, { chart: 'funnel' })).toEqual([
      { at: 'views.y.x', remove: true },
      { at: 'views.y.y', remove: true },
      { at: 'views.y.chart', set: 'funnel' },
    ]);
    expect(reportOps('y', { ...dots, chart: 'funnel' }, { steps: ['a', 'c'] })).toEqual([
      { at: 'views.y.steps', set: ['a', 'c'] },
    ]);
    // What stands on paper only (D-360): in the language of the studio, a line at a time.
    const signed = reportSettings(
      'object: x\nviews:\n  y: { type: report, sign: [{ en: Boss, tr: Müdür }] }\n',
      'y',
      'tr',
    );
    expect(signed.sign).toMatchObject([{ label: 'Müdür' }]);
    expect(reportSignOps('y', signed, 0, 'Patron', 'tr')).toEqual([
      { at: 'views.y.sign.0.tr', set: 'Patron' },
    ]);
    expect(reportSignOps('y', signed, 1, 'Muhasebe', 'tr')).toEqual([
      { at: 'views.y.sign.-', set: 'Muhasebe' },
    ]);
    expect(reportSignOps('y', signed, 1, ' ', 'tr')).toEqual([]);
    expect(reportSignOps('y', signed, 0, '', 'tr')).toEqual([{ at: 'views.y.sign', remove: true }]);
    expect(reportSignOps('y', dots, 0, 'Boss')).toEqual([{ at: 'views.y.sign', set: ['Boss'] }]);
    expect(reportFooterOps('y', dots, 'Seen')).toEqual([{ at: 'views.y.footer', set: 'Seen' }]);
    // What the studio has no field for yet stays when something else changes (faz-31/07a).
    const watched = reportSettings(
      `object: x
views:
  y:
    type: report
    measures: [{ measure: count, marks: { danger: '>9' }, watch: { to: boss, for: 2h } }]
`,
      'y',
    )!;
    expect(
      reportOps('y', watched, {
        ...watched,
        measures: [...watched.measures, { measure: 'sum:a' }],
      }),
    ).toMatchObject([{ set: [{ watch: { to: 'boss', for: '2h' } }, 'sum:a'] }]);
    expect(
      reportOps('spend', cur, {
        groupBy: [{ field: 'order_date', by: 'quarter' }],
        measures: [cur.measures[1]!, { measure: 'avg:grand_total' }],
        sort: 'order_date',
        totals: false,
        chart: '',
      }),
    ).toEqual([
      { at: 'views.spend.group_by', set: ['order_date:quarter'] },
      {
        at: 'views.spend.measures',
        set: [
          { measure: 'sum:grand_total', label: { en: 'Spend', tr: 'Harcama' } },
          'avg:grand_total',
        ],
      },
      { at: 'views.spend.sort', set: 'order_date' },
      { at: 'views.spend.chart', remove: true },
      { at: 'views.spend.totals', remove: true },
    ]);
    expect(measureLabel({ measure: 'count' }, 'Orders', 'en')).toEqual({
      measure: 'count',
      label: 'Orders',
    });
    expect(measureLabel({ measure: 'count', label: 'Orders' }, 'Sipariş', 'tr')).toEqual({
      measure: 'count',
      label: { en: 'Orders', tr: 'Sipariş' },
    });
    expect(measureLabel({ measure: 'count', label: 'Orders' }, '', 'en')).toEqual({
      measure: 'count',
    });
    const { views } = objectViews(poViews);
    expect(
      newViewOps(
        views,
        'by_status',
        'report',
        objectFields('fields: { status: { type: select } }').rows,
      ),
    ).toEqual([
      {
        at: 'views.by_status',
        set: { type: 'report', group_by: ['status'], measures: ['count'], totals: true },
      },
    ]);
    expect(newViewOps(views, 'spend', 'report', [])).toBe("'spend' already exists");
    expect(
      renderViews(
        'purchase_order',
        views.filter((v) => v.name === 'spend'),
        openView(poViews, 'spend', 'report'),
      )
        .split('\n')
        .slice(1),
    ).toEqual([
      '  spend: report "Spend by supplier"',
      '    group by: supplier, order_date by month',
      '    measures: count "Orders", sum:grand_total "Spend"',
      '    sort: -sum:grand_total',
      '    filter: status[ne]=cancelled',
      '    totals: yes',
      '    chart: bar',
    ]);
  });
});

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
    await userEvent.click(within(cols).getByRole('button', { name: 'Name Remove' }));
    await waitFor(() =>
      expect(within(views).getByLabelText('Preview').textContent).toMatch(/\| item_code/),
    );
    await ready(views);
    await userEvent.selectOptions(
      within(views).getByRole('combobox', { name: 'Add column…' }),
      'description',
    );
    expect(await within(views).findByText('2 unsaved changes')).toBeTruthy();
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
      within(views).getByRole('textbox', { name: 'New view name, optional' }),
      'cheap',
    );
    await userEvent.selectOptions(
      within(views).getByRole('combobox', { name: 'Add view…' }),
      'List',
    );
    expect(await within(views).findByRole('tab', { name: /^Cheap/ })).toBeTruthy();
    await ready(views);
    await userEvent.selectOptions(
      within(views).getByRole('combobox', { name: 'Sort by…' }),
      'last_price',
    );
    await ready(views);
    await userEvent.click(within(views).getByRole('checkbox', { name: 'Last price Descending' }));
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

  it('moves a field to another section, sets columns and saves the form', async () => {
    const files = { 'views/item.yaml': viewsYaml, 'objects/item.yaml': itemYaml };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    await userEvent.click(within(views).getByRole('tab', { name: /^Form/ }));
    const s1 = await within(views).findByRole('group', { name: 'Section 1' });
    await userEvent.selectOptions(
      within(s1).getByRole('combobox', { name: 'Active Move to…' }),
      'Buying',
    );
    expect(await within(views).findByText('2 unsaved changes')).toBeTruthy();
    await waitFor(() =>
      expect(within(views).getByLabelText('Preview').textContent).toMatch(/^\/item\/@1/),
    );
    await waitFor(() =>
      expect(within(views).getByRole('combobox', { name: 'Section 2 columns' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await userEvent.selectOptions(
      within(views).getByRole('combobox', { name: 'Section 2 columns' }),
      '1',
    );
    expect(await within(views).findByText('3 unsaved changes')).toBeTruthy();
    await waitFor(() =>
      expect(within(views).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false),
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    expect(formLayout(files['views/item.yaml'], 'form')!.slice(0, 2)).toMatchObject([
      { fields: ['item_code', 'item_name', 'unit'] },
      { columns: '1', fields: ['default_supplier', 'last_price', 'active'] },
    ]);
  });

  it('changes the card fields of a board', async () => {
    const files = { 'views/item.yaml': viewsYaml, 'objects/item.yaml': itemYaml };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    await userEvent.click(within(views).getByRole('tab', { name: /^By unit/ }));
    const card = await within(views).findByRole('group', { name: 'Card fields' });
    expect(within(views).getByRole('combobox', { name: 'Group by' })).toHaveProperty(
      'value',
      'unit',
    );
    await userEvent.click(within(card).getByRole('button', { name: 'Default supplier Remove' }));
    await waitFor(() =>
      expect(within(views).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false),
    );
    await waitFor(() =>
      expect(within(views).getByLabelText('Preview').textContent).toMatch(
        /^\/item\/views\/by_unit/,
      ),
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    expect(kanbanSettings(files['views/item.yaml'], 'by_unit').card).toEqual(['item_code']);
  });

  it('sets a measure beside the year before, once months are a group (D-297)', async () => {
    const report =
      '  live:\n    type: report\n    group_by: [unit]\n    measures: [{ measure: count, label: Items }]\n';
    const files = {
      'views/item.yaml': `${viewsYaml.trimEnd()}\n${report}`,
      'objects/item.yaml': itemYaml.replace(/^fields:\n/m, 'fields:\n  made_on: date\n'),
    };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    await userEvent.click(await within(views).findByRole('tab', { name: /^Live/ }));
    const name = 'Measure 1: Beside the year before';
    await within(views).findByRole('combobox', { name: 'Measure 1' });
    expect(within(views).queryByRole('checkbox', { name })).toBeNull();
    await userEvent.selectOptions(
      within(views).getByRole('combobox', { name: 'Group 1' }),
      'made_on',
    );
    await userEvent.selectOptions(
      within(views).getByRole('combobox', { name: 'Date unit of group 1' }),
      'month',
    );
    await userEvent.click(await within(views).findByRole('checkbox', { name }));
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    expect(reportSettings(files['views/item.yaml'], 'live').measures).toEqual([
      { measure: 'count', label: 'Items', before: 'year' },
    ]);
  });

  it('sets marks on a number column of a list, which go with it (D-299)', async () => {
    const files = {
      'views/item.yaml':
        'object: item\nviews:\n  list:\n    type: list\n    columns: [name, price]\n',
      'objects/item.yaml': `${itemYaml.trimEnd()}\n`.replace(
        'fields:\n',
        'fields:\n  price: money\n',
      ),
    };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    await userEvent.click(await within(views).findByText(/Price · Marks: limits and bar/));
    await userEvent.selectOptions(
      within(views).getByRole('combobox', { name: 'Price: Warning when' }),
      '<',
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    const set = listSettings(files['views/item.yaml'], 'list');
    expect(set.marks).toEqual({ price: { warning: '<0' } });
    expect(listOps('list', set, { columns: ['name'] })).toContainEqual({
      at: 'views.list.marks',
      remove: true,
    });
  });

  it('sets limits and a bar on a measure (D-298)', async () => {
    const report = '  live:\n    type: report\n    group_by: [unit]\n    measures: [count]\n';
    const files = {
      'views/item.yaml': `${viewsYaml.trimEnd()}\n${report}`,
      'objects/item.yaml': itemYaml,
    };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    await userEvent.click(await within(views).findByRole('tab', { name: /^Live/ }));
    await userEvent.click(await within(views).findByText('Marks: limits and bar'));
    await userEvent.selectOptions(
      within(views).getByRole('combobox', { name: 'Measure 1: Critical when' }),
      '>=',
    );
    const box = await within(views).findByLabelText('Measure 1: Critical when, limit');
    await userEvent.clear(box);
    await userEvent.type(box, '12.5');
    await userEvent.tab();
    await userEvent.click(
      within(views).getByRole('checkbox', { name: 'Measure 1: Bar under the number' }),
    );
    const below = await within(views).findByLabelText('Measure 1: Below the median by (%)');
    await userEvent.type(below, '20');
    await userEvent.tab();
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    expect(reportSettings(files['views/item.yaml'], 'live').measures).toEqual([
      { measure: 'count', marks: { danger: '>=12.5', bar: true, below_peers: '20%' } },
    ]);
  });

  it('says who is told at a limit, after how long; both go with the limit (faz-31/07b)', async () => {
    const report =
      '  live:\n    type: report\n    group_by: [unit]\n    measures: [{ measure: count, marks: { danger: ">9", bar: true } }, count]\n';
    const files = {
      'views/item.yaml': `${viewsYaml.trimEnd()}\n${report}`,
      'objects/item.yaml': itemYaml,
    };
    setup(files);
    const user = userEvent.setup();
    const views = await screen.findByRole('region', { name: 'Views' });
    await user.click(await within(views).findByRole('tab', { name: /^Live/ }));
    const measure = () => reportSettings(files['views/item.yaml'], 'live').measures[0]!;
    // The second one has no limit, and so nothing to tell of.
    await user.click(await within(views).findByText('Tell at a limit'));
    await user.click(within(views).getByLabelText('Measure 1: Tell at a limit, Buyer'));
    const lasts = await within(views).findByLabelText('Measure 1: When it lasts');
    expect(within(lasts).getByRole('option', { name: '2 hours' })).toBeTruthy();
    await user.selectOptions(lasts, '2h');
    await user.type(within(views).getByLabelText('Measure 1: Over when back by'), '2.5');
    await user.tab();
    await user.click(within(views).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(measure().watch).toEqual({ to: ['buyer'], for: '2h', back: 2.5 }));
    await user.selectOptions(within(views).getByLabelText('Measure 1: Critical when'), '');
    await user.click(within(views).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(measure()).toEqual({ measure: 'count', marks: { bar: true } }));
  });

  it('builds a share and a sort from pickers (faz-20/05b)', async () => {
    const report =
      '  live:\n    type: report\n    group_by: [unit]\n    measures: ["share where active=true"]\n';
    const files = {
      'views/item.yaml': `${viewsYaml.trimEnd()}\n${report}`,
      'objects/item.yaml': itemYaml,
    };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    await userEvent.click(await within(views).findByRole('tab', { name: /^Live/ }));
    const box = (name: string) => within(views).getByRole('combobox', { name });
    await waitFor(() => expect(box('Measure 1')).toHaveProperty('value', 'share'));
    await userEvent.selectOptions(box('Measure 1: Out of rows where: Add condition'), 'Active');
    await ready(views, 'Chart');
    await userEvent.click(within(views).getByRole('button', { name: 'Add measure' }));
    await waitFor(() => expect(box('Measure 2')).toHaveProperty('value', 'sum'));
    // A share waits for its condition: nothing is written before.
    await userEvent.selectOptions(box('Measure 2'), 'share');
    await userEvent.selectOptions(box('Measure 2'), 'count');
    await ready(views, 'Chart');
    await userEvent.selectOptions(box('Sort by…'), 'count');
    await ready(views, 'Chart');
    await waitFor(() =>
      expect(within(views).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false),
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    expect(reportSettings(files['views/item.yaml'], 'live')).toMatchObject({
      measures: [{ measure: 'share where active=true of active=true' }, { measure: 'count' }],
      sort: 'count',
    });
  });

  it('puts a group of a report across (faz-30/04)', async () => {
    const files = {
      'views/item.yaml': `${viewsYaml.trimEnd()}\n  live:\n    type: report\n    group_by: [unit]\n`,
      'objects/item.yaml': itemYaml,
    };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    await userEvent.click(await within(views).findByRole('tab', { name: /^Live/ }));
    await ready(views, 'Chart');
    expect(within(views).queryByLabelText('Across, as columns')).toBeNull();
    await userEvent.click(within(views).getByRole('button', { name: 'Add group' }));
    await userEvent.selectOptions(
      await within(views).findByLabelText('Across, as columns'),
      'unit',
    );
    await ready(views, 'Chart');
    await waitFor(() =>
      expect(within(views).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false),
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    expect(reportSettings(files['views/item.yaml'], 'live').columns).toBe('unit');
  });

  it('groups a report and fills a print by what stands behind a link (faz-29/03a)', async () => {
    const more =
      '  live:\n    type: report\n    group_by: [unit]\n    measures: [count]\n  paper:\n    type: print\n    header: [item_name]\n';
    const files = {
      'views/item.yaml': `${viewsYaml.trimEnd()}\n${more}`,
      'objects/item.yaml': itemYaml,
    };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    await userEvent.click(await within(views).findByRole('tab', { name: /^Live/ }));
    const box = (name: string) => within(views).getByRole('combobox', { name });
    await userEvent.selectOptions(box('Group 1'), 'Default supplier › Name');
    await ready(views, 'Chart');
    await userEvent.click(within(views).getByRole('tab', { name: /^Paper/ }));
    const header = await within(views).findByRole('group', { name: 'Fields at the top' });
    await userEvent.selectOptions(within(header).getByRole('combobox'), 'Default supplier › Name');
    await waitFor(() =>
      expect(within(views).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false),
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    expect(files['views/item.yaml']).toMatch(/group_by:\s*(\[|-) ?default_supplier\.supplier_name/);
    expect(files['views/item.yaml']).toMatch(
      /header:\s*(\[|- )item_name,?\s*(- )?default_supplier\.supplier_name/,
    );
  });

  it('makes a label of a print, and a sheet of labels (faz-32/05)', async () => {
    const files = {
      'views/item.yaml': `${viewsYaml.trimEnd()}\n  tag: { type: print, header: [item_name] }\n`,
      'objects/item.yaml': itemYaml,
    };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    await userEvent.click(await within(views).findByRole('tab', { name: /^Tag/ }));
    const save = async () => {
      const button = within(views).getByRole('button', { name: 'Save' });
      await waitFor(() => expect(button).toHaveProperty('disabled', false));
      await userEvent.click(button);
      expect(await within(views).findByText('Saved.')).toBeTruthy();
    };
    const size = await within(views).findByLabelText('Printed on');
    await userEvent.selectOptions(size, 'A label printer');
    const width = await within(views).findByLabelText('Width (mm)');
    await userEvent.clear(width);
    await userEvent.type(width, '50');
    await userEvent.tab();
    await save();
    expect(files['views/item.yaml']).toMatch(/paper: ?\{ ?width: 50, height: 29 ?\}/);
    await userEvent.selectOptions(
      await within(views).findByLabelText('Printed on'),
      'Sheets of labels',
    );
    const across = await within(views).findByLabelText('Labels across');
    await userEvent.clear(across);
    await userEvent.type(across, '2');
    await userEvent.tab();
    await save();
    expect(files['views/item.yaml']).not.toContain('paper:');
    expect(printSettings(files['views/item.yaml'], 'tag').size).toEqual({
      kind: 'sheet',
      columns: 2,
      rows: 8,
      margin: [12.9, 7.2],
      gap: [0, 2.5],
    });
  });

  it('takes them as columns, on cards and on entries of a calendar (faz-29/03b)', async () => {
    const files = {
      'views/item.yaml': `${viewsYaml.trimEnd()}\n  cards: { type: kanban, group_by: unit, card: [item_name] }\n  days: { type: calendar, date_field: created_at }\n`,
      'objects/item.yaml': itemYaml,
    };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    const add = async (tab: RegExp, group: string) => {
      await userEvent.click(await within(views).findByRole('tab', { name: tab }));
      const list = await within(views).findByRole('group', { name: group });
      await userEvent.selectOptions(within(list).getByRole('combobox'), 'Default supplier › Name');
    };
    await add(/^Cards/, 'Card fields');
    await ready(views, 'Color by');
    await add(/^Days/, 'What an entry says');
    await waitFor(() =>
      expect(within(views).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false),
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    const text = files['views/item.yaml'];
    expect(text).toMatch(/card: \[ ?item_name, default_supplier\.supplier_name ?\]/);
    expect(text).toMatch(/show: ?\[? ?-?\s*default_supplier\.supplier_name/);
  });

  it('puts a list in groups, and shows what is behind a link on the form (faz-29/03c)', async () => {
    const files = { 'views/item.yaml': viewsYaml, 'objects/item.yaml': itemYaml };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    const box = (name: string | RegExp) => within(views).findByRole('combobox', { name });
    await userEvent.selectOptions(await box('Group by'), 'created_at');
    expect(await box('Date unit of group 1')).toHaveProperty('value', 'month');
    await userEvent.click(within(views).getByRole('checkbox', { name: 'Last group first' }));
    await userEvent.selectOptions(await box('Group by'), 'Default supplier › Name');
    await userEvent.click(within(views).getByRole('tab', { name: /^Form/ }));
    await userEvent.selectOptions(await box('Section 1 Add field…'), 'Default supplier › Name');
    await waitFor(() =>
      expect(within(views).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false),
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    expect(files['views/item.yaml']).toContain('group_by: default_supplier.supplier_name');
    expect(files['views/item.yaml'].match(/default_supplier\.supplier_name/g)).toHaveLength(2);
  });

  it('writes a measure from its parts', () => {
    expect(measureText({ fn: 'sum', field: 'qty', where: 'kind=in', minus: 'kind=out' })).toBe(
      'sum:qty where kind=in minus kind=out',
    );
    // Parts the function does not take are left out; blanks would end a condition.
    expect(measureText({ fn: 'count', field: 'qty', of: 'a=1' })).toBe('count');
    expect(measureText({ fn: 'share', where: 'state=in work', minus: 'a=1' })).toBe(
      'share where state=in%20work',
    );
    expect(measureText({ fn: '' })).toBe('');
  });

  it('adds a report, a measure with a label and a chart, and saves it', async () => {
    const files = { 'views/item.yaml': viewsYaml, 'objects/item.yaml': itemYaml };
    setup(files);
    const views = await screen.findByRole('region', { name: 'Views' });
    await userEvent.type(
      within(views).getByRole('textbox', { name: 'New view name, optional' }),
      'prices',
    );
    await userEvent.selectOptions(
      within(views).getByRole('combobox', { name: 'Add view…' }),
      'Report',
    );
    expect(await within(views).findByRole('tab', { name: /Prices \(Report\)/ })).toBeTruthy();
    await ready(views, 'Chart');
    expect(within(views).getByRole('combobox', { name: 'Group 1' })).toHaveProperty(
      'value',
      'unit',
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Add measure' }));
    await ready(views, 'Chart');
    expect(within(views).getByRole('combobox', { name: 'Field of measure 2' })).toHaveProperty(
      'value',
      'last_price',
    );
    await userEvent.selectOptions(
      within(views).getByRole('combobox', { name: 'Measure 2' }),
      'avg',
    );
    await ready(views, 'Chart');
    await userEvent.type(
      within(views).getByRole('textbox', { name: 'Label of measure 2' }),
      'Price',
    );
    await userEvent.tab();
    await ready(views, 'Chart');
    await userEvent.selectOptions(within(views).getByRole('combobox', { name: 'Chart' }), 'bar');
    await waitFor(() =>
      expect(within(views).getByLabelText('Preview').textContent).toMatch(/^\/item\/views\/prices/),
    );
    await waitFor(() =>
      expect(within(views).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false),
    );
    await userEvent.click(within(views).getByRole('button', { name: 'Save' }));
    expect(await within(views).findByText('Saved.')).toBeTruthy();
    expect(reportSettings(files['views/item.yaml'], 'prices')).toMatchObject({
      steps: [],
      x: '',
      y: '',
      groupBy: [{ field: 'unit', by: '' }],
      measures: [{ measure: 'count' }, { measure: 'avg:last_price', label: 'Price' }],
      columns: '',
      sort: '',
      filter: '',
      totals: true,
      chart: 'bar',
    });
  });
});
