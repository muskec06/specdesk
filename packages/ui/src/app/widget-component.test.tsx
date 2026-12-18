// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { clearComponents, registerComponent, type ComponentModule } from '../model/components.js';
import type { DocLike } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';
import {
  clearComponentViews,
  registerComponentView,
  type ComponentViewProps,
} from './component-view.js';

let model: SpecModel;
let mod: ComponentModule;
let view: ComponentType<ComponentViewProps>;

beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
  // A path in a variable: the type check of this package stays out of the example's files.
  const dir = '../../../../examples/purchasing/components/status_steps';
  mod = (await import(`${dir}.ts`)) as ComponentModule;
  view = ((await import(`${dir}.tsx`)) as { default: ComponentType<ComponentViewProps> }).default;
});

afterEach(() => {
  clearComponents();
  clearComponentViews();
});

const orders: DocLike[] = [
  { id: 'p1', record_name: 'PO-1', version: 1, status: 'approved', order_date: '2027-01-02' },
  { id: 'p2', record_name: 'PO-2', version: 1, status: 'cancelled', order_date: '2027-01-01' },
];
const source = () =>
  fakeSource({
    model,
    roles: ['buyer'],
    signedIn: true,
    records: { purchase_order: orders, supplier: [] },
  });

describe('field widgets (faz-12/04b)', () => {
  it('shows a field through its widget in lists and forms', async () => {
    registerComponent('status_steps', mod);
    registerComponentView('status_steps', view);
    render(<App source={source()} initialPath="/purchase_order" />);
    const row = (await screen.findByRole('link', { name: 'PO-1' })).closest('tr')!;
    const widget = row.querySelector('[data-widget="status_steps"]')!;
    expect(widget.textContent).toBe('3 of 5: Approved');
    expect(row.querySelectorAll('[data-widget] .rounded-full')).toHaveLength(5);
    // The exit option is no step.
    const cancelled = (await screen.findByRole('link', { name: 'PO-2' })).closest('tr')!;
    expect(cancelled.querySelector('[data-widget]')!.textContent).toBe('Cancelled');
  });

  it('falls back to the text form without a view, and to the value without a module', async () => {
    registerComponent('status_steps', mod);
    const { unmount } = render(<App source={source()} initialPath="/purchase_order/p1" />);
    const status = await screen.findByText('3/5 Approved');
    expect(status.closest('[aria-labelledby="f-status-label"]')).toBeTruthy();
    unmount();
    clearComponents();
    render(<App source={source()} initialPath="/purchase_order/p1" />);
    const plain = await screen.findByText(
      (_, el) => el?.getAttribute('aria-labelledby') === 'f-status-label',
    );
    expect(plain.textContent).toBe('Approved');
  });
});
