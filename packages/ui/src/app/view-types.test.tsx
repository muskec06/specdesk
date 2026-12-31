// SPDX-License-Identifier: AGPL-3.0-or-later
/** Every view type in the studio, hidden objects and gallery pictures (faz-19/03b). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  hiddenOf,
  hiddenOps,
  menuChoices,
  menuOf,
  putOnMenuOps,
  renderMenu,
} from '../model/menu-editor.js';
import { modelRows, objectFields } from '../model/object-editor.js';
import { pageOf, pictureOps } from '../model/page-editor.js';
import {
  addPrintSectionOps,
  printOps,
  printSectionOps,
  printSendOps,
  printSettings,
  viewCode,
  viewCodeOps,
  printTableOps,
  removePrintSectionOps,
} from '../model/view-editor-paper.js';
import {
  calendarOps,
  calendarSettings,
  kanbanOps,
  kanbanSettings,
  newViewOps,
  newViewsFile,
  objectViews,
  openView,
  renderViews,
  VIEW_KINDS,
  viewRoute,
} from '../model/view-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');
const poYaml = read('objects/purchase_order.yaml');
const poViews = read('views/purchase_order.yaml');
const rows = objectFields(poYaml).rows;
let model: SpecModel;
beforeAll(async () => {
  await import('./studio.js');
  model = (await loadSpecDir(APP)).model!;
});

describe('new views', () => {
  const make = (type: (typeof VIEW_KINDS)[number], from = rows) =>
    newViewOps([], 'x', type, from) as { at: string; set: Record<string, unknown> }[] | string;

  it('starts every type with what the object has', () => {
    const set = (type: (typeof VIEW_KINDS)[number]) => (make(type) as { set: unknown }[])[0]!.set;
    expect(set('list')).toEqual({
      type: 'list',
      columns: ['supplier', 'request', 'order_date', 'delivery_date'],
    });
    expect(set('form')).toEqual({ type: 'form' });
    expect(set('kanban')).toMatchObject({ group_by: 'status' });
    expect(set('calendar')).toEqual({ type: 'calendar', date_field: 'order_date' });
    expect(set('master_detail')).toMatchObject({ columns: ['supplier', 'request', 'order_date'] });
    expect(set('report')).toMatchObject({ measures: ['count'] });
    expect(set('print')).toMatchObject({
      header: ['supplier', 'request', 'order_date'],
      tables: { lines: ['item', 'qty', 'price', 'tax_rate', 'amount'] },
    });
  });

  it('says what a type needs', () => {
    expect(make('kanban', [])).toMatch(/needs a select field/);
    expect(make('calendar', [])).toMatch(/needs a date/);
  });

  it('takes the fields of a package object from the model', () => {
    const def = model.objects.find((o) => o.name === 'purchase_order')!;
    expect(modelRows(def).map((r) => r.name)).toEqual(rows.map((r) => r.name));
    expect(modelRows(def).find((r) => r.name === 'supplier')!.settings['to']).toBe('supplier');
    expect(newViewsFile('purchase_order', rows)).toBe(
      'object: purchase_order\nviews:\n  list: { type: list, columns: [supplier, request, order_date, delivery_date] }\n',
    );
  });
});

describe('board, calendar and print settings', () => {
  it('sets colors and limits of a board', () => {
    const cur = kanbanSettings(
      'views: { b: { type: kanban, group_by: status, limits: { open: 3 } } }',
      'b',
    );
    expect(cur.limits).toEqual({ open: 3 });
    const limit = (option: string, text: string) =>
      kanbanOps('b', cur, { limit: { option, text } });
    expect(limit('done', '5')).toEqual([{ at: 'views.b.limits', set: { open: 3, done: 5 } }]);
    expect(limit('open', '')).toEqual([{ at: 'views.b.limits', remove: true }]);
    expect(limit('open', '3')).toEqual([]);
    expect(limit('open', '0')).toMatch(/above 0/);
    expect(kanbanOps('b', cur, { colorBy: 'priority' })).toEqual([
      { at: 'views.b.color_by', set: 'priority' },
    ]);
    // Limits name the options of the old field.
    expect(kanbanOps('b', cur, { groupBy: 'priority' })).toEqual([
      { at: 'views.b.group_by', set: 'priority' },
      { at: 'views.b.limits', remove: true },
    ]);
  });

  it('edits a calendar', () => {
    const cur = calendarSettings(poViews, 'schedule');
    expect(cur).toEqual({
      date: 'order_date',
      end: '',
      groupBy: '',
      colorBy: 'status',
      show: [],
      filter: '',
    });
    expect(calendarOps('schedule', cur, { groupBy: 'supplier' })).toEqual([
      { at: 'views.schedule.group_by', set: 'supplier' },
    ]);
    expect(calendarOps('schedule', cur, { show: ['supplier.name'] })).toEqual([
      { at: 'views.schedule.show', set: ['supplier.name'] },
    ]);
    expect(calendarOps('schedule', cur, { end: 'delivery_date', colorBy: '' })).toEqual([
      { at: 'views.schedule.end_field', set: 'delivery_date' },
      { at: 'views.schedule.color_by', remove: true },
    ]);
  });

  it('writes the states of a draft short until there is a condition (D-336)', () => {
    const name = 'p';
    const of = (draft: string) => printSettings(`views:\n  p:\n    type: print\n${draft}`, name);
    const at = 'views.p.draft';
    const none = of('');
    expect(printOps(name, none, { draft: ['open'] })).toEqual([{ at, set: ['open'] }]);
    expect(printOps(name, none, { draftWhere: 'n=1' })).toEqual([{ at, set: { where: 'n=1' } }]);
    const both = of('    draft: { states: [open], where: n=1 }\n');
    expect(both).toMatchObject({ draft: ['open'], draftWhere: 'n=1' });
    expect(printOps(name, both, { draftWhere: 'n=1', title: '' })).toEqual([]);
    expect(printOps(name, both, { draftWhere: '' })).toEqual([{ at, set: ['open'] }]);
    expect(printOps(name, both, { draft: [] })).toEqual([{ at, set: { where: 'n=1' } }]);
    const listed = of('    draft: [open]\n');
    expect(listed.draft).toEqual(['open']);
    expect(printOps(name, listed, { draft: [] })).toEqual([{ at, remove: true }]);
  });

  it('edits a print format', () => {
    const { views } = objectViews(poViews);
    const name = views.find((v) => v.type === 'print')!.name;
    const cur = printSettings(poViews, name);
    const at = `views.${name}`;
    expect(cur.tables).toEqual({ lines: ['item', 'qty', 'price', 'tax_rate', 'amount'] });
    expect(printOps(name, cur, { title: 'Order', header: [] })).toEqual([
      { at: `${at}.title`, set: 'Order' },
      { at: `${at}.header`, remove: true },
    ]);
    expect(viewCode(poViews, name)).toBe('');
    expect(viewCodeOps(name, 'qr')).toEqual([{ at: `${at}.code`, set: 'qr' }]);
    expect(viewCodeOps(name, '')).toEqual([{ at: `${at}.code`, remove: true }]);
    expect(printSectionOps(name, 0, cur.sections[0]!, { label: 'From' })).toEqual([
      { at: `${at}.sections.0.label.en`, set: 'From' },
    ]);
    expect(printSectionOps(name, 0, cur.sections[0]!, { fields: [] })).toMatch(/needs a field/);
    expect(addPrintSectionOps(name, cur, 'notes')).toEqual([
      { at: `${at}.sections.-`, set: { fields: ['notes'] } },
    ]);
    expect(removePrintSectionOps(name, cur, 0)).toEqual([{ at: `${at}.sections`, remove: true }]);
    expect(printTableOps(name, cur, 'lines', ['item'])).toEqual([
      { at: `${at}.tables.lines`, set: ['item'] },
    ]);
    expect(printTableOps(name, cur, 'lines', [])).toEqual([{ at: `${at}.tables`, remove: true }]);
    const { send } = cur;
    expect(send.to).toEqual(['supplier.email']);
    expect(printSendOps(name, send, { to: 'supplier.email' })).toEqual([]);
    expect(printSendOps(name, send, { to: 'notes' })).toEqual([
      { at: `${at}.send.to`, set: 'notes' },
    ]);
    expect(printSendOps(name, send, { to: '' })).toEqual([{ at: `${at}.send`, remove: true }]);
    expect(printSendOps(name, send, { subject: 'Order {record_name}' })).toEqual([
      { at: `${at}.send.subject.en`, set: 'Order {record_name}' },
    ]);
    expect(printSendOps(name, { ...send, to: [] }, { to: 'notes' })).toEqual([
      { at: `${at}.send`, set: { to: 'notes' } },
    ]);
    expect(viewRoute('purchase_order', name, 'print')).toBe(`/purchase_order/@1/print/${name}`);
    const text = renderViews(
      'purchase_order',
      views,
      views.map((v) => openView(poViews, v.name, v.type)),
    );
    expect(text).toContain('    dates: order_date');
    expect(text).toContain('    section "Supplier": supplier, request');
    expect(text).toContain('    table lines: item, qty, price, tax_rate, amount');
  });
});

describe('menu and pictures', () => {
  it('offers named views and hides objects', () => {
    expect(menuChoices(['item'], ['home'], model.views)).toEqual(
      expect.arrayContaining(['item', 'page:home', 'purchase_order/spend']),
    );
    expect(hiddenOf('hidden: [a]\n')).toEqual(['a']);
    expect(hiddenOps(['a'], 'b', true)).toEqual([{ at: 'hidden', set: ['a', 'b'] }]);
    expect(hiddenOps(['a'], 'a', false)).toEqual([{ at: 'hidden', remove: true }]);
    expect(hiddenOps(['a'], 'a', true)).toEqual([]);
    const menu = menuOf('menu:\n  - items: [b]\n');
    expect(putOnMenuOps(menu, 'a', ['a'])).toEqual([
      { at: 'hidden', remove: true },
      { at: 'menu.0.items.-', set: 'a' },
    ]);
    expect(renderMenu(menu, ['a', 'b', 'c'], ['a'])).toBe(
      'menu:\n  (no heading): b\n  not on the menu: c\n  hidden: a',
    );
  });

  it('edits the text and link of a gallery picture', () => {
    const page = pageOf(
      'pages:\n  p:\n    type: page\n    blocks:\n      - gallery: { images: [{ src: assets/a.png, alt: Front, to: item }] }\n',
      'p',
    )!;
    const block = page.blocks[0]!;
    const at = 'pages.p.blocks.0.gallery.images.0';
    expect(pictureOps(block, 0, { alt: 'Ön', to: '' }, 'tr')).toEqual([
      { at: `${at}.alt`, set: { en: 'Front', tr: 'Ön' } },
      { at: `${at}.to`, remove: true },
    ]);
  });
});

describe('view types on screen', () => {
  const show = (files: Record<string, string>, path: string) =>
    render(
      <App
        source={fakeSource({
          model,
          roles: ['buyer'],
          signedIn: true,
          studio: { ok: true, summary: 'ok', diagnostics: [] },
          studioFiles: files,
        })}
        initialPath={path}
      />,
    );
  const save = async () => {
    const button = screen.getAllByRole('button', { name: 'Save' })[0]!;
    await waitFor(() => expect(button).toHaveProperty('disabled', false));
    await userEvent.click(button);
    await screen.findByText('Saved.');
  };
  const add = async (name: string, type: string) => {
    await userEvent.type(
      await screen.findByRole('textbox', { name: 'New view name, optional' }),
      name,
    );
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Add view…' }), type);
  };
  const enabled = async (find: () => HTMLElement) => {
    await waitFor(() => expect(find().closest('fieldset')).toHaveProperty('disabled', false));
    return find();
  };

  it('starts the views of an object without a file, then adds a calendar', async () => {
    const files: Record<string, string> = { 'objects/purchase_order.yaml': poYaml };
    show(files, '/studio/view/purchase_order');
    const start = await screen.findByRole('button', { name: 'Start with a list view' });
    await waitFor(() => expect(start).toHaveProperty('disabled', false));
    await userEvent.click(start);
    await add('plan', 'Calendar');
    await screen.findByRole('tab', { name: /^Plan/ });
    await userEvent.selectOptions(
      await enabled(() => screen.getByRole('combobox', { name: 'End date' })),
      'delivery_date',
    );
    await save();
    const out = files['views/purchase_order.yaml']!;
    expect(objectViews(out).views.map((v) => v.type)).toEqual(['list', 'calendar']);
    expect(calendarSettings(out, 'plan')).toMatchObject({
      date: 'order_date',
      end: 'delivery_date',
    });
  });

  it('adds a print view and limits a board column', async () => {
    const files = { 'objects/purchase_order.yaml': poYaml, 'views/purchase_order.yaml': poViews };
    show(files, '/studio/view/purchase_order');
    await add('slip', 'Print');
    await screen.findByRole('tab', { name: /^Slip/ });
    const cols = await enabled(() => screen.getByRole('group', { name: 'Columns of Items' }));
    await userEvent.click(within(cols).getByRole('button', { name: 'Unit price Remove' }));
    await screen.findByText('2 unsaved changes');
    expect(screen.getByRole('group', { name: 'DRAFT also where' })).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: /^Board/ }));
    const limit = await enabled(() =>
      screen.getByRole('textbox', { name: 'Sent to supplier limit' }),
    );
    await userEvent.type(limit, '4');
    await userEvent.tab();
    await screen.findByText('3 unsaved changes');
    await save();
    const out = files['views/purchase_order.yaml'];
    expect(printSettings(out, 'slip').tables['lines']).not.toContain('price');
    expect(printSettings(out, 'slip')).toMatchObject({ draft: [], draftWhere: '' });
    expect(kanbanSettings(out, 'board').limits).toEqual({ sent: 4 });
  });

  it('asks for one preview after several quick edits', async () => {
    const files = { 'objects/purchase_order.yaml': poYaml, 'views/purchase_order.yaml': poViews };
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      studio: { ok: true, summary: 'ok', diagnostics: [] },
      studioFiles: files,
    });
    const routes: string[] = [];
    const real = source.studioPreview!.bind(source);
    source.studioPreview = (path, ops, route) => {
      routes.push(`${route} ${ops.length}`);
      return real(path, ops, route);
    };
    render(<App source={source} initialPath="/studio/view/purchase_order" />);
    await screen.findByRole('textbox', { name: 'New view name, optional' });
    await waitFor(() => expect(routes).toHaveLength(1));
    for (const tab of [/^Calendar/, /^Spend by supplier/, /^Board/])
      await userEvent.click(screen.getByRole('tab', { name: tab }));
    await waitFor(() =>
      expect(screen.getByLabelText('Preview').textContent).toMatch(/views\/board/),
    );
    expect(routes.length).toBeLessThanOrEqual(3);
    expect(routes.at(-1)).toBe('/purchase_order/views/board 0');
  });

  it('hides an object from the menu', async () => {
    const files = { 'views/_app.yaml': 'menu:\n  - items: [item]\n' };
    show(files, '/studio/app/menu');
    await userEvent.click(await screen.findByRole('checkbox', { name: 'supplier Hidden' }));
    await save();
    expect(hiddenOf(files['views/_app.yaml'])).toEqual(['supplier']);
  });
});
