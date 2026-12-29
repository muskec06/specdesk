// SPDX-License-Identifier: AGPL-3.0-or-later
/** Headings over the groups of a list, and values behind links on a form (faz-29/03c). */
import { loadSpec } from '@specdesk/spec';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const { model, diagnostics } = loadSpec([
  { path: 'app.yaml', text: 'app: lg\nroles: [office]\n' },
  {
    path: 'objects/course.yaml',
    text: 'object: course\ntitle_field: name\nfields: { name: text, open: bool, who: text }\npermissions: { office: all }\n',
  },
  {
    path: 'objects/booking.yaml',
    text: 'object: booking\nfields:\n  who: text\n  course: { type: link, to: course }\npermissions: { office: all }\n',
  },
  {
    path: 'views/booking.yaml',
    text: `object: booking
views:
  list: { type: list, columns: [who], group_by: course }
  open: { type: list, columns: [who, course.open, course.who] }
  form: { type: form, layout: [{ section: Who, fields: [who, course, course.name, course.open] }] }
`,
  },
]);

function setup(path: string) {
  const source = fakeSource({
    model: model!,
    roles: ['office'],
    signedIn: true,
    records: {
      course: [
        { id: 'c1', record_name: 'c1', version: 1, name: 'Yoga', open: true },
        { id: 'c2', record_name: 'c2', version: 1, name: 'Chess', open: false },
      ],
      booking: [
        { id: 'b1', record_name: 'b1', version: 1, who: 'Ann', course: 'c1' },
        { id: 'b2', record_name: 'b2', version: 1, who: 'Bo', course: 'c1' },
        { id: 'b3', record_name: 'b3', version: 1, who: 'Cy' },
      ],
    },
  });
  const plain = source.list.bind(source);
  source.list = async (object, query) => {
    const page = await plain(object, query?.replace(/&?_group=course/, ''));
    return query?.includes('_group=course')
      ? {
          ...page,
          groups: [
            { key: 'c1', count: 7, at: 6, rows: 2 },
            { key: null, count: 1, at: 1, rows: 1 },
          ],
        }
      : page;
  };
  render(<App source={source} initialPath={path} />);
  return source;
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('a filter over a link', () => {
  it('is offered where the view shows the field, and stands in the address', async () => {
    const source = setup('/booking/views/open');
    const asked = vi.spyOn(source, 'list');
    await userEvent.click(await screen.findByRole('button', { name: 'Add filter' }));
    const form = await screen.findByRole('form', { name: 'Add filter' });
    const names = within(form).getByLabelText('Field');
    expect([...names.querySelectorAll('option')].map((x) => x.textContent)).toEqual([
      'Who',
      'Open',
      'Who (Course)',
    ]);
    await userEvent.selectOptions(names, 'Open');
    await userEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    await screen.findByText('Open is Yes');
    await waitFor(() =>
      expect(asked.mock.calls.some(([, q]) => q?.includes('course.open=true'))).toBe(true),
    );
  });
});

describe('a list in groups', () => {
  it('has headings in the table, and the arrow keys walk over them', async () => {
    expect(diagnostics).toEqual([]);
    setup('/booking');
    const table = await screen.findByRole('table');
    const heads = await within(table).findAllByRole('rowheader');
    expect(heads.map((h) => h.textContent)).toEqual([
      'Course: Yoga (continued) 7',
      'Course: (none) 1',
    ]);
    const row = (name: string) => within(table).getByText(name).closest('tr')!;
    row('Bo').focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(row('Cy'));
  });

  it('has them between the cards of a phone', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q === '(width < 40rem)',
      media: q,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    setup('/booking');
    const head = await screen.findByText(/^Course: Yoga/);
    expect(head.closest('li')!.nextElementSibling!.textContent).toContain('Ann');
    expect(screen.queryByRole('table')).toBeNull();
  });
});

it('a form shows what is behind the link that is picked', async () => {
  const source = setup('/booking/b1');
  const text = (id: string) => document.getElementById(id)?.parentElement?.textContent;
  await waitFor(() => expect(text('f-course.open-label')).toContain('Yes'));
  await userEvent.click(screen.getByRole('combobox', { name: 'Course' }));
  await userEvent.click(await screen.findByRole('option', { name: /Chess/ }));
  await waitFor(() => expect(text('f-course.open-label')).toContain('No'));
  expect(text('f-course.name-label')).toContain('Chess');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(source.writes).toHaveLength(1));
  expect(source.writes[0]).not.toContain('course.');
  await waitFor(() => expect(text('f-course.name-label')).toContain('Chess'));
  cleanup();
});
