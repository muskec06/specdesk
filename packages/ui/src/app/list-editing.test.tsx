// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { resolve } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OwnVersions, sameValue } from '../model/cells.js';
import { SourceError, type DocLike } from '../model/source.js';
import { loadListView } from '../model/list-view.js';
import { fakeSource, type FakeSource } from '../testing/fake-source.js';
import { fakeUser } from '../testing/fake-parts.js';
import { renderList } from '../text/render.js';
import { App } from './app.js';

const dir = resolve(import.meta.dirname, '../../../../examples/quotes');
let model: SpecModel;

beforeAll(async () => {
  // Its own chunk: load it here, not within a find's second.
  await import('./list-editing.js');
  model = (await loadSpecDir(dir)).model!;
});
beforeEach(() => localStorage.clear());

const rates = (): DocLike[] =>
  ['0.900000', '0.910000', '0.920000'].map((rate, i) => ({
    id: `r${i + 1}`,
    record_name: `R-${i + 1}`,
    version: 1,
    currency: 'USD',
    date: `2027-01-0${3 - i}`,
    rate,
  }));

function setup(roles = ['manager'], change?: (m: SpecModel) => SpecModel) {
  const source = fakeSource({
    model: change ? change(model) : model,
    roles,
    signedIn: true,
    records: { exchange_rate: rates() },
  });
  const sent: Record<string, unknown>[] = [];
  const update = source.update.bind(source);
  source.update = (object, id, patch) => {
    sent.push({ id, ...patch });
    return update(object, id, patch);
  };
  render(<App source={source} initialPath="/exchange_rate" />);
  return { source, sent, update };
}
const cell = (key: string) => document.querySelector<HTMLElement>(`[data-cell="${key}"]`)!;
const ready = () =>
  waitFor(() => {
    expect(cell('r1/rate')).toBeTruthy();
    // The part that listens has come.
    expect(document.querySelector('table + [role="status"]')).toBeTruthy();
  });
const input = () => screen.getByRole<HTMLInputElement>('textbox', { name: /^Euros for one/ });
const recordOf = async (s: FakeSource, id: string) => (await s.get('exchange_rate', id))!;

