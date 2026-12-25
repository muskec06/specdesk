// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { boardView, loadBoardView } from '../model/board.js';
import { navGroups, navigation } from '../model/views.js';
import { SourceError, type DocLike } from '../model/source.js';
import { fakeSource, type FakeSource } from '../testing/fake-source.js';
import { renderBoard } from '../text/render.js';
import { App } from './app.js';

// The purchasing example plus a board of items by unit (a field users may change).
let model: SpecModel;

beforeAll(async () => {
  const m = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
  model = {
    ...m,
    views: [
      // The example's own item views are left out: this suite defines its board.
      ...(m.views ?? []).filter((v) => v.object !== 'item'),
      {
        object: 'item',
        name: 'units',
        type: 'kanban',
        label: { en: 'By unit', tr: 'Birime göre' },
        group_by: 'unit',
        card: ['item_code'],
        limits: { kg: 1 },
      },
    ],
  };
});

it('adds up the money of a column, unless some cards are not loaded', async () => {
  const rows = ['10.10', '0.20'].map((grand_total, i) => ({
    ...orders[0]!,
    id: `a${i}`,
    grand_total,
  }));
  const vm = (total: number) =>
    boardView(
      model,
      'purchase_order',
      'board',
      '',
      { rows, total, limit: 500, offset: 0 },
      { lang: 'en' },
    );
  expect(vm(2).columns[0]!.sum).toBe('€10.30');
  expect(renderBoard(vm(2))).toContain('-- Draft (2) €10.30 --');
  expect(vm(900).columns[0]!.sum).toBeUndefined();
});

beforeEach(() => {
  localStorage.clear();
});

const items = (): DocLike[] => [
  { id: 'i1', record_name: 'ITM-1', version: 1, item_code: 'B-10', item_name: 'Bolt', unit: 'pcs' },
  { id: 'i2', record_name: 'ITM-2', version: 3, item_code: 'N-8', item_name: 'Nut', unit: 'pcs' },
  { id: 'i3', record_name: 'ITM-3', version: 1, item_code: 'S-1', item_name: 'Sand', unit: 'kg' },
];
const orders: DocLike[] = [
  { id: 'p1', record_name: 'PO-1', version: 1, supplier: 's1', status: 'draft' },
  { id: 'p2', record_name: 'PO-2', version: 1, supplier: 's1', status: 'sent' },
  { id: 'p3', record_name: 'PO-3', version: 1, supplier: 's1', status: 'cancelled' },
];

function setup(path: string, roles = ['buyer']): FakeSource {
  const source = fakeSource({
    model,
    roles,
    signedIn: true,
    records: {
      item: items(),
      purchase_order: orders.map((o) => ({ ...o })),
      supplier: [{ id: 's1', record_name: 'SUP-1', version: 1, supplier_name: 'Acme Tools' }],
    },
  });
  render(<App source={source} initialPath={path} />);
  return source;
}

const column = (name: string) => screen.getByRole('region', { name: new RegExp(`^${name}`) });
const cardsIn = (name: string) =>
  within(column(name))
    .queryAllByRole('button')
    .filter(
      (b) =>
        b.hasAttribute('aria-roledescription') ||
        !b.getAttribute('aria-label')?.startsWith('Move '),
    )
    .map((b) => b.querySelector('span')?.textContent);
