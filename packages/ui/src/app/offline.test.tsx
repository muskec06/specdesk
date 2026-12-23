// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { act, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import { memoryKeepStore } from '../model/keep-store.js';
import { keepingSource } from '../model/keeping.js';
import { SourceError, type AppSource } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  const m = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
  model = { ...m, app: { ...m.app, offline: { days: 7 } } };
});

describe('screens offline (faz-18/05)', () => {
  it('shows a kept record without anything to save, and goes on when the server is back', async () => {
    const inner = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      records: {
        supplier: [{ id: 's1', record_name: 'SUP-1', version: 1, supplier_name: 'Acme' }],
      },
    });
    let down = false;
    const source = Object.fromEntries(
      Object.entries(inner).map(([k, f]) => [
        k,
        typeof f === 'function' && !k.endsWith('Url')
          ? (...a: unknown[]) =>
              down && k !== 'live'
                ? Promise.reject(new SourceError(0, []))
                : (f as (...x: unknown[]) => unknown).apply(inner, a)
          : f,
      ]),
    ) as unknown as AppSource;
    const store = memoryKeepStore();
    const first = render(<App source={keepingSource(source, { store })} initialPath="/supplier" />);
    await userEvent.click(await screen.findByRole('link', { name: /SUP-1|Acme/ }));
    await screen.findByRole('button', { name: 'Save' });
    await screen.findByRole('button', { name: 'Assign' });
    first.unmount();

    down = true;
    // A list nobody opened: said in words, not as a failure.
    const never = render(<App source={keepingSource(source, { store })} initialPath="/item" />);
    expect(await screen.findByText(/^Not on this device/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    never.unmount();
    render(<App source={keepingSource(source, { store })} initialPath="/supplier/s1" />);
    expect(await screen.findByRole('heading', { level: 1, name: /Acme|SUP-1/ })).toBeTruthy();
    expect(screen.getByText(/^Offline, as of .+ Nothing can be saved\./)).toBeTruthy();
    for (const name of ['Save', 'Delete', 'Assign', 'Comment'])
      expect(screen.queryByRole('button', { name })).toBeNull();

    down = false;
    act(() => void window.dispatchEvent(new Event('online')));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/^Offline/)).toBeNull());
  });
});
