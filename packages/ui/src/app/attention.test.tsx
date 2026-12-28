// SPDX-License-Identifier: AGPL-3.0-or-later
/** What needs attention (faz-32/03): on a page, and its sources in the studio. */
import { loadSpec } from '@specdesk/spec';
import { render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { expect, it } from 'vitest';
import {
  addBlockOps,
  addSourceOps,
  pageOf,
  sourceKindOps,
  sourceOps,
} from '../model/page-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const PAGES = `pages:
  home:
    type: dashboard
    blocks:
      - attention:
          label: To look at
          limit: 2
          from:
            - { object: job, where: state=open, why: { en: Still open, tr: Açık }, show: [state], tone: danger }
            - { object: job, where: state=stuck, why: Stuck, sort: what }
`;
const { model, diagnostics } = loadSpec([
  { path: 'app.yaml', text: 'app: desk\nroles: [boss]\n' },
  {
    path: 'objects/job.yaml',
    text: 'object: job\ntitle_field: what\nfields: { what: text, state: { type: select, options: [open, stuck, done] } }\npermissions: { boss: all }\n',
  },
  { path: 'views/_app.yaml', text: PAGES },
]);
const setup = (states: string[]) =>
  render(
    <App
      source={fakeSource({
        model: model!,
        roles: ['boss'],
        signedIn: true,
        records: {
          job: states.map((state, i) => ({
            ...{ id: `j${i}`, record_name: `j${i}`, version: 1 },
            ...{ what: `Job ${i}`, state },
          })),
        },
      })}
      initialPath="/"
    />,
  );

it('shows each record with its reason and how many there are of each', async () => {
  expect(diagnostics).toEqual([]);
  const { container } = setup(['open', 'open', 'done', 'stuck']);
  const region = await screen.findByRole('region', { name: 'To look at' });
  expect(within(region).getByRole('heading').textContent).toBe('To look at 3');
  const [first, second] = within(region).getAllByRole('listitem');
  expect(first!.textContent).toMatch(/Job 0.*Critical: Still open.*State: Open/);
  expect(second!.textContent).toMatch(/Job 3.*Warning: Stuck/);
  expect(within(first!).getByRole('link').getAttribute('href')).toBe('/job/j0');
  const all = within(region).getByRole('list', { name: 'All of them' });
  expect(within(all).getByRole('link', { name: 'Still open 2' }).getAttribute('href')).toBe(
    '/job?state=open',
  );
  const { violations } = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false } },
  });
  expect(violations.map((v) => v.id)).toEqual([]);
});

it('says when there is nothing', async () => {
  setup(['done']);
  expect(await screen.findByText('Nothing needs attention.')).toBeTruthy();
});

it('is written by the studio', () => {
  const [row] = pageOf(PAGES, 'home')!.blocks;
  const [open, stuck] = row!.sources!;
  const at = 'pages.home.blocks.0.attention.from';
  expect(open).toMatchObject({ object: 'job', kind: 'where', where: 'state=open', tone: 'danger' });
  expect(sourceOps(open!, 'show', 'state')).toEqual([]);
  expect(sourceOps(open!, 'show', 'state, what')).toEqual([
    { at: `${at}.0.show`, set: ['state', 'what'] },
  ]);
  expect(sourceOps(open!, 'tone', '')).toEqual([{ at: `${at}.0.tone`, remove: true }]);
  expect(sourceKindOps(stuck!, 'approvals', undefined, 'en')).toEqual([
    { at: `${at}.1.where`, remove: true },
    { at: `${at}.1.sort`, remove: true },
    { at: `${at}.1.approvals`, set: true },
  ]);
  expect(sourceKindOps(open!, 'report', 'sums', 'en').at(-1)).toEqual({
    at: `${at}.0.report`,
    set: 'sums',
  });
  expect(addSourceOps(row!, 'job', 'tr')[0]!.set).toMatchObject({ why: 'Bugün dokunulmadı' });
  // What the studio adds is right as it is.
  const block = (addBlockOps('home', 'attention', 'job') as { set: unknown }[])[0]!.set;
  const fresh = loadSpec([
    { path: 'app.yaml', text: 'app: desk\nroles: [boss]\n' },
    {
      path: 'objects/job.yaml',
      text: 'object: job\nfields: { what: text }\npermissions: { boss: all }\n',
    },
    {
      path: 'views/_app.yaml',
      text: `pages: { home: { type: page, blocks: [${JSON.stringify(block)}] } }\n`,
    },
  ]);
  expect(fresh.diagnostics).toEqual([]);
});