const card = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}`) });

describe('kanban board', () => {
  it('shows columns in option order with counts, limits and card fields', async () => {
    const source = setup('/item/views/units');
    await screen.findByRole('region', { name: /^Pieces/ });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Pieces2',
      'Kilogram1/1',
      'Metre0',
      'Litre0',
      'Hour0',
    ]);
    expect(cardsIn('Pieces')).toEqual(['Bolt', 'Nut']);
    expect(card('Bolt').textContent).toContain('B-10');
    const tabs = screen.getByRole('navigation', { name: 'Views' });
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['All', 'By unit']);
    // Same view model as the text render.
    const vm = await loadBoardView(source, model, 'item', 'units', '', {
      lang: 'en',
      roles: ['buyer'],
    });
    expect(renderBoard(vm).split('\n').slice(0, 5)).toEqual([
      '[board item units] 3 cards · group unit',
      '-- Pieces (2) --',
      '  - Bolt · B-10',
      '  - Nut · N-8',
      '-- Kilogram (1/1) --',
    ]);
  });

  it('marks cards by color_by with a color and its label', async () => {
    const views = model.views!.map((v) =>
      v.object === 'item' && v.name === 'units' && v.type === 'kanban'
        ? { ...v, color_by: 'unit', card: ['item_code', 'unit'] }
        : v,
    );
    const source = setup('/item/views/units');
    const o = { lang: 'en' as const, roles: ['buyer'] };
    const vm = await loadBoardView(source, { ...model, views }, 'item', 'units', '', o);
    expect(vm.columns[1]!.cards[0]).toMatchObject({ color: 1, colorLabel: 'Kilogram' });
    // The mark says the value: the field is not repeated among the card's fields.
    expect(vm.columns[1]!.cards[0]!.fields.map((f) => f.field)).toEqual(['item_code']);
    expect(renderBoard(vm)).toContain('  - Bolt · [Pieces] · B-10');
  });

  it('leaves hidden objects out of the menu only', () => {
    const names = (m: typeof model) =>
      navGroups(m, { lang: 'en', roles: ['buyer'] }).flatMap((g) => g.items.map((i) => i.object));
    expect(names(model)).toContain('item');
    const hidden = { ...model, hidden: ['item'] };
    expect(names(hidden)).not.toContain('item');
    expect(navigation(hidden, { lang: 'en' }).map((i) => i.object)).toContain('item');
  });

  it('does not name the home page twice (faz-27/05)', () => {
    const page = (name: string) => ({ name, label: { en: name, tr: name }, blocks: [] });
    const m = {
      ...model,
      pages: [page('home'), page('sales')],
      menu: [{ items: ['page:home', 'page:sales', 'item'] }],
    } as unknown as typeof model;
    const hrefs = navGroups(m, { lang: 'en', roles: ['buyer'] }).flatMap((g) =>
      g.items.map((i) => i.href),
    );
    expect(hrefs.slice(0, 2)).toEqual(['/p/sales', '/item']);
  });

  it('moves a card by pointer drag with a versioned PATCH', async () => {
    const source = setup('/item/views/units');
    await screen.findByRole('region', { name: /^Pieces/ });
    fireEvent.dragStart(card('Nut'));
    fireEvent.dragOver(column('Metre'));
    fireEvent.drop(column('Metre'));
    await waitFor(() => expect(cardsIn('Metre')).toEqual(['Nut']));
    expect(source.writes).toEqual(['update item i2 {"unit":"m","version":3}']);
    expect(await screen.findByText('Nut moved to Metre')).toBeTruthy();
  });

  it('moves a card with the keyboard and cancels with Escape', async () => {
    const source = setup('/item/views/units');
    await screen.findByRole('region', { name: /^Pieces/ });
    card('Bolt').focus();
    await userEvent.keyboard(' ');
    expect(card('Bolt').getAttribute('aria-pressed')).toBe('true');
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(cardsIn('Metre')).toEqual(['Bolt']);
    await userEvent.keyboard('{Escape}');
    expect(cardsIn('Pieces')).toEqual(['Bolt', 'Nut']);
    expect(source.writes).toEqual([]);

    card('Bolt').focus();
    await userEvent.keyboard(' {ArrowRight} ');
    await waitFor(() =>
      expect(source.writes).toEqual(['update item i1 {"unit":"kg","version":1}']),
    );
    await waitFor(() => expect(cardsIn('Kilogram')).toEqual(['Bolt', 'Sand']));
    expect(within(column('Kilogram')).getByLabelText('2/1 over limit')).toBeTruthy();
  });

  it('returns the card with a message when the API refuses the move', async () => {
    const source = setup('/item/views/units');
    await screen.findByRole('region', { name: /^Pieces/ });
    source.failures.set(
      'i1',
      new SourceError(409, [
        { target: 'version', code: 'DA004', message: 'the record was changed by someone else' },
      ]),
    );
    fireEvent.dragStart(card('Bolt'));
    fireEvent.dragOver(column('Litre'));
    fireEvent.drop(column('Litre'));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Bolt could not move: Somebody changed this meanwhile. Reload the page and try again.',
    );
    expect(cardsIn('Litre')).toEqual([]);
    expect(cardsIn('Pieces')).toEqual(['Bolt', 'Nut']);
  });

  it('runs the transition to the column on a workflow board, and only there', async () => {
    const source = setup('/purchase_order/views/board');
    await screen.findByRole('region', { name: /^Draft/ });
    // The view filter hides cancelled orders.
    expect(cardsIn('Cancelled')).toEqual([]);
    expect(card('PO-1').getAttribute('draggable')).toBe('true');
    // No transition leads from draft to received: not a drop target.
    fireEvent.dragStart(card('PO-1'));
    expect(column('Received').getAttribute('aria-disabled')).toBe('true');
    expect(column('Pending approval').getAttribute('aria-disabled')).toBeNull();
    fireEvent.drop(column('Received'));
    expect(source.writes).toEqual([]);
    expect(screen.getByText('No transition from Draft to Received')).toBeTruthy();
    // Keyboard: lift, move one column right, drop = transition 'submit'.
    card('PO-1').focus();
    await userEvent.keyboard(' {ArrowRight} ');
    await waitFor(() => expect(source.writes).toEqual(['transition purchase_order p1 submit 1']));
    await waitFor(() => expect(cardsIn('Pending approval')).toEqual(['PO-1']));
    expect(
      renderBoard(
        await loadBoardView(source, model, 'purchase_order', 'board', '', {
          lang: 'en',
          roles: ['buyer'],
        }),
      ),
    ).toContain('  - PO-2 · Acme Tools');
  });

  it('is read-only when no role of the user may run a transition', async () => {
    const source = setup('/purchase_order/views/board', ['requester']);
    await screen.findByRole('region', { name: /^Draft/ });
    expect(screen.getByText(/Cards cannot be moved here/)).toBeTruthy();
    expect(card('PO-1').getAttribute('draggable')).toBe('false');
    card('PO-1').focus();
    await userEvent.keyboard(' {ArrowRight} ');
    expect(source.writes).toEqual([]);
    // Arrows still move the focus between columns; Enter opens the focused card.
    expect(document.activeElement).toBe(card('PO-2'));
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'PO-2' })).toBeTruthy();
  });

  it('is read-only without update permission', async () => {
    setup('/item/views/units', ['approver']);
    await screen.findByRole('region', { name: /^Pieces/ });
    expect(screen.getByText(/Cards cannot be moved here/)).toBeTruthy();
  });
});
