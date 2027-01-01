// SPDX-License-Identifier: AGPL-3.0-or-later
/** A pick narrowed by a value another record gives (faz-47/02c). */
import { loadSpec } from '@specdesk/spec';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';
import type { DocLike } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const model = loadSpec(
  Object.entries({
    'app.yaml': 'app: site\n',
    'objects/project.yaml':
      'object: project\ntitle_field: name\nfields: { name: { type: text } }\npermissions: { boss: all }\n',
    'objects/position.yaml':
      'object: position\ntitle_field: name\nfields: { name: { type: text }, project: { type: link, to: project } }\npermissions: { boss: all }\n',
    'objects/request.yaml':
      'object: request\ntitle_field: name\nfields: { name: { type: text }, project: { type: link, to: project } }\npermissions: { boss: all }\n',
    'objects/line.yaml': `object: line
fields:
  request: { type: link, to: request, required: true, belongs: true }
  project: { type: link, to: project, fetch: request.project, live: true }
  position: { type: link, to: position, filter: "project={project}" }
permissions: { boss: all }
`,
    'views/request.yaml':
      'object: request\nviews: { form: { type: form, related: [{ object: line, link_field: request, columns: [position] }] } }\n',
  }).map(([path, text]) => ({ path, text })),
).model!;
const rec = (id: string, rest: object): DocLike => ({ id, record_name: id, version: 1, ...rest });
const source = () =>
  fakeSource({
    model,
    roles: ['boss'],
    signedIn: true,
    records: {
      project: [rec('a', { name: 'Hall' }), rec('b', { name: 'Yard' })],
      position: [
        rec('pa', { name: 'Hall walls', project: 'a' }),
        rec('pb', { name: 'Yard fence', project: 'b' }),
      ],
      request: [
        rec('ra', { name: 'For the hall', project: 'a' }),
        rec('rb', { name: 'For the yard', project: 'b' }),
      ],
      line: [],
    },
  });
const offered = async (box: HTMLElement) => {
  await userEvent.click(box);
  await screen.findAllByRole('option');
  return screen.getAllByRole('option').map((o) => o.textContent);
};
const choose = async (label: string, name: RegExp) => {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name }));
};

beforeEach(() => localStorage.clear());

it('offers what fits once the other link is chosen, and lets go when it changes', async () => {
  render(<App source={source()} initialPath="/line/new" />);
  const box = await screen.findByRole('combobox', { name: 'Position' });
  expect(await offered(box)).toHaveLength(2);
  await userEvent.keyboard('{Escape}');
  await choose('Request', /hall/);
  expect(await offered(box)).toEqual(['Hall walls']);
  await userEvent.click(screen.getByRole('option', { name: 'Hall walls' }));
  await userEvent.click(screen.getByRole('button', { name: /Clear For the hall/ }));
  await waitFor(() => expect((box as HTMLInputElement).value).toBe(''));
  await choose('Request', /yard/);
  expect(await offered(box)).toEqual(['Yard fence']);
});

it('knows a link that was filled in by the address', async () => {
  render(<App source={source()} initialPath="/line/new?request=rb" />);
  expect(await offered(await screen.findByRole('combobox', { name: 'Position' }))).toEqual([
    'Yard fence',
  ]);
});

it('goes by the record above in its rows, as it is typed', async () => {
  render(<App source={source()} initialPath="/request/new" />);
  await screen.findByRole('combobox', { name: 'Project' });
  await choose('Project', /Yard/);
  await userEvent.click(screen.getByRole('button', { name: 'Add row' }));
  expect(await offered(await screen.findByRole('combobox', { name: 'Position 1' }))).toEqual([
    'Yard fence',
  ]);
});
