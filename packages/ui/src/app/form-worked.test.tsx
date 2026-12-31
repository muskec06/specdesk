// SPDX-License-Identifier: AGPL-3.0-or-later
/** A default that is worked out (D-382): shown while typing, typed over, and taken back. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { formView } from '../model/form-view.js';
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
  {
    path: 'objects/order.yaml',
    text: `object: order
fields:
  lines:
    type: table
    fields:
      qty: { type: int }
      off: { type: int, default: "= qty * 2" }
      left: { type: int, computed: 100 - off }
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
      order: [
        {
          id: 'o1',
          record_name: 'o1',
          version: 1,
          lines: [
            { id: 'a', qty: 1, off: 2, left: 98 },
            { id: 'b', qty: 2, off: 9, left: 91 },
          ],
        },
      ],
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

const cell = (name: string) => screen.getByLabelText<HTMLInputElement>(name);

it('works out the rows of a new record, and sends what was typed', async () => {
  const source = open('/order/new');
  await screen.findByRole('heading', { name: 'New Order' });
  const add = screen.getByRole('button', { name: /Add row/ });
  await userEvent.click(add);
  type('Qty 1', '5');
  expect([cell('Off 1').value, cell('Left 1').textContent]).toEqual(['10', '90']);
  type('Qty 1', '6');
  expect(cell('Off 1').value).toBe('12');
  await userEvent.click(add);
  type('Off 2', '7');
  type('Qty 2', '1');
  expect([cell('Off 1').value, cell('Off 2').value]).toEqual(['12', '7']);
  await save();
  await waitFor(() => {
    expect(source.writes).toEqual(['insert order {"lines":[{"qty":6},{"qty":1,"off":7}]}']);
  });
});

it('keeps a typed cell of a row, and gives it back', async () => {
  const source = open('/order/o1');
  await screen.findByLabelText('Off 1');
  type('Qty 1', '3');
  type('Qty 2', '3');
  expect([cell('Off 1').value, cell('Off 2').value]).toEqual(['6', '9']);
  type('Off 1', '');
  expect(cell('Off 1').value).toBe(''); // on the way to another value
  expect(cell('Left 1').textContent).toBe('94');
  await userEvent.click(screen.getByRole('button', { name: 'Use it: Off 2, 6' }));
  expect([cell('Off 1').value, cell('Off 2').value]).toEqual(['6', '6']);
  type('Off 1', '8');
  await userEvent.click(screen.getByRole('button', { name: 'Move row 2 up' }));
  await save();
  await waitFor(() => {
    expect(source.writes).toEqual([
      'update order o1 {"version":1,"lines":[{"id":"b","qty":3},{"id":"a","qty":3,"off":8}]}',
    ]);
  });
});

it('says which it is in text', () => {
  const rows = [{ qty: 1 }, { qty: 2, off: 9 }];
  expect(
    renderForm(
      formView(
        model!,
        'order',
        undefined,
        { lang: 'en', roles: ['desk'] },
        { values: { lines: rows } },
      ),
    ),
  ).toContain('  row 2 Off: typed; worked out: 4');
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
