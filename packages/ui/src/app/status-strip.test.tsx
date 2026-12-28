// SPDX-License-Identifier: AGPL-3.0-or-later
/** How many are where (faz-32/01): on the list, on a page, by keyboard and in the studio's forms. */
import { loadSpec } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import axe from 'axe-core';
import { beforeEach, expect, it } from 'vitest';
import { listOps, listSettings } from '../model/view-editor.js';
import { newBlock } from '../model/page-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const VIEWS = `object: job
views:
  list: { type: list, columns: [what, state], strip: state }
`;
const { model, diagnostics } = loadSpec([
  { path: 'app.yaml', text: 'app: desk\nroles: [boss]\n' },
  {
    path: 'objects/job.yaml',
    text: 'object: job\ntitle_field: what\nfields: { what: text, state: { type: select, options: [new, open, closed] } }\npermissions: { boss: all }\n',
  },
  { path: 'views/job.yaml', text: VIEWS },
  {
    path: 'views/_app.yaml',
    text: 'pages:\n  home:\n    type: dashboard\n    blocks:\n      - status: { object: job, field: state, label: Where the jobs are }\n',
  },
]);

const setup = (path: string) =>
  render(
    <App
      source={fakeSource({
        model: model!,
        roles: ['boss'],
        signedIn: true,
        records: {
          job: ['new', 'open', 'open', 'open'].map((state, i) => ({
            ...{ id: `j${i}`, record_name: `j${i}`, version: 1 },
            ...{ what: `Job ${i}`, state },
          })),
        },
      })}
      initialPath={path}
    />,
  );
beforeEach(() => localStorage.clear());
const axeProblems = async (at: Element) =>
  (await axe.run(at, { rules: { 'color-contrast': { enabled: false } } })).violations.map(
    (v) => v.id,
  );
const strip = () => screen.findByRole('list', { name: 'State' });

it('narrows the list with a key, keeps the others there and goes back to all', async () => {
  expect(diagnostics).toEqual([]);
  const { container } = setup('/job');
  const links = within(await strip()).getAllByRole('link');
  expect(links.map((l) => l.textContent)).toEqual(['New 1', 'Open 3']);
  expect(await axeProblems(container)).toEqual([]);
  links[1]!.focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(screen.queryByText('Job 0')).toBeNull());
  const now = within(await strip()).getAllByRole('link');
  expect(now.map((l) => [l.textContent, l.getAttribute('aria-current')])).toEqual([
    ['New 1', null],
    ['Open 3', 'true'],
  ]);
  // The filter of the list says it too.
  expect(screen.getByRole('button', { name: /^Remove filter State/ })).toBeTruthy();
  await userEvent.click(now[1]!);
  expect(await screen.findByText('Job 0')).toBeTruthy();
});

it('opens the list from a page', async () => {
  const { container } = setup('/p/home');
  const block = await screen.findByRole('region', { name: 'Where the jobs are' });
  expect(within(block).getByRole('heading').textContent).toBe('Where the jobs are 4');
  expect(await axeProblems(container)).toEqual([]);
  const open = within(await strip()).getByRole('link', { name: 'Open 3' });
  expect(open.getAttribute('href')).toBe('/job?state=open');
  await userEvent.click(open);
  expect(await screen.findByRole('table', { name: 'Job' })).toBeTruthy();
  expect(screen.queryByText('Job 0')).toBeNull();
});

it('is set and taken away in the studio', () => {
  const cur = listSettings(VIEWS, 'list');
  expect(cur.strip).toBe('state');
  expect(listOps('list', cur, { strip: '' })).toEqual([{ at: 'views.list.strip', remove: true }]);
  expect(listOps('list', { ...cur, strip: '' }, { strip: 'state' })).toEqual([
    { at: 'views.list.strip', set: 'state' },
  ]);
  // An object with a workflow needs no field.
  expect(newBlock('status', 'job')).toEqual({ status: { object: 'job' } });
  expect(newBlock('status', 'job', 'en', 'state')).toEqual({
    status: { object: 'job', field: 'state' },
  });
});
