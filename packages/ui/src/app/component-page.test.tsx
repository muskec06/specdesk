// SPDX-License-Identifier: AGPL-3.0-or-later
/** Pages that are one component (D-418). */
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { act, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { lazy } from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { clearComponents, registerComponent } from '../model/components.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';
import { clearComponentViews, registerComponentView } from './component-view.js';
import { useLook } from './look.js';

let workshop: SpecModel;
beforeAll(async () => {
  workshop = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/workshop')))
    .model!;
});
beforeEach(() => {
  registerComponent('heat_lines', {
    props: {},
    data: () => ({ object: 'machine', query: '' }),
    text: (_p, d) => `text of ${d.rows.length}`,
  });
});
afterEach(() => {
  clearComponents();
  clearComponentViews();
  document.documentElement.removeAttribute('data-theme');
});

const open = (o: { full?: 'page' | 'window'; roles?: string[]; path?: string } = {}) => {
  const model = {
    ...workshop,
    pages: workshop.pages!.map((p) => (p.name === 'heat' ? { ...p, full: o.full ?? 'page' } : p)),
  };
  const machine = (id: string, hall: string) => ({
    ...{ id, record_name: id, version: 1, name: id },
    hall,
  });
  const source = fakeSource({
    model,
    roles: o.roles ?? ['chief'],
    signedIn: true,
    records: { machine: [machine('a', 'north'), machine('b', 'south')], fault: [] },
  });
  render(<App source={source} initialPath={o.path ?? '/p/heat'} />);
};

it('has its title, its filters and the menu, and no card around it', async () => {
  registerComponentView('heat_lines', ({ data }) => <p>rows {data.rows.length}</p>);
  open({ path: '/p/heat?hall=south' });
  const view = await screen.findByText('rows 1');
  expect(view.closest('section')!.className).not.toContain('card');
  expect(screen.getByRole('heading', { name: 'Temperatures', level: 1 })).toBeTruthy();
  expect(screen.getByLabelText('Hall')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Show the menu' })).toBeNull();
});

it('has the whole window until somebody asks for the menu', async () => {
  registerComponentView('heat_lines', ({ data }) => <p>rows {data.rows.length}</p>);
  open({ full: 'window', path: '/p/heat?hall=south' });
  await screen.findByText('rows 1');
  const header = document.querySelector('header')!;
  expect(header.classList.contains('hidden')).toBe(true);
  expect(screen.queryByLabelText('Hall')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Show the menu' }));
  expect(header.classList.contains('hidden')).toBe(false);
  expect(screen.getByLabelText('Hall')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Whole window' }));
  expect(header.classList.contains('hidden')).toBe(true);
});

it('leaves the text form and the menu when the view breaks, or its code does not come', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  registerComponentView('heat_lines', () => {
    throw new Error('broken');
  });
  open({ full: 'window' });
  expect(await screen.findByText('text of 2')).toBeTruthy();
  await waitFor(() =>
    expect(document.querySelector('header')!.classList.contains('hidden')).toBe(false),
  );
  quiet.mockRestore();
});

it('waits for code that comes with the page', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  registerComponentView(
    'heat_lines',
    lazy(() => Promise.reject(new Error('404'))),
  );
  open();
  expect(await screen.findByText('text of 2')).toBeTruthy();
  quiet.mockRestore();
});

it('says so to a person who may not read what it shows', async () => {
  registerComponentView('heat_lines', () => <p>never</p>);
  open({ full: 'window', roles: [] });
  expect(await screen.findByText('This page shows records that you may not see.')).toBeTruthy();
});

it('gives the look in values, and again when it changes', async () => {
  const style = document.createElement('style');
  style.textContent =
    ":root { --sd-success: #0a0; --sd-chart-2: #f47230; --sd-pad: 12px } [data-theme='dark'] { --sd-success: #0f0 }";
  document.head.append(style);
  registerComponentView('heat_lines', () => {
    const look = useLook();
    return <p>{[look.dark, look.colors.success, look.series[1], look.still].join()}</p>;
  });
  open();
  expect(await screen.findByText('false,#0a0,#f47230,false')).toBeTruthy();
  act(() => void (document.documentElement.dataset['theme'] = 'dark'));
  expect(await screen.findByText(/^true,#0f0/)).toBeTruthy();
  style.remove();
});