describe('editing in the list (faz-31/03)', () => {
  it('changes the prices of a list by keyboard alone', async () => {
    const { source, sent } = setup();
    await ready();
    const user = userEvent.setup();
    // Down goes into the rows, right into the cells.
    await user.keyboard('{ArrowDown}{ArrowRight}{ArrowRight}{ArrowRight}');
    expect(document.activeElement).toBe(cell('r1/rate'));
    // Enter opens and, typed over, saves and goes to the row below.
    await user.keyboard('{Enter}');
    expect(input().value).toBe('0.9');
    await user.keyboard('0.95{Enter}');
    expect(document.activeElement).toBe(cell('r2/rate'));
    await user.keyboard('{Enter}0.96{Enter}{Enter}0.97{Enter}');
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent.map((s) => [s['id'], s['rate'], s['version']])).toEqual([
      ['r1', '0.95', 1],
      ['r2', '0.96', 1],
      ['r3', '0.97', 1],
    ]);
    await waitFor(() => expect(cell('r3/rate').textContent).toContain('0.97'));
    expect(screen.queryByRole('textbox', { name: /^Euros/ })).toBeNull();
    expect((await recordOf(source, 'r2'))['rate']).toBe('0.96');
  });

  it('goes on with Tab, several cells of one record one after the other', async () => {
    const { sent } = setup();
    await ready();
    const user = userEvent.setup();
    cell('r1/currency').focus();
    await user.keyboard('{Enter}');
    await user.selectOptions(screen.getByRole('combobox', { name: /^Currency/ }), 'GBP');
    await user.keyboard('{Tab}');
    fireEvent.change(document.activeElement!, { target: { value: '2027-02-01' } });
    await user.keyboard('{Tab}1.2{Tab}');
    // The next record's first cell is open.
    expect(document.activeElement!.closest('[data-cell]')).toBe(cell('r2/currency'));
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent).toEqual([
      { id: 'r1', currency: 'GBP', version: 1 },
      { id: 'r1', date: '2027-02-01', version: 2 },
      { id: 'r1', rate: '1.2', version: 3 },
    ]);
    await user.tab({ shift: true });
    expect(input().value).toBe('1.2');
  });

  it('takes back with Escape and sends nothing that was not changed', async () => {
    const { sent } = setup();
    await ready();
    const user = userEvent.setup();
    await user.dblClick(cell('r2/rate'));
    await user.keyboard('5{Escape}');
    expect(document.activeElement).toBe(cell('r2/rate'));
    expect(cell('r2/rate').textContent).toContain('0.91');
    await user.keyboard('{Enter}{Enter}');
    expect(document.activeElement).toBe(cell('r3/rate'));
    await user.keyboard('{Escape}');
    expect(document.activeElement?.tagName).toBe('TR');
    expect(sent).toEqual([]);
  });

  it('says at the cell what the server refused; the typed value stays', async () => {
    const { source, sent, update } = setup();
    source.update = (object, id, patch) =>
      Number(patch['rate']) > 0
        ? update(object, id, patch)
        : Promise.reject(
            new SourceError(422, [
              { target: 'exchange_rate.rate', code: 'DV005', message: 'must be more than 0' },
            ]),
          );
    await ready();
    const user = userEvent.setup();
    await user.dblClick(cell('r1/rate'));
    await user.keyboard('0{Enter}');
    const alert = await within(cell('r1/rate')).findByRole('alert');
    expect(alert.textContent).toMatch(/0/);
    // The person is a row further already and may go back to it.
    expect(document.activeElement).toBe(cell('r2/rate'));
    await user.keyboard('{ArrowUp}{Enter}');
    expect(input().value).toBe('0');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    await user.keyboard('2{Enter}');
    await waitFor(() => expect(within(cell('r1/rate')).queryByRole('alert')).toBeNull());
    expect((await recordOf(source, 'r1'))['rate']).toBe('2');
    expect(sent).toEqual([]);
  });

  it('does not write over what somebody else typed meanwhile', async () => {
    const { source, update } = setup();
    await ready();
    const user = userEvent.setup();
    await user.dblClick(cell('r1/rate'));
    await update('exchange_rate', 'r1', { rate: '0.5', version: 1 });
    await user.keyboard('0.7{Enter}');
    const alert = await within(cell('r1/rate')).findByRole('alert');
    expect(alert.textContent).toMatch(/Somebody changed this/);
    expect((await recordOf(source, 'r1'))['rate']).toBe('0.5');
    // Escape shows theirs; a second try is meant.
    await user.keyboard('{ArrowUp}{Enter}{Escape}');
    expect(cell('r1/rate').textContent).toContain('0.5');
    await user.keyboard('{Enter}0.8{Enter}');
    await waitFor(async () => expect((await recordOf(source, 'r1'))['rate']).toBe('0.8'));
  });

  it('keeps what somebody else typed into another cell of the record', async () => {
    const { source, update } = setup();
    await ready();
    const user = userEvent.setup();
    await user.dblClick(cell('r1/rate'));
    await update('exchange_rate', 'r1', { currency: 'GBP', version: 1 });
    await user.keyboard('0.7{Enter}');
    await waitFor(async () => expect((await recordOf(source, 'r1'))['rate']).toBe('0.7'));
    expect((await recordOf(source, 'r1'))['currency']).toBe('GBP');
    await waitFor(() => expect(cell('r1/currency').textContent).toContain('GBP'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the rows in place until the person leaves the cells', async () => {
    const { source } = setup();
    await ready();
    const lists = () => source.calls.filter((c) => c.startsWith('exchange_rate?')).length;
    const before = lists();
    const user = userEvent.setup();
    await user.dblClick(cell('r1/date'));
    fireEvent.change(document.activeElement!, { target: { value: '2020-01-01' } });
    await user.keyboard('{Enter}');
    await waitFor(() => expect(cell('r1/date').textContent).toContain('2020'));
    const order = () =>
      [...document.querySelectorAll<HTMLElement>('[data-cell$="/rate"]')].map(
        (x) => x.dataset['cell']!.split('/')[0],
      );
    expect(order()).toEqual(['r1', 'r2', 'r3']);
    expect(lists()).toBe(before);
    act(() => (document.activeElement as HTMLElement).blur());
    await waitFor(() => expect(order()).toEqual(['r2', 'r3', 'r1']));
  });

  it('stays in the list with a click into a cell, saves when left', async () => {
    const { sent } = setup();
    await ready();
    const user = userEvent.setup();
    await user.click(cell('r1/rate'));
    expect(document.activeElement).toBe(cell('r1/rate'));
    await user.keyboard('{Enter}3');
    await user.click(cell('r2/date'));
    await waitFor(() => expect(sent).toEqual([{ id: 'r1', rate: '3', version: 1 }]));
    expect(cell('r1/rate')).toBeTruthy();
  });

  it('tells on the next screen when a change came to nothing', async () => {
    const { source } = setup();
    let refuse: (e: Error) => void = () => undefined;
    source.update = () => new Promise((_ok, no) => (refuse = no));
    await ready();
    const user = userEvent.setup();
    await user.dblClick(cell('r1/rate'));
    await user.keyboard('0{Enter}');
    await waitFor(() => expect(cell('r1/rate').textContent).toContain('0'));
    await user.click(screen.getByRole('link', { name: 'My work' }));
    await waitFor(() => expect(cell('r1/rate')).toBeNull());
    act(() => refuse(new SourceError(500, [])));
    expect(await screen.findByText(/Euros for one was not saved\./)).toBeTruthy();
  });

  it('is there only for those who may write, and in the text form', async () => {
    setup(['sales']);
    await screen.findByRole('table');
    expect(document.querySelector('[data-cell]')).toBeNull();
    const source = fakeSource({ model, roles: ['manager'], records: { exchange_rate: rates() } });
    const load = (roles: string[]) =>
      loadListView(source, model, 'exchange_rate', '', { lang: 'en', roles, userId: fakeUser.id });
    expect(renderList(await load(['manager']))).toContain('cells to edit: currency, date, rate');
    expect(renderList(await load(['sales']))).not.toContain('cells to edit');
  });

  it('follows only the versions a person made without a gap', () => {
    const v = new OwnVersions();
    v.made('a', 1, 2);
    v.made('a', 2, 3);
    expect(v.base('a', 1)).toBe(3);
    // Somebody made 4; what was opened before it is not sent as if it had seen that.
    v.made('a', 4, 5);
    expect([v.base('a', 1), v.base('a', 4), v.base('a', 9), v.base('b', 1)]).toEqual([1, 5, 9, 1]);
    expect(sameValue('money', '12.00', '12')).toBe(true);
    expect(sameValue('text', '12.00', '12')).toBe(false);
    expect(sameValue('bool', null, false)).toBe(true);
    expect(sameValue('int', null, 0)).toBe(false);
  });
});
