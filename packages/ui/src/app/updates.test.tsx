// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { act, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { SourceError, type AppSource } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';
import { lookNow, reloadToUpdate, startWorker } from './updates.js';

let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

const source = (): AppSource =>
  fakeSource({ model, roles: ['buyer'], signedIn: true, records: {} });

describe('starting without a server (faz-18/04)', () => {
  it('shows the offline page and opens the app when the server is back', async () => {
    const s = source();
    const me = s.me.bind(s);
    let down = true;
    s.me = () =>
      down
        ? Promise.reject(new SourceError(0, [{ target: '/', code: 'HTTP', message: 'x' }]))
        : me();
    render(<App source={s} initialPath="/purchase_order" />);
    expect(await screen.findByRole('heading', { name: 'No connection' })).toBeTruthy();
    down = false;
    act(() => void window.dispatchEvent(new Event('online')));
    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(document.title).toBe('Purchasing');
  });
});

describe('new versions (faz-18/04)', () => {
  it('says so once one waits, and loads it on request', async () => {
    const next = Object.assign(new EventTarget(), {
      state: 'installing',
      postMessage: vi.fn(() => sw.dispatchEvent(new Event('controllerchange'))),
    });
    const reg = Object.assign(new EventTarget(), {
      waiting: null as unknown,
      installing: next,
      update: vi.fn(() => Promise.resolve()),
    });
    const sw = Object.assign(new EventTarget(), {
      controller: {},
      register: vi.fn(() => Promise.resolve(reg)),
    });
    const container = sw as unknown as ServiceWorkerContainer;
    await startWorker(container);
    lookNow();
    expect(reg.update).toHaveBeenCalledOnce();
    render(<App source={source()} initialPath="/purchase_order" />);
    await screen.findByRole('button', { name: 'Sign out' });
    expect(screen.queryByText('A new version is ready.')).toBeNull();

    act(() => {
      reg.dispatchEvent(new Event('updatefound'));
      next.state = 'installed';
      reg.waiting = next;
      next.dispatchEvent(new Event('statechange'));
    });
    expect(screen.getByText('A new version is ready.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();

    const reload = vi.fn();
    await reloadToUpdate(container, reload);
    expect(next.postMessage).toHaveBeenCalledWith('activate');
    expect(reload).toHaveBeenCalledOnce();
  });
});
