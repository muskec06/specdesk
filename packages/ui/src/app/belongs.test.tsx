// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records that are a part of another one, as the screens show them (faz-45/01b, D-403). */
import { loadSpec } from '@specdesk/spec';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';
import { loadFormView } from '../model/form-view.js';
import type { DocLike } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderForm } from '../text/render.js';
import { App } from './app.js';

const loaded = loadSpec(
  Object.entries({
    'app.yaml': 'app: bureau\n',
    'objects/job.yaml': `object: job
fields:
  name: { type: text, required: true }
  state: { type: select, options: [open, paid], default: open, readonly: true }
title_field: name
permissions: { clerk: all }
workflow:
  field: state
  locked: [paid]
  transitions:
    pay: { from: open, to: paid }
`,
    'objects/line.yaml': `object: line
fields:
  text: { type: text, required: true }
  job: { type: link, to: job, required: true, belongs: true }
title_field: text
permissions: { clerk: all }
`,
    'views/job.yaml': `object: job
views:
  form:
    type: form
    related: [{ object: line, link_field: job, columns: [text] }]
`,
  }).map(([path, text]) => ({ path, text })),
);
if (!loaded.model) throw new Error(JSON.stringify(loaded.diagnostics));
const model = loaded.model;

beforeEach(() => localStorage.clear());

const source = (state: string) => {
  const rec = (id: string, rest: object): DocLike => ({ id, record_name: id, version: 1, ...rest });
  return fakeSource({
    model,
    roles: ['clerk'],
    signedIn: true,
    records: {
      job: [rec('j1', { name: 'J-1', state })],
      line: [rec('l1', { text: 'First', job: 'j1' }), rec('l2', { text: 'Second', job: 'j1' })],
    },
  });
};

it('a part of a closed record is there to read, and says with what it was closed', async () => {
  render(<App source={source('paid')} initialPath="/line/l1" />);
  const note = await screen.findByText(/This belongs to/);
  expect(note.textContent).toBe(
    'This belongs to Job J-1 (Paid). It cannot be changed while that record is closed.',
  );
  expect(within(note).getByRole('link', { name: 'Job J-1' }).getAttribute('href')).toBe('/job/j1');
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
});

it('its record offers no new one while closed, in text too', async () => {
  const o = { lang: 'en' as const, roles: ['clerk'], userId: 'u1' };
  const closed = await loadFormView(source('paid'), model, 'job', 'j1', o);
  expect(closed?.related?.[0]).toMatchObject({ object: 'line', total: 2 });
  expect(closed?.related?.[0]?.newHref).toBeUndefined();
  const open = await loadFormView(source('open'), model, 'job', 'j1', o);
  // While it is open they are typed on its own page (faz-47/02b).
  expect(open?.related).toEqual([]);
  expect(renderForm(open!)).toMatch(/_line.*2 rows|-- Line --/);
  const line = await loadFormView(source('paid'), model, 'line', 'l1', o);
  expect(renderForm(line!)).toContain('closed with Job J-1 (Paid)');
  expect((await loadFormView(source('open'), model, 'line', 'l1', o))?.canSave).toBe(true);
});

it('the question before a delete counts what goes along', async () => {
  render(<App source={source('open')} initialPath="/job/j1" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  const dialog = await screen.findByRole('dialog');
  expect(await within(dialog).findByText(/What belongs to it goes along: 2 Line\./)).toBeTruthy();
});
