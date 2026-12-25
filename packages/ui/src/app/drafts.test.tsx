// SPDX-License-Identifier: AGPL-3.0-or-later
/** New records without a network (faz-24/04): written, listed, refused, put right, signed out. */
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { createDrafts, draftsView, memoryDraftStore } from '../model/drafts.js';
import { memoryKeepStore } from '../model/keep-store.js';
import { keepingSource } from '../model/keeping.js';
import { SourceError, type AppSource } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderDrafts } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  const m = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
  model = { ...m, app: { ...m.app, offline: { days: 7 } } };
});
beforeEach(() => localStorage.clear());

function setup() {
  const inner = fakeSource({ model, roles: ['buyer'], signedIn: true, records: { supplier: [] } });
  const net = { down: false };
  const source = Object.fromEntries(
    Object.entries(inner).map(([k, f]) => [
      k,
      typeof f === 'function' && !k.endsWith('Url')
        ? (...a: unknown[]) =>
            net.down && k !== 'live'
              ? Promise.reject(new SourceError(0, []))
              : (f as (...x: unknown[]) => unknown).apply(inner, a)
        : f,
    ]),
  ) as unknown as AppSource;
  const [keep, waiting] = [memoryKeepStore(), memoryDraftStore()];
  /** A start of the app on this device. */
  const start = (path: string) => {
    const kept = keepingSource(source, { store: keep });
    return render(
      <App source={{ ...kept, drafts: createDrafts(waiting, source) }} initialPath={path} />,
    );
  };
  return { inner, source, net, start, waiting };
}
const back = (net: { down: boolean }) => {
  net.down = false;
  act(() => void window.dispatchEvent(new Event('online')));
};

it('keeps a new record without a network and sends it when the server is back', async () => {
  const { inner, net, start } = setup();
  const first = start('/supplier');
  await screen.findAllByRole('button', { name: /New/ });
  first.unmount();
  net.down = true;
  const second = start('/supplier');
  expect(await screen.findByText(/New records are kept as drafts/)).toBeTruthy();
  await userEvent.click((await screen.findAllByRole('button', { name: /New/ }))[0]!);
  await userEvent.type(await screen.findByLabelText(/^Supplier name|^Name/), 'Cellar Ltd');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('link', { name: /Cellar Ltd/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
  // The page is lost, the draft is not.
  second.unmount();
  start('/');
  expect(await screen.findByRole('link', { name: /Drafts/ })).toBeTruthy();
  back(net);
  await waitFor(() => expect(screen.queryByRole('link', { name: /Drafts/ })).toBeNull());
  expect(inner.writes.filter((w) => w.startsWith('insert'))).toHaveLength(1);
});

it('shows what the server refused, to put right and send', async () => {
  const { source, start, waiting } = setup();
  await waiting.put({
    id: '01a2a957-b263-7000-9aa2-1d0c463c4b7a',
    user: (await source.me()).user.id,
    tenant: (await source.me()).tenant_id,
    object: 'supplier',
    title: 'Cellar',
    at: Date.UTC(2026, 0, 5, 9),
    values: { supplier_name: 'Cellar' },
    titles: [],
    input: { supplier_name: 'Cellar' },
  });
  const plain = source.insert;
  source.insert = () =>
    Promise.reject(
      new SourceError(422, [
        {
          target: 'supplier.supplier_name',
          code: 'DA014',
          message: "value of 'supplier_name' is already used",
        },
      ]),
    );
  start('/_drafts');
  expect(await screen.findByText(/already has this value/)).toBeTruthy();
  const text = renderDrafts(draftsView(model, await waiting.all(), { lang: 'en' }));
  expect(text).toMatch(/^\[drafts\] Drafts · 1\n/);
  expect(text).toContain('Supplier · Cellar');
  expect(text).toMatch(/! .*already has this value/);

  const got: unknown[] = [];
  source.insert = (object, input, key) => {
    got.push([input['supplier_name'], key]);
    return plain(object, input, key);
  };
  await userEvent.click(screen.getByRole('link', { name: /Cellar/ }));
  const field = await screen.findByDisplayValue('Cellar');
  expect(screen.getByText(/already has this value/)).toBeTruthy();
  await userEvent.type(field, ' Two');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(got).toEqual([['Cellar Two', '01a2a957-b263-7000-9aa2-1d0c463c4b7a']]),
  );
  await waitFor(async () => expect(await waiting.all()).toEqual([]));
});

it('asks before a sign-out deletes drafts', async () => {
  const { net, start, waiting, source } = setup();
  const first = start('/supplier');
  await screen.findAllByRole('button', { name: /New/ });
  first.unmount();
  const me = await source.me();
  await waiting.put({
    id: '01a2a957-b263-7000-9aa2-1d0c463c4b7b',
    user: me.user.id,
    tenant: me.tenant_id,
    object: 'supplier',
    at: 1,
    values: {},
    titles: [],
    input: {},
  });
  net.down = true;
  start('/_drafts');
  await screen.findByRole('button', { name: 'Discard' });
  await userEvent.click(screen.getAllByRole('button', { name: 'Sign out' })[0]!);
  const ask = within(await screen.findByRole('dialog'));
  expect(ask.getByText(/Drafts not sent yet: 1/)).toBeTruthy();
  await userEvent.click(ask.getByRole('button', { name: 'Sign out' }));
  await waitFor(async () => expect(await waiting.all()).toEqual([]));
});
