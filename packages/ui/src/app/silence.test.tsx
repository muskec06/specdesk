// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { KeySilenceItem, SignalValue, SilenceItem } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const { model } = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: plant\nroles: [chief]\nsignals: { heat: { type: int, of: machine, write: [chief], alerts: [{ when: ">80", to: chief }] }, queue: { type: int, read: [chief], write: [chief], alerts: [{ when: ">8", to: chief }] } }\n',
  },
  {
    path: 'objects/machine.yaml',
    text: 'object: machine\ntitle_field: name\nfields: { name: text }\npermissions: { chief: all }\n',
  },
  {
    path: 'views/_app.yaml',
    text: `pages:
  home:
    type: dashboard
    blocks:
      - kpi: { signal: queue, key: desk }
      - chart: { signal: queue, chart: hbar }
      - chart: { signal: queue, chart: line, key: gate }
      - kpi: { signal: heat, filter: name=Press }
`,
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

it('is done on a page for keys without a record, beside their value (D-357)', async () => {
  const src = fakeSource({
    model: model!,
    roles: ['chief'],
    signedIn: true,
    records: { machine: [{ id: 'm1', record_name: 'M-1', version: 1, name: 'Press' }] },
  });
  src.signals = () =>
    Promise.resolve(
      ['desk', 'gate'].map((key): SignalValue => ({
        signal: 'queue',
        key,
        value: 9,
        at: new Date().toISOString(),
        age: 0,
        stale: false,
      })),
    );
  let now: KeySilenceItem = { signal: 'queue', told: true, silenced: [] };
  const asked: [string, string[], number | null][] = [];
  src.keySilences = () => Promise.resolve([now]);
  src.setKeySilence = (signal, keys, hours) => {
    asked.push([signal, keys, hours]);
    const rest = now.silenced.filter((x) => !keys.includes(x.key));
    const more = keys.map((key) => ({
      key,
      muted_until: '2099-05-20T09:00:00.000Z',
      muted_by: { id: 'u2', email: 'ann@x.test', name: 'Ann' },
    }));
    now = { ...now, silenced: hours === null ? rest : [...rest, ...more] };
    return Promise.resolve(now);
  };
  render(<App source={src} initialPath="/p/home" />);
  const user = userEvent.setup();
  const button = (name: string) => screen.findByRole('button', { name: `Silence: ${name}` });
  await user.click(await button('Queue · desk'));
  await user.click(await screen.findByRole('menuitem', { name: '1 day' }));
  // The tile says it, and the bars name the key; the line of the other key does not.
  await screen.findByText(/^Silenced by Ann until May 20, 2099/);
  await screen.findByText(/^desk: Silenced by Ann until May 20, 2099/);
  const choose = async (key: string, time: string) => {
    await user.click(await button('Queue'));
    await user.click(await screen.findByRole('menuitem', { name: key }));
    // No way of the mouse from menu to menu: without sizes it closes here (scripts/ui-signals.mjs has it).
    fireEvent.click(await screen.findByRole('menuitem', { name: time }));
  };
  await choose('All shown here', '1 week');
  await screen.findByText(/^desk, gate: Silenced by Ann/);
  await user.click(await button('Queue · gate'));
  await user.click(await screen.findByRole('menuitem', { name: 'Tell again' }));
  await screen.findByText(/^desk: Silenced by Ann/);
  // One of the bars, and it alone is told of again (faz-37/06).
  await choose('gate', '4 hours');
  await screen.findByText(/^desk, gate: Silenced by Ann/);
  await choose('desk', 'Tell again');
  await screen.findByText(/^gate: Silenced by Ann/);
  expect(asked).toEqual([
    ['queue', ['desk'], 24],
    ['queue', ['desk', 'gate'], 168],
    ['queue', ['gate'], null],
    ['queue', ['gate'], 4],
    ['queue', ['desk'], null],
  ]);
  // A machine has a page for it.
  expect(screen.queryByRole('button', { name: /Heat/ })).toBeNull();
});

it('says beside ten bars of records which one is silent (faz-37/06)', async () => {
  const machines = Array.from({ length: 10 }, (_, i) => ({
    id: `m${i}`,
    record_name: `M-${i}`,
    version: 1,
    name: `Press ${i}`,
  }));
  const { model: bars } = loadSpec([
    {
      path: 'app.yaml',
      text: 'app: plant\nroles: [chief]\nsignals: { heat: { type: int, of: machine, write: [chief], alerts: [{ when: ">80", to: chief }] } }\n',
    },
    {
      path: 'objects/machine.yaml',
      text: 'object: machine\ntitle_field: name\nfields: { name: text }\npermissions: { chief: all }\n',
    },
    {
      path: 'views/_app.yaml',
      text: 'pages: { home: { type: dashboard, blocks: [{ chart: { signal: heat, chart: hbar } }] } }\n',
    },
  ]);
  const src = fakeSource({
    model: bars!,
    roles: ['chief'],
    signedIn: true,
    records: { machine: machines },
  });
  src.keySilences = () =>
    Promise.resolve([
      {
        signal: 'heat',
        told: false,
        silenced: [
          {
            key: 'm7',
            muted_until: '2099-05-20T09:00:00.000Z',
            muted_by: { id: 'u2', email: 'ann@x.test', name: 'Ann' },
          },
          { key: 'gone', muted_until: '2099-05-20T09:00:00.000Z', muted_by: null },
        ],
      },
    ]);
  render(<App source={src} initialPath="/p/home" />);
  await screen.findByText(/^Press 7: Silenced by Ann until May 20, 2099/);
  expect(screen.getAllByText(/Silenced/)).toHaveLength(1);
  // It is done on the page of the record, which its bar leads to.
  expect(screen.queryByRole('button', { name: /^Silence/ })).toBeNull();
});
