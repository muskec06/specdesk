// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const { model } = loadSpec([
  {
    path: 'app.yaml',
    text: `app: plant
roles: [chief]
signals:
  heat: { type: decimal, unit: °C, decimals: 1, of: machine, write: [chief] }
  runs: { type: bool, of: machine, write: [chief], label: Running }
  queue: { type: int, read: [chief], write: [chief] }
`,
  },
  {
    path: 'objects/machine.yaml',
    text: 'object: machine\ntitle_field: name\nfields: { name: text }\npermissions: { chief: all }\n',
  },
]);
beforeEach(() => localStorage.clear());

it('shows what a record says now, above its form', async () => {
  const src = fakeSource({
    model: model!,
    roles: ['chief'],
    signedIn: true,
    records: { machine: [{ id: 'm1', record_name: 'M-1', version: 1, name: 'Press' }] },
  });
  const asked: unknown[] = [];
  src.signals = (watch) => {
    asked.push(watch);
    return Promise.resolve([
      {
        signal: 'heat',
        key: 'm1',
        value: 71.5,
        at: new Date().toISOString(),
        age: 0,
        stale: false,
      },
    ]);
  };
  render(<App source={src} initialPath="/machine/m1" />);
  const now = within(await screen.findByRole('region', { name: 'Live values' }));
  await now.findByText('71.5 °C', undefined, { timeout: 4000 });
  expect(now.getByText('Heat')).toBeTruthy();
  // Nobody ever said whether it runs; the queue is not of a machine.
  expect(now.getByText('Running').nextSibling?.textContent).toBe('—');
  expect(now.getByText('no value yet')).toBeTruthy();
  expect(now.queryByText('Queue')).toBeNull();
  expect(asked[0]).toEqual([
    { signal: 'heat', key: 'm1' },
    { signal: 'runs', key: 'm1' },
  ]);
});
