// SPDX-License-Identifier: AGPL-3.0-or-later
/** Child tables, transition conditions, form rules and related lists (faz-19/03a). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import { transitionOps, workflowOf } from '../model/access-editor.js';
import {
  addFieldOps,
  allRows,
  editOps,
  moveOps,
  objectFields,
  removeFieldOps,
  renameOps,
  renderObjectFields,
  settingOps,
  settingsOf,
  wasSaved,
} from '../model/object-editor.js';
import {
  addRelatedOps,
  formRules,
  objectViews,
  openView,
  relatedChoices,
  relatedLists,
  relatedOps,
  removeRelatedOps,
  renderViews,
  ruleOps,
} from '../model/view-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');
const poYaml = read('objects/purchase_order.yaml');
const poViews = read('views/purchase_order.yaml');
let model: SpecModel;
beforeAll(async () => {
  await import('./studio.js');
  model = (await loadSpecDir(APP)).model!;
});

describe('child table model', () => {
  const rows = objectFields(poYaml).rows;
  const lines = rows.find((r) => r.name === 'lines')!;
  const qty = lines.children.find((r) => r.name === 'qty')!;

  it('reads the columns with their place in the file', () => {
    expect(lines.children.map((r) => r.ref)).toEqual([
      'lines.item',
      'lines.qty',
      'lines.price',
      'lines.tax_rate',
      'lines.amount',
    ]);
    expect(qty).toMatchObject({ path: 'fields.lines.fields.qty', type: 'decimal', required: true });
    expect(settingsOf('text')).toContain('widget');
    expect(settingsOf('text', true)).not.toContain('widget');
    expect(renderObjectFields([lines])).toContain('\n    qty: decimal');
  });

  it('writes edits at the column', () => {
    const at = 'fields.lines.fields.qty';
    expect(editOps(qty, { required: false })).toEqual([{ at: `${at}.required`, remove: true }]);
    expect(settingOps(qty, 'min', '1')).toEqual([{ at: `${at}.min`, set: 1 }]);
    expect(moveOps(qty, -1)).toEqual([{ at, move: -1 }]);
    expect(removeFieldOps(qty)).toEqual([{ at, remove: true }]);
    expect(addFieldOps(lines.children, 'note', 'text', lines)).toEqual([
      { at: 'fields.lines.fields.note', set: { type: 'text' } },
    ]);
    expect(addFieldOps(lines.children, 'qty', 'text', lines)).toBe("'qty' already exists");
  });

  it('keeps the data of a renamed column, also when its table was renamed first', () => {
    const saved = new Set(allRows(rows).map((r) => r.ref));
    expect(renameOps(lines.children, qty, 'amount_of', wasSaved(saved, qty, lines))).toEqual([
      { at: 'fields.lines.fields.qty', rename: 'amount_of' },
      { at: 'fields.lines.fields.amount_of.renamed_from', set: 'qty' },
    ]);
    expect(wasSaved(saved, qty, { ...lines, name: 'items', renamedFrom: 'lines' })).toBe(true);
    expect(wasSaved(saved, qty, { ...lines, name: 'items' })).toBe(false);
  });

  it('shows a message of a column once', () => {
    const line = qty.line;
    const d = [{ file: 'x', line, code: 'SD011', message: 'm', hint: '' }];
    expect(renderObjectFields(objectFields(poYaml, 'en', d).rows).match(/SD011/g)).toHaveLength(1);
  });
});

describe('transition conditions model', () => {
  const wf = workflowOf(poYaml)!;
  const tr = (n: string) => wf.transitions.find((x) => x.name === n)!;
  const at = 'workflow.transitions';

  it('reads and writes if, require and set', () => {
    expect(tr('approve')).toMatchObject({
      if: 'grand_total > 0',
      set: [
        { field: 'approved_by', value: '$user' },
        { field: 'approved_at', value: 'now()' },
      ],
    });
    expect(tr('send').require).toEqual(['delivery_date']);
    expect(transitionOps(tr('approve'), { if: ' ' })).toEqual([
      { at: `${at}.approve.if`, remove: true },
    ]);
    expect(transitionOps(tr('send'), { require: [] })).toEqual([
      { at: `${at}.send.require`, remove: true },
    ]);
    const set = (n: string, field: string, value: string) =>
      transitionOps(tr(n), { set: { field, value } });
    expect(set('send', 'notes', "'sent'")).toEqual([{ at: `${at}.send.set.notes`, set: "'sent'" }]);
    expect(set('approve', 'approved_at', 'now()')).toEqual([]);
    expect(set('approve', 'approved_at', '')).toEqual([
      { at: `${at}.approve.set.approved_at`, remove: true },
    ]);
    expect(set('send', 'notes', '')).toMatch(/write a value/);
    const one = { ...tr('approve'), set: [{ field: 'notes', value: 'x' }] };
    expect(transitionOps(one, { set: { field: 'notes', value: '' } })).toEqual([
      { at: `${at}.approve.set`, remove: true },
    ]);
  });
});

describe('form rules and related lists model', () => {
  const rules = formRules(poViews, 'form');

  it('reads and writes rules', () => {
    expect(rules).toEqual([
      { field: 'approved_at', showIf: 'status[in]=approved,sent,received', requireIf: '' },
    ]);
    const at = 'views.form.rules';
    expect(ruleOps('form', rules, 'approved_at', { showIf: '' })).toEqual([{ at, remove: true }]);
    expect(ruleOps('form', rules, 'approved_at', { requireIf: 'status=sent' })).toEqual([
      { at: `${at}.approved_at.require_if`, set: 'status=sent' },
    ]);
    expect(ruleOps('form', rules, 'notes', { showIf: 'status=sent' })).toEqual([
      { at: `${at}.notes`, set: { show_if: 'status=sent' } },
    ]);
    expect(ruleOps('form', [], 'notes', {})).toMatch(/when the rule applies/);
  });

  it('offers the lists the links allow and writes them', () => {
    const objects = [
      { name: 'po', fields: [{ name: 'supplier', type: 'link', to: 'supplier' }] },
      { name: 'contact', fields: [{ name: 'by', type: 'link', to: 'user' }] },
    ];
    expect(relatedChoices('supplier', [], objects, [])).toEqual([
      { object: 'po', linkField: 'supplier', match: '' },
    ]);
    const same = relatedChoices('quote', [{ name: 'vendor', to: 'supplier' }], objects, []);
    expect(same).toEqual([{ object: 'po', linkField: 'supplier', match: 'vendor' }]);
    const at = 'views.form.related';
    expect(addRelatedOps('form', [], same[0]!)).toEqual([
      { at, set: [{ object: 'po', link_field: 'supplier', match: 'vendor' }] },
    ]);
    const lists = relatedLists(read('views/supplier.yaml'), 'form');
    expect(relatedChoices('supplier', [], objects, [{ ...same[0]!, match: '' }])).toEqual([]);
    expect(relatedOps('form', 0, lists[0]!, { columns: [], sort: 'status' })).toEqual([
      { at: `${at}.0.columns`, remove: true },
      { at: `${at}.0.sort`, set: 'status' },
    ]);
    expect(removeRelatedOps('form', lists, 1)).toEqual([{ at: `${at}.1`, remove: true }]);
    expect(removeRelatedOps('form', [lists[0]!], 0)).toEqual([{ at, remove: true }]);
  });

  it('renders both as text', () => {
    const text = (src: string) =>
      renderViews('x', objectViews(src).views, openView(src, 'form', 'form'));
    expect(text(poViews)).toContain(
      '    rule approved_at: show if status[in]=approved,sent,received',
    );
    expect(text(read('views/supplier.yaml'))).toContain(
      '    related purchase_order by supplier: record_name, order_date, status, grand_total sort -order_date',
    );
  });
});

describe('rules and tables on screen', () => {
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
  const settled = (n: number) => screen.findByText(`${n} unsaved change${n === 1 ? '' : 's'}`);
  const save = async () => {
    const button = screen.getAllByRole('button', { name: 'Save' })[0]!;
    await waitFor(() => expect(button).toHaveProperty('disabled', false));
    await userEvent.click(button);
    await screen.findByText('Saved.');
  };

  it('edits the columns of a child table', async () => {
    const files = { 'objects/purchase_order.yaml': poYaml };
    show(files, '/studio/object/purchase_order');
    await userEvent.click(await screen.findByRole('button', { name: 'lines Settings' }));
    const table = screen.getByRole('table', { name: 'Columns of lines' });
    await userEvent.click(within(table).getByRole('checkbox', { name: 'lines.price Required' }));
    await settled(1);
    const type = screen.getByRole('combobox', { name: 'lines New field type' });
    expect(within(type).queryByRole('option', { name: 'table' })).toBeNull();
    await userEvent.type(screen.getByRole('textbox', { name: 'lines New field name' }), 'note');
    await userEvent.click(screen.getByRole('button', { name: 'lines Add field' }));
    expect(await screen.findByRole('textbox', { name: 'lines.note Label' })).toBeTruthy();
    await save();
    const lines = objectFields(files['objects/purchase_order.yaml']).rows.find(
      (r) => r.name === 'lines',
    )!;
    expect(lines.children.map((r) => r.name)).toContain('note');
    expect(lines.children.find((r) => r.name === 'price')!.required).toBe(false);
  });

  it('edits what a transition needs and writes', async () => {
    const files = { 'objects/purchase_order.yaml': poYaml };
    show(files, '/studio/object/purchase_order');
    await userEvent.click(await screen.findByRole('button', { name: 'send Conditions' }));
    const need = () => screen.getByRole('group', { name: 'send Needs a value in' });
    await userEvent.selectOptions(within(need()).getByRole('combobox'), 'notes');
    await settled(1);
    const field = () => screen.getByRole('combobox', { name: 'Field to write' });
    await waitFor(() => expect(field().closest('fieldset')).toHaveProperty('disabled', false));
    await userEvent.selectOptions(field(), 'order_date');
    await userEvent.type(screen.getByRole('textbox', { name: 'Value' }), 'today()');
    await userEvent.click(screen.getByRole('button', { name: 'Add value' }));
    await settled(2);
    await save();
    const send = workflowOf(files['objects/purchase_order.yaml'])!.transitions.find(
      (x) => x.name === 'send',
    );
    expect(send).toMatchObject({
      require: ['delivery_date', 'notes'],
      set: [{ field: 'order_date', value: 'today()' }],
    });
  });

  it('adds a rule and a related list to a form', async () => {
    const files = {
      'objects/supplier.yaml': read('objects/supplier.yaml'),
      'views/supplier.yaml': 'object: supplier\nviews:\n  form: { type: form }\n',
    };
    show(files, '/studio/view/supplier');
    await userEvent.click(await screen.findByRole('tab', { name: /^form/ }));
    const rules = () => screen.getByRole('group', { name: 'Rules' });
    await waitFor(() =>
      expect(within(rules()).getByRole('option', { name: 'supplier_name' })).toBeTruthy(),
    );
    await userEvent.selectOptions(
      within(rules()).getByRole('combobox', { name: 'Field' }),
      'tax_id',
    );
    await userEvent.click(
      within(rules()).getByRole('button', { name: 'Condition: Add condition' }),
    );
    await userEvent.selectOptions(
      within(rules()).getByRole('combobox', { name: 'Condition 1 Field' }),
      'Active',
    );
    await userEvent.click(within(rules()).getByRole('button', { name: 'Add rule' }));
    await settled(1);
    const add = () => screen.getByRole('combobox', { name: 'Add related list' });
    await waitFor(() => expect(add().closest('fieldset')).toHaveProperty('disabled', false));
    await userEvent.selectOptions(add(), 'Purchase Order (by supplier)');
    await settled(2);
    await save();
    expect(formRules(files['views/supplier.yaml'], 'form')).toEqual([
      { field: 'tax_id', showIf: 'active=true', requireIf: '' },
    ]);
    expect(relatedLists(files['views/supplier.yaml'], 'form')).toMatchObject([
      { object: 'purchase_order', linkField: 'supplier', match: '' },
    ]);
  });
});
