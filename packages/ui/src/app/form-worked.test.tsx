// SPDX-License-Identifier: AGPL-3.0-or-later
/** A default that is worked out (D-382): shown while typing, typed over, and taken back. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { formView } from '../model/views.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderForm } from '../text/render.js';
import { App } from './app.js';

const { model, diagnostics } = loadSpec([
  { path: 'app.yaml', text: 'app: fw\nroles: [desk]\nlanguages: [en, tr]\n' },
  {
    path: 'objects/loan.yaml',
    text: `object: loan
fields:
  who: { type: text }
  lent_on: { type: date }
  days: { type: int, default: 14 }
  due: { type: date, required: true, default: "= lent_on + days" }
permissions: { desk: all }
`,
  },
]);
const open = (path: string) => {
  const source = fakeSource({
    model: model!,
    roles: ['desk'],
    signedIn: true,
    records: {
      loan: [
        {
          id: 'l1',
          record_name: 'l1',
          version: 1,
          lent_on: '2027-03-01',
          days: 14,
          due: '2027-03-15',
        },
      ],
    },
  });
  render(<App source={source} initialPath={path} />);
  return source;
};
const due = () => screen.getByLabelText<HTMLInputElement>('Due');
const says = () => document.querySelector('[data-worked]')?.textContent;
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }));

it('works it out on a new record and leaves it to the server', async () => {
  expect(diagnostics).toEqual([]);
  const source = open('/loan/new');
  await screen.findByRole('heading', { name: 'New Loan' });
  expect(says()).toBeUndefined(); // nothing to work it out from yet
  type('Lent On', '2027-03-01');
  expect(due().value).toBe('2027-03-15');
  expect(says()).toBe('Worked out');
  await save();
  await waitFor(() => {
    expect(source.writes).toEqual(['insert loan {"lent_on":"2027-03-01","days":14}']);
  });
});

it('keeps a typed one, tells the other, and gives it back', async () => {
  const source = open('/loan/l1');
  await screen.findByLabelText('Due');
  expect(says()).toBe('Worked out');
  type('Due', '2027-04-01');
  expect(says()).toMatch(/^Worked out: .*15.*Use it$/);
  type('Lent On', '2027-03-05');
  expect(due().value).toBe('2027-04-01');
  // Emptied on the way to another value: the input stays empty, the text says what it would be.
  type('Due', '');
  expect(due().value).toBe('');
  expect(says()).toMatch(/^Worked out: .*19/);
  type('Due', '2027-04-02');
  await userEvent.click(screen.getByRole('button', { name: 'Use it: Due' }));
  expect(due().value).toBe('2027-03-19');
  expect(says()).toBe('Worked out');
  await save();
  await waitFor(() => {
    expect(source.writes).toEqual([
      'update loan l1 {"version":1,"lent_on":"2027-03-05","due":null}',
    ]);
  });
});

it('says which it is in text', () => {
  const text = (values: Record<string, unknown>, lang: 'en' | 'tr' = 'en') =>
    renderForm(formView(model!, 'loan', undefined, { lang, roles: ['desk'] }, { values })).match(
      /Due.*/,
    )?.[0];
  const lent_on = '2027-03-01';
  expect(text({})).toBe('Due: —');
  expect(text({ lent_on })).toMatch(/^Due: .*15.* \(worked out\)$/);
  expect(text({ lent_on, due: '2027-04-01' })).toMatch(
    /^Due: .*1.* \(typed; worked out: .*15.*\)$/,
  );
});
