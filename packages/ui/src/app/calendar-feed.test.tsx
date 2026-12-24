// SPDX-License-Identifier: AGPL-3.0-or-later
/** Subscribing to a calendar (faz-24/05): the address once, one's own, taking back. */
import { resolve } from 'node:path';
import { loadSpecDir } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, it } from 'vitest';
import type { CalendarAddress } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

it('makes an address, shows it once and takes it back', async () => {
  const model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
  const view = model.views!.find((v) => v.type === 'calendar')!;
  const src = fakeSource({
    model,
    roles: ['buyer'],
    signedIn: true,
    records: { [view.object]: [], supplier: [] },
  });
  let mine: CalendarAddress[] = [];
  src.calendars = () => Promise.resolve([...mine]);
  src.addCalendar = (input) => {
    const made = { ...input, id: 'c1', created_at: '2026-01-05T09:00:00Z', last_read_at: null };
    mine = [made];
    return Promise.resolve({ ...made, path: '/api/v1/_calendar.ics?key=sdc_x' });
  };
  src.removeCalendar = (id) => {
    mine = mine.filter((c) => c.id !== id);
    return Promise.resolve();
  };
  render(
    <App
      source={src}
      initialPath={`/${view.object}/views/${view.name}?_mode=week&_at=2026-01-05&status=draft`}
    />,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Subscribe' }));
  const box = within(await screen.findByRole('dialog'));
  expect(box.getByText(/filters of the screen go along/)).toBeTruthy();
  await userEvent.click(box.getByRole('button', { name: 'Make address' }));
  const address = await box.findByLabelText('Address');
  expect((address as HTMLInputElement).value).toMatch(
    /^http:\/\/[^/]+\/api\/v1\/_calendar\.ics\?key=sdc_x$/,
  );
  // The week that is open is not part of it.
  expect(mine[0]).toMatchObject({ object: view.object, view: view.name, query: 'status=draft' });
  expect(await box.findByText(/not used yet/)).toBeTruthy();
  await userEvent.click(box.getByRole('button', { name: 'Close' }));
  await userEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
  const again = within(await screen.findByRole('dialog'));
  expect(again.queryByLabelText('Address')).toBeNull();
  await userEvent.click(await again.findByRole('button', { name: /^Take back/ }));
  await waitFor(() => expect(again.queryByText('Your addresses')).toBeNull());
});
