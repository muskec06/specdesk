// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assignedToMe, toggleAssigned } from '../model/filters.js';
import type { AssignmentItem, DocLike } from '../model/source.js';
import { assignmentModels, loadFormView } from '../model/form-view.js';
import { fakeSource, withoutViews } from '../testing/fake-source.js';
import { fakeUser } from '../testing/fake-parts.js';
import { renderForm, renderList } from '../text/render.js';
import { loadListView } from '../model/list-view.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  model = withoutViews(
    (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing'))).model!,
  );
});
beforeEach(() => localStorage.clear());

const ada = { id: 'u2', email: 'ada@acme.test', full_name: 'Ada Approver' };
const doc = (id: string, name: string): DocLike => ({
  id,
  record_name: `SUP-${id}`,
  version: 1,
  created_by: fakeUser.id,
  supplier_name: name,
});
const item = (over: Partial<AssignmentItem>): AssignmentItem => ({
  id: 'a0',
  user: { id: fakeUser.id, email: fakeUser.email, name: fakeUser.full_name },
  assigned_by: 'u2',
  due_date: '2020-01-02',
  created_at: '2019-12-20T08:00:00.000Z',
  done_at: null,
  mine: true,
  ...over,
});

function source(roles: string[]) {
  const src = fakeSource({
    model,
    roles,
    signedIn: true,
    members: [ada],
    records: { supplier: [doc('s1', 'Acme'), doc('s2', 'Bolt Co')] },
  });
  src.assignmentStore['supplier/s1'] = [item({})];
  return src;
}

describe('assignments in the UI (faz-15/02b)', () => {
  it('marks open past-due assignments overdue and toggles _assigned=me', () => {
    const o = { lang: 'en' as const, now: new Date('2020-01-03T10:00:00Z'), timeZone: 'UTC' };
    const [open, done] = assignmentModels(
      [item({}), item({ id: 'a1', done_at: '2020-01-01T00:00:00Z' })],
      o,
    );
    expect(open).toMatchObject({ user: 'Rita Requester', overdue: true, done: false });
    expect(done).toMatchObject({ overdue: false, done: true });
    expect(
      assignmentModels([item({})], { ...o, now: new Date('2020-01-02T23:00:00Z') })[0],
    ).toMatchObject({ overdue: false });
    expect(toggleAssigned('status=x&offset=50')).toBe('status=x&_assigned=me');
    expect(assignedToMe('_assigned=me')).toBe(true);
    expect(toggleAssigned('_assigned=me&sort=-x')).toBe('sort=-x');
  });

  it('prints assignees after the form title and the filter in lists', async () => {
    const src = source(['buyer']);
    const o = { lang: 'en' as const, now: new Date('2020-01-03T10:00:00Z'), timeZone: 'UTC' };
    const vm = (await loadFormView(src, model, 'supplier', 's1', o))!;
    expect(renderForm(vm).split('\n')[1]).toBe(
      'assigned: Rita Requester (due Jan 2, 2020, overdue)',
    );
    const none = (await loadFormView(src, model, 'supplier', 's2', o))!;
    expect(renderForm(none)).not.toContain('assigned:');
    const list = renderList(await loadListView(src, model, 'supplier', '_assigned=me', o));
    expect(list).toContain('filter _assigned=me');
    expect(list).toContain('Acme');
    expect(list).not.toContain('Bolt Co');
  });

  it('assigns with a due date, marks done and removes (buyer)', async () => {
    const src = source(['buyer']);
    render(<App source={src} initialPath="/supplier/s1" />);
    const bar = await screen.findByRole('region', { name: 'Assigned to' });
    expect(await within(bar).findByText('Rita Requester')).toBeTruthy();
    expect(within(bar).getByText('overdue')).toBeTruthy();

    await userEvent.click(within(bar).getByRole('button', { name: 'Assign' }));
    const dialog = await screen.findByRole('dialog', { name: 'Assign' });
    const person = within(dialog).getByRole('combobox', { name: 'Person' });
    // Rita already has an open assignment: only Ada is offered.
    expect(within(person).queryByRole('option', { name: /Rita/ })).toBeNull();
    await userEvent.selectOptions(person, 'ada@acme.test');
    await userEvent.type(within(dialog).getByLabelText('Due date'), '2030-01-04');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    await waitFor(() =>
      expect(src.writes).toContain('assign supplier s1 ada@acme.test 2030-01-04'),
    );
    expect(await within(bar).findByText('Ada Approver')).toBeTruthy();

    await userEvent.click(within(bar).getByRole('button', { name: 'Actions for Ada Approver' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Mark done' }));
    await waitFor(() =>
      expect(src.writes).toContain('update assignment supplier s1 a2 {"done":true}'),
    );
    expect(await within(bar).findByText('done')).toBeTruthy();

    await userEvent.click(within(bar).getByRole('button', { name: 'Actions for Rita Requester' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    const confirm = await screen.findByRole('dialog', {
      name: 'Remove the assignment of Rita Requester?',
    });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(src.writes).toContain('remove assignment supplier s1 a0'));
  });

  it('lets an assignee who may only read mark their own work done', async () => {
    const src = source(['requester']);
    render(<App source={src} initialPath="/supplier/s1" />);
    const bar = await screen.findByRole('region', { name: 'Assigned to' });
    await within(bar).findByText('Rita Requester');
    expect(within(bar).queryByRole('button', { name: 'Assign' })).toBeNull();
    await userEvent.click(within(bar).getByRole('button', { name: 'Actions for Rita Requester' }));
    expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Mark done' }));
    await waitFor(() =>
      expect(src.writes).toContain('update assignment supplier s1 a0 {"done":true}'),
    );
  });

  it('filters a list to my assignments', async () => {
    const src = source(['buyer']);
    render(<App source={src} initialPath="/supplier" />);
    expect(await screen.findByText('Bolt Co')).toBeTruthy();
    const mine = screen.getByRole('button', { name: 'Assigned to me' });
    expect(mine.getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(mine);
    await waitFor(() => expect(screen.queryByText('Bolt Co')).toBeNull());
    expect(screen.getAllByText('Acme').length).toBeGreaterThan(0);
    expect(src.calls.at(-1)).toContain('_assigned=me');
    expect(
      screen.getByRole('button', { name: 'Assigned to me' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });
});
