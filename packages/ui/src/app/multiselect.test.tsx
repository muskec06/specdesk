// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { matches } from '../model/filters.js';
import { editOps, objectFields, settingsOf } from '../model/object-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const NOTE = `object: note
label: Note
fields:
  title: {type: text, required: true}
  tags: {type: multiselect, options: [{value: red, label: Hot, tone: danger}, blue, green], default: [blue]}
permissions:
  r: all
`;
const { model } = loadSpec([
  { path: 'app.yaml', text: 'app: ms\nroles: [r]\n' },
  { path: 'objects/note.yaml', text: NOTE },
  {
    path: 'views/note.yaml',
    text: 'object: note\nviews:\n  list: {type: list, columns: [title, tags]}\n',
  },
]);
const row = (id: string, title: string, tags: string[] | null) => ({
  id,
  version: 1,
  record_name: null,
  created_at: '2027-01-01T00:00:00Z',
  updated_at: '2027-01-01T00:00:00Z',
  title,
  tags,
});
const open = (path: string, more: object = {}) => {
  const source = fakeSource({
    model: model!,
    roles: ['r'],
    signedIn: true,
    records: { note: [row('n1', 'One', ['red', 'green']), row('n2', 'Two', null)] },
    ...more,
  } as never);
  render(<App source={source} initialPath={path} />);
  return source;
};

describe('multiselect in the interface (D-217)', () => {
  it('shows a badge per value and filters by any of them', async () => {
    open('/note');
    const one = (await screen.findByRole('link', { name: 'One' })).closest('tr')!;
    expect(within(one).getByText('Hot')).toBeTruthy();
    expect(within(one).getByText('Green')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tags' })).toHaveProperty('disabled', true);
    await userEvent.click(screen.getByRole('button', { name: 'Add filter' }));
    const form = await screen.findByRole('form', { name: 'Add filter' });
    await userEvent.selectOptions(within(form).getByRole('combobox', { name: 'Field' }), 'tags');
    const values = within(form).getByRole('group', { name: 'Value' });
    await userEvent.click(within(values).getByRole('checkbox', { name: 'Green' }));
    await userEvent.click(within(values).getByRole('checkbox', { name: 'Hot' }));
    await userEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Tags has any of Hot, Green')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Two' })).toBeNull());
  });

  it('is ticked in the form and saved as a list', async () => {
    const source = open('/note/n1');
    const tags = await screen.findByRole('group', { name: 'Tags' });
    const box = (name: string) => within(tags).getByRole('checkbox', { name });
    expect(box('Hot').getAttribute('aria-checked')).toBe('true');
    await userEvent.click(box('Blue'));
    await userEvent.click(box('Hot'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () =>
      expect((await source.get('note', 'n1'))!['tags']).toEqual(['blue', 'green']),
    );
  });

  it('decides form rules', () => {
    const def = model!.objects[0]!;
    expect(matches('tags[has]=red,blue', { tags: ['blue'] }, def)).toBe(true);
    expect(matches('tags[has]=red', { tags: [] }, def)).toBe(false);
    expect(matches('tags[null]=true', { tags: [] }, def)).toBe(true);
  });

  it('is edited in the studio: options, and a default as a list', () => {
    const tags = objectFields(NOTE, 'en').rows.find((r) => r.name === 'tags')!;
    expect(tags).toMatchObject({ type: 'multiselect', default: 'blue' });
    expect(editOps(tags, { default: 'red|blue' })).toEqual([
      { at: 'fields.tags.default', set: ['red', 'blue'] },
    ]);
    expect(editOps(tags, { type: 'select' })).toEqual([
      { at: 'fields.tags.type', set: 'select' },
      { at: 'fields.tags.default', set: 'blue' },
    ]);
    expect(settingsOf('multiselect')).toContain('options');
    expect(settingsOf('multiselect')).not.toContain('index');
  });
});
