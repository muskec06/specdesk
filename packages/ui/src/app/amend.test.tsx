// SPDX-License-Identifier: AGPL-3.0-or-later
/** Correcting a closed record (D-250) on its form, in lists and boards, and in the text form. */
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { boardQuery } from '../model/board.js';
import { SourceError, type DocLike } from '../model/source.js';
import { loadFormView } from '../model/form-view.js';
import { loadListView } from '../model/list-view.js';
import { fakeSource } from '../testing/fake-source.js';
import { fakeUser } from '../testing/fake-parts.js';
import { renderForm } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});
beforeEach(() => localStorage.clear());

const order = (more: Partial<DocLike> = {}): DocLike => ({
  id: 'o1',
  record_name: 'PO-1',
  version: 4,
  created_by: fakeUser.id,
  supplier: null,
  order_date: '2026-01-05',
  status: 'approved',
  lines: [],
  grand_total: '12.00',
  ...more,
});
const source = (roles: string[], ...docs: DocLike[]) =>
  fakeSource({
    model,
    roles,
    signedIn: true,
    records: { purchase_order: docs, supplier: [], item: [] },
  });

it('makes the corrected record after asking, and each shows the way to the other', async () => {
  const src = source(['buyer'], order());
  render(<App source={src} initialPath="/purchase_order/o1" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Correct' }));
  const d = within(await screen.findByRole('dialog', { name: 'Correct PO-1?' }));
  expect(src.writes).toEqual([]);
  await userEvent.click(d.getByRole('button', { name: 'Make the corrected record' }));
  await screen.findByRole('heading', { name: 'PO-1-1' });
  expect(src.writes).toEqual(['amend purchase_order o1 4']);
  // A draft again: nothing to correct, all to change.
  expect(screen.queryByRole('button', { name: 'Correct' })).toBeNull();
  await userEvent.click(await screen.findByRole('link', { name: 'PO-1' }));
  await screen.findByRole('heading', { name: 'PO-1' });
  expect(await screen.findByRole('link', { name: 'PO-1-1' })).toBeTruthy();
  for (const name of ['Correct', 'Save', 'Edit', 'Delete', 'Send to supplier', 'Cancel'])
    expect(screen.queryByRole('button', { name })).toBeNull();
});

it('shows a record that is locked in its state, and still moves it on (D-253)', async () => {
  const src = source(['buyer'], order());
  render(<App source={src} initialPath="/purchase_order/o1" />);
  expect(await screen.findByText(/locked in its state/)).toBeTruthy();
  for (const name of ['Save', 'Edit', 'Delete'])
    expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.getByRole('button', { name: 'Send to supplier' })).toBeTruthy();
  const vm = await loadFormView(src, model, 'purchase_order', 'o1', {
    lang: 'en',
    roles: ['buyer'],
  });
  expect(vm!.fields.filter((f) => !f.readonly)).toEqual([]);
  expect(renderForm(vm!)).toContain('locked: only transitions and corrections');
});

it('is offered to the roles and in the states of the spec only', async () => {
  const at = async (roles: string[], doc: DocLike) =>
    renderForm(
      (await loadFormView(source(roles, doc), model, 'purchase_order', 'o1', {
        lang: 'en',
        roles,
      }))!,
    )
      .split('\n')
      .find((l) => l.startsWith('actions:'));
  expect(await at(['buyer'], order())).toBe('actions: (read only), copy, correct');
  expect(await at(['approver'], order())).toBe('actions: (read only)');
  expect(await at(['buyer'], order({ status: 'draft' }))).not.toContain('correct');
  expect(await at(['buyer'], order({ status: 'cancelled' }))).not.toContain('correct');
});

it('leads to the record of whoever was faster', async () => {
  const src = source(['buyer'], order());
  render(<App source={src} initialPath="/purchase_order/o1" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Correct' }));
  src.failures.set(
    'o1',
    new SourceError(409, [
      { target: 'purchase_order', code: 'DA018', message: 'replaced by PO-1-1' },
    ]),
  );
  src.records['purchase_order'] = [
    order({ replaced_by: 'o2', version: 5 }),
    order({ id: 'o2', record_name: 'PO-1-1', status: 'draft', amends: 'o1', version: 1 }),
  ];
  await userEvent.click(screen.getByRole('button', { name: 'Make the corrected record' }));
  expect(await screen.findByRole('link', { name: 'PO-1-1' })).toBeTruthy();
});

it('marks a replaced record in lists and leaves it out of boards', async () => {
  const src = source(
    ['buyer'],
    order({ replaced_by: 'o2' }),
    order({ id: 'o2', record_name: 'PO-1-1', status: 'draft', amends: 'o1' }),
  );
  const o = { lang: 'en' as const, roles: ['buyer'] };
  const list = await loadListView(src, model, 'purchase_order', '', o);
  const status = list.columns.findIndex((c) => c.field === 'status');
  expect(Object.fromEntries(list.rows.map((r) => [r.id, r.cells[status]!.text]))).toMatchObject({
    o1: 'Replaced',
  });
  const board = model.views!.find((v) => v.object === 'purchase_order' && v.type === 'kanban')!;
  expect(boardQuery(model, 'purchase_order', '', board.name)).toContain('replaced_by[null]=true');
  expect(
    boardQuery(model, 'purchase_order', 'replaced_by[null]=false', board.name).match(
      /replaced_by/g,
    ),
  ).toHaveLength(1);
  const text = renderForm((await loadFormView(src, model, 'purchase_order', 'o1', o))!);
  expect(text).toContain('replaced by PO-1-1');
  expect(text).toContain('actions: (read only), copy');
});
