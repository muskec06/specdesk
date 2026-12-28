// SPDX-License-Identifier: AGPL-3.0-or-later
/** App components that edit a field (faz-32/07, D-324): the example's plan of the shelves. */
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useEffect, type ComponentType } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearComponents,
  registerComponent,
  type ComponentModule,
  type WidgetProps,
} from '../model/components.js';
import { SourceError } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';
import {
  clearComponentViews,
  registerComponentView,
  type ComponentViewProps,
} from './component-view.js';

type View = ComponentType<ComponentViewProps>;
let model: SpecModel;
let mod: ComponentModule;
let view: View;

beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/inventory')))
    .model!;
  // A path in a variable: the type check of this package stays out of the example's files.
  const dir = '../../../../examples/inventory/components/shelf_plan';
  mod = (await import(`${dir}.ts`)) as ComponentModule;
  view = ((await import(`${dir}.tsx`)) as { default: View }).default;
});
beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  clearComponents();
  clearComponentViews();
  vi.restoreAllMocks();
});

const open = (v: View | undefined, roles = ['manager'], path = '/item/i1') => {
  registerComponent('shelf_plan', mod);
  if (v) registerComponentView('shelf_plan', v);
  const source = fakeSource({
    model,
    roles,
    signedIn: true,
    records: {
      item: [{ id: 'i1', record_name: 'I-1', version: 1, sku: 'BLT-1', name: 'Bolt', shelf: 'B3' }],
    },
  });
  render(<App source={source} initialPath={path} />);
  return source;
};
const plan = () => screen.findByRole('radiogroup', { name: 'Shelf' });
const save = () => userEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]!);
const chosen = (box: HTMLElement) =>
  within(box)
    .queryAllByRole('radio', { checked: true })
    .map((x) => x.textContent);

describe('a component that edits', () => {
  it('takes a value by keyboard and by click, saves it and clears it', async () => {
    const source = open(view);
    const box = await plan();
    expect(chosen(box)).toEqual(['B3']);
    within(box).getByRole('radio', { name: 'B3' }).focus();
    await userEvent.keyboard('{ArrowDown}{ArrowRight}');
    expect(chosen(box)).toEqual(['C4']);
    expect(document.activeElement?.textContent).toBe('C4');
    await save();
    await waitFor(() => expect(source.writes.join()).toContain('"shelf":"C4"'));
    await userEvent.click(within(await plan()).getByRole('radio', { name: 'C4' }));
    expect(chosen(await plan())).toEqual([]);
    await save();
    await waitFor(() => expect(source.writes.at(-1)).toContain('"shelf":null'));
  });

  it('only shows the value to who may not change it, and in lists', async () => {
    open(view, ['storekeeper']);
    await screen.findByText('Shelf');
    expect(document.querySelector('[data-widget="shelf_plan"]')!.textContent).toBe('B3');
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('leaves the plain field where its code did not load', async () => {
    open(undefined);
    expect(await screen.findByRole('textbox', { name: 'Shelf' })).toHaveProperty('value', 'B3');
  });

  it('gets the error and what is typed in the other fields', async () => {
    let got: WidgetProps | undefined;
    const Spy: View = ({ props }) => {
      got = props as WidgetProps;
      return <input id={got.id} onChange={(e) => got!.onChange!(e.target.value)} />;
    };
    const source = open(Spy);
    await userEvent.type(await screen.findByRole('textbox', { name: 'Shelf' }), 'much too long');
    const name = screen.getByRole('textbox', { name: 'Name' });
    await userEvent.type(name, 's');
    expect(got!.record!['name']).toBe('Bolts');
    source.failures.set(
      'i1',
      new SourceError(422, [{ target: 'item.shelf', code: 'DV003', message: 'longer than 10' }]),
    );
    await save();
    await waitFor(() => expect(got!.error).toBeTruthy());
    expect(document.getElementById(got!.describedBy!)!.textContent).toBe(got!.error);
  });
});

describe('a broken component', () => {
  it.each<[string, View]>([
    [
      'throws at once',
      () => {
        throw new Error('broken');
      },
    ],
    [
      'throws at a value',
      ({ props }) => {
        const p = props as WidgetProps;
        if (p.value !== 'B3') throw new Error('broken');
        return (
          <button type="button" onClick={() => p.onChange!('Z9')}>
            break
          </button>
        );
      },
    ],
    [
      'never stops changing its value',
      ({ props }) => {
        const p = props as WidgetProps;
        useEffect(() => p.onChange!(`${String(p.value)}x`));
        return null;
      },
    ],
  ])('that %s leaves the form and the plain field', async (_name, Broken) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const source = open(Broken);
    await screen.findByRole('textbox', { name: 'Name' });
    const button = screen.queryByRole('button', { name: 'break' });
    if (button) await userEvent.click(button);
    const plain = await screen.findByRole('textbox', { name: 'Shelf' });
    // What was typed before stays, and the field works.
    if (button) expect(plain).toHaveProperty('value', 'Z9');
    await userEvent.clear(plain);
    await userEvent.type(plain, 'A1');
    await save();
    await waitFor(() => expect(source.writes.join()).toContain('"shelf":"A1"'));
  });

  it('shows the text form in a list', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    open(
      () => {
        throw new Error('broken');
      },
      ['manager'],
      '/item',
    );
    const row = (await screen.findByRole('link', { name: /Bolt|BLT-1/ })).closest('tr')!;
    expect(row.textContent).toContain('B3');
  });
});
