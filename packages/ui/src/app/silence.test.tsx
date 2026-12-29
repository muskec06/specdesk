// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { SilenceItem } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const { model } = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: plant\nroles: [chief]\nsignals: { heat: { type: int, of: machine, write: [chief], alerts: [{ when: ">80", to: chief }] } }\n',
  },
  {
    path: 'objects/machine.yaml',
    text: 'object: machine\ntitle_field: name\nfields: { name: text }\npermissions: { chief: all }\n',
  },
]);
beforeEach(() => localStorage.clear());
afterEach(cleanup);

const open = (first: SilenceItem | null) => {
  const src = fakeSource({
    model: model!,
    roles: ['chief'],
    signedIn: true,
    records: { machine: [{ id: 'm1', record_name: 'M-1', version: 1, name: 'Press' }] },
  });
  let now = first;
  const asked: (number | null)[] = [];
  src.silence = () => Promise.resolve(now);
  src.setSilence = (_object, _id, hours) => {
    asked.push(hours);
    now = {
      muted_until: hours === null ? null : '2099-05-20T09:00:00.000Z',
      muted_by: hours === null ? null : { id: 'u2', email: 'ann@x.test', name: 'Ann' },
      told: true,
    };
    return Promise.resolve(now);
  };
  render(<App source={src} initialPath="/machine/m1" />);
  return asked;
};

it('says on the record who silenced it, and ends it again (D-345)', async () => {
  const asked = open({ muted_until: null, muted_by: null, told: true });
  const user = userEvent.setup();
  await screen.findByText('Alerts of live values: you are told');
  const button = () => screen.getByRole('button', { name: 'Silence: Alerts of live values' });
  await user.click(button());
  await user.click(await screen.findByRole('menuitem', { name: '4 hours' }));
  await screen.findByText(/^Alerts of live values: Silenced by Ann until May 20, 2099/);
  await user.click(button());
  await user.click(await screen.findByRole('menuitem', { name: 'Tell again' }));
  await screen.findByText('Alerts of live values: you are told');
  expect(asked).toEqual([4, null]);
});

it('is quiet for who is not told, until it is silenced', async () => {
  open({ muted_until: null, muted_by: null, told: false });
  await screen.findByRole('heading', { name: 'Press' });
  await waitFor(() => expect(screen.queryByText(/Alerts of live values/)).toBeNull());
  cleanup();
  open({ muted_until: '2099-05-20T09:00:00.000Z', muted_by: null, told: false });
  await screen.findByText(/^Alerts of live values: Silenced until/);
  expect(screen.queryByRole('button', { name: /^Silence/ })).toBeNull();
});
