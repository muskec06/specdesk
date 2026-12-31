// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DocLike } from '../model/source.js';
import { loadFormView } from '../model/form-view.js';
import { fakeSource, withoutViews } from '../testing/fake-source.js';
import { fakeUser } from '../testing/fake-parts.js';
import { renderForm } from '../text/render.js';
import { App } from './app.js';
import { mentionAt, suggest } from './comments.js';

let model: SpecModel;

beforeAll(async () => {
  model = withoutViews(
    (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing'))).model!,
  );
});
beforeEach(() => localStorage.clear());

const acme = (): DocLike => ({
  id: 's1',
  record_name: 'SUP-00001',
  version: 1,
  created_by: fakeUser.id,
  supplier_name: 'Acme',
});

function setup(roles = ['buyer'], m = model) {
  const source = fakeSource({ model: m, roles, signedIn: true, records: { supplier: [acme()] } });
  source.commentStore['supplier/s1'] = [
    {
      id: 'c0',
      author: { id: 'u2', email: 'ada@acme.test', name: 'Ada Approver' },
      body: 'Prices? @rita@acme.test',
      mentions: ['rita@acme.test'],
      created_at: '2026-12-20T08:00:00.000Z',
      edited_at: null,
      mine: false,
    },
  ];
  render(<App source={source} initialPath="/supplier/s1" />);
  return source;
}

describe('comments panel (faz-15/01b)', () => {
  it('finds the mention being typed and suggests members', () => {
    expect(mentionAt('hi @ri', 6)).toEqual({ start: 3, query: 'ri' });
    expect(mentionAt('mail a@b', 8)).toBeNull();
    expect(suggest([fakeUser], 'rita').map((m) => m.id)).toEqual([fakeUser.id]);
    expect(suggest([fakeUser], 'zed')).toEqual([]);
  });

  it('shows comments with mentions as names and adds one with Ctrl+Enter', async () => {
    const source = setup();
    const panel = await screen.findByRole('region', { name: 'Comments' });
    expect(await within(panel).findByText('Ada Approver')).toBeTruthy();
    expect(within(panel).getByText('@Rita Requester')).toBeTruthy();
    // Not the author, and buyers may not delete suppliers: no actions on Ada's comment.
    expect(within(panel).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Delete' })).toBeNull();

    const box = within(panel).getByRole('combobox', { name: 'Comment' });
    await userEvent.type(box, 'Ask @ri');
    const option = await within(panel).findByRole('option', { name: /Rita Requester/ });
    expect(option.getAttribute('aria-selected')).toBe('true');
    await userEvent.keyboard('{Enter}');
    expect((box as HTMLTextAreaElement).value).toBe('Ask @rita@acme.test ');
    await userEvent.type(box, 'please{Control>}{Enter}{/Control}');
    await waitFor(() =>
      expect(source.writes).toContain('comment supplier s1 Ask @rita@acme.test please'),
    );
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe(''));
    expect(await within(panel).findByRole('heading', { name: 'Comments (2)' })).toBeTruthy();
  });

  it('edits and deletes own comments', async () => {
    const source = setup();
    const panel = await screen.findByRole('region', { name: 'Comments' });
    await userEvent.type(
      within(panel).getByRole('combobox', { name: 'Comment' }),
      'Draft{Control>}{Enter}{/Control}',
    );
    await userEvent.click(await within(panel).findByRole('button', { name: 'Edit' }));
    const edit = within(panel).getByRole('combobox', { name: 'Edit' });
    await userEvent.clear(edit);
    await userEvent.type(edit, 'Final');
    await userEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(await within(panel).findByText('Final')).toBeTruthy();
    expect(within(panel).getByText(/edited/)).toBeTruthy();

    await userEvent.click(within(panel).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete this comment?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(within(panel).queryByText('Final')).toBeNull());
    expect(source.writes.some((w) => w.startsWith('delete comment supplier s1'))).toBe(true);
  });

  it('is hidden for comments: false', async () => {
    const off = {
      ...model,
      objects: model.objects.map((o) =>
        o.name === 'supplier' ? { ...o, comments: false as const } : o,
      ),
    };
    setup(['buyer'], off);
    expect(await screen.findByRole('heading', { name: /Acme/ })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Comments' })).toBeNull();
  });

  it('prints comments in the text form', async () => {
    const source = fakeSource({ model, roles: ['buyer'], records: { supplier: [acme()] } });
    const vm = await loadFormView(source, model, 'supplier', 's1', { lang: 'en' });
    expect(renderForm(vm!)).toMatch(/\ncomments: none\n/);
    await source.addComment!('supplier', 's1', 'Hello\n  there');
    const again = await loadFormView(source, model, 'supplier', 's1', { lang: 'en' });
    expect(renderForm(again!)).toMatch(/\ncomments \(1\):\n {2}Rita Requester · .+: Hello there\n/);
  });
});
