// SPDX-License-Identifier: AGPL-3.0-or-later
/** One condition of every place in the studio, set without typing query text (faz-19/03c). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');
let model: SpecModel;
beforeAll(async () => {
  // Their own chunks: load them here, not within a find's few seconds.
  await Promise.all([
    import('./studio.js'),
    import('./view-editor.js'),
    import('./report-editor.js'),
    import('./form-editor.js'),
    import('./page-editor.js'),
    import('./cards-editor.js'),
    import('./marks-editor.js'),
  ]);
  model = (await loadSpecDir(APP)).model!;
});

const PO = {
  'objects/purchase_order.yaml': read('objects/purchase_order.yaml'),
  'views/purchase_order.yaml': read('views/purchase_order.yaml'),
};
const VIEWS = `object: purchase_order
views:
  list: { type: list, columns: [supplier] }
  board: { type: kanban, group_by: status }
  plan: { type: calendar, date_field: order_date }
  browse: { type: master_detail, columns: [supplier] }
  spend: { type: report, measures: [count] }
  form: { type: form }
`;

const show = (files: Record<string, string>, path: string) => {
  cleanup();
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
};
const settled = async (n: number) => {
  await screen.findByText(`${n} unsaved change${n === 1 ? '' : 's'}`);
  await waitFor(() =>
    expect(screen.getAllByRole('button', { name: 'Save' })[0]).toHaveProperty('disabled', false),
  );
};
const save = async () => {
  await userEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]!);
  await screen.findByText('Saved.');
};
const pick = (name: string, option: string) =>
  userEvent.selectOptions(screen.getByRole('combobox', { name }), option);
const add = async (name: string, field: string) => {
  const select = await screen.findByRole('combobox', { name: `${name}: Add condition` });
  await waitFor(() => expect(select.closest('fieldset')).toHaveProperty('disabled', false));
  await userEvent.selectOptions(select, field);
};

describe('condition editor', () => {
  it('sets the filter of every view that has one, and a form rule', async () => {
    const files: Record<string, string> = { ...PO, 'views/purchase_order.yaml': VIEWS };
    show(files, '/studio/view/purchase_order');
    let n = 0;
    for (const tab of ['list', 'board', 'plan', 'browse', 'spend']) {
      await userEvent.click(await screen.findByRole('tab', { name: new RegExp(`^${tab}`, 'i') }));
      await add('Filter', 'Status');
      await pick('Filter 1 Value', 'Approved');
      await settled(++n);
    }
    await userEvent.click(screen.getByRole('tab', { name: /^Form/ }));
    await add('Condition', 'Status');
    await pick('Condition 1 Operator', 'is not');
    await pick('Condition 1 Value', 'Draft');
    await userEvent.selectOptions(
      within(screen.getByRole('group', { name: 'Rules' })).getByRole('combobox', { name: 'Field' }),
      'notes',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    await settled(++n);
    await save();
    const { views } = parse(files['views/purchase_order.yaml']!) as {
      views: Record<string, { filter?: string; rules?: unknown }>;
    };
    for (const v of ['list', 'board', 'plan', 'browse', 'spend'])
      expect(views[v]!.filter, v).toBe('status=approved');
    expect(views['form']!.rules).toEqual({ notes: { show_if: 'status[ne]=draft' } });
  }, 30_000);

  it('sets a row rule, the condition of a transition and a link filter', async () => {
    const files: Record<string, string> = { ...PO };
    show(files, '/studio/object/purchase_order');
    await add('buyer Rows where', 'Created by');
    await settled(1);
    await userEvent.click(screen.getByRole('button', { name: 'approve Conditions' }));
    await add('approve Only if', 'Delivery date');
    await pick('approve Only if 2 Operator', 'from');
    await pick('approve Only if 2 Value: compare with', 'Order date of this record');
    await settled(2);
    await userEvent.click(screen.getByRole('button', { name: 'supplier Settings' }));
    const filter = screen.getByRole('group', { name: 'supplier Only records where' });
    await userEvent.selectOptions(
      within(filter).getByRole('combobox', { name: /Add condition/ }),
      'Tax ID',
    );
    await pick('supplier Only records where 2 Operator', 'is not empty');
    await settled(3);
    await save();
    const o = parse(files['objects/purchase_order.yaml']!) as {
      permissions: Record<string, { where?: string }>;
      fields: Record<string, { filter?: string }>;
      workflow: { transitions: Record<string, { if?: string }> };
    };
    expect(o.permissions['buyer']!.where).toBe('created_by=$user');
    expect(o.workflow.transitions['approve']!.if).toBe(
      'grand_total > 0 and delivery_date >= order_date',
    );
    expect(o.fields['supplier']!.filter).toBe('active=true&tax_id[null]=false');
  }, 30_000);

  it('picks the sort of a list block (faz-20/01)', async () => {
    const files = {
      'views/_app.yaml':
        'pages:\n  p:\n    type: page\n    blocks:\n      - list: { object: purchase_order }\n',
    };
    show(files, '/studio/page/p');
    const name = 'Block 1 (List) Sort';
    const box = await screen.findByRole('combobox', { name: `${name}: Sort by…` });
    await waitFor(() => expect(box.closest('fieldset')).toHaveProperty('disabled', false));
    await userEvent.selectOptions(box, 'status');
    await settled(1);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Status Descending' }));
    await settled(2);
    await save();
    expect(files['views/_app.yaml']).toMatch(/sort: ["']?-status/);
  }, 30_000);

  it('sets the filter of a block, with several options and a moving date', async () => {
    const files = {
      'views/_app.yaml':
        'pages:\n  p:\n    type: page\n    blocks:\n      - kpi: { object: purchase_order, measure: count }\n',
    };
    show(files, '/studio/page/p');
    const name = 'Block 1 (Figure) Filter';
    await add(name, 'Status');
    await pick(`${name} 1 Operator`, 'is one of');
    expect(screen.getByText('Choose a value: saved only then.')).toBeTruthy();
    await userEvent.click(screen.getByRole('checkbox', { name: `${name} 1 Value Draft` }));
    await settled(1);
    await userEvent.click(
      screen.getByRole('checkbox', { name: `${name} 1 Value Sent to supplier` }),
    );
    await settled(2);
    await add(name, 'Order date');
    await pick(`${name} 2 Operator`, 'before');
    await pick(`${name} 2 Value: compare with`, 'today');
    await settled(3);
    await userEvent.type(
      screen.getByRole('spinbutton', { name: `${name} 2 Value: plus or minus` }),
      '-7',
    );
    await userEvent.tab();
    await settled(4);
    await save();
    expect(files['views/_app.yaml']).toContain('status[in]=draft,sent&order_date[lt]=$today-7d');
    // The first day of a period is moved by whole ones, so it has no unit to choose.
    await pick(`${name} 2 Value: compare with`, 'start of this month');
    await settled(1);
    expect(screen.queryByRole('combobox', { name: `${name} 2 Value: unit` })).toBeNull();
    await userEvent.type(
      screen.getByRole('spinbutton', { name: `${name} 2 Value: plus or minus` }),
      '-1',
    );
    await userEvent.tab();
    await settled(2);
    await save();
    await waitFor(() => expect(files['views/_app.yaml']).toContain('order_date[lt]=$month-1'));
    await waitFor(() => expect(screen.queryByText(/unsaved change/)).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: `${name} 1 Remove` }));
    await settled(1);
    await save();
    expect(files['views/_app.yaml']).toMatch(/filter: ["']?order_date\[lt\]=\$month-1/);
  }, 30_000);

  it('keeps the text at hand, and shows only it for what it cannot say', async () => {
    const files: Record<string, string> = {
      ...PO,
      'objects/purchase_order.yaml': PO['objects/purchase_order.yaml'].replace(
        'if: grand_total > 0',
        'if: grand_total > 0 or notes != null',
      ),
    };
    show(files, '/studio/object/purchase_order');
    await userEvent.click(await screen.findByRole('button', { name: 'approve Conditions' }));
    const text = await screen.findByRole('textbox', { name: 'approve Only if' });
    expect(text).toHaveProperty('value', 'grand_total > 0 or notes != null');
    expect(screen.getByText('This one works as text only.')).toBeTruthy();
    await waitFor(() => expect(text.closest('fieldset')).toHaveProperty('disabled', false));
    await userEvent.clear(text);
    await userEvent.type(text, 'grand_total > 5');
    await userEvent.tab();
    await settled(1);
    expect(screen.getByRole('spinbutton', { name: 'approve Only if 1 Value' })).toHaveProperty(
      'value',
      '5',
    );
    await userEvent.click(screen.getByRole('button', { name: 'approve Only if: As text' }));
    expect(screen.getByRole('textbox', { name: 'approve Only if' })).toHaveProperty(
      'value',
      'grand_total > 5',
    );
  }, 30_000);
});
