// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import { blockOps, newBlock, pageOf, sourceSwitchOps } from '../model/page-editor.js';
import { filterableObjects } from '../model/page-filter-editor.js';
import type { PatchOp } from '../model/object-editor.js';
import {
  alertOps,
  newSignalOps,
  removeSignalOps,
  signalOps,
  signalRows,
} from '../model/signal-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = `app: plant
roles: [chief, sensor]
signals:
  heat: { type: decimal, unit: °C, of: machine, write: [sensor], sample: [21.5, 22], alerts: [{ when: '>80', for: 2m, to: chief }] }
  queue: { type: int, read: [chief], write: [sensor], every: 7s }
  mode: { type: select, options: [on, off], of: machine, write: [sensor] }
`;
const PAGE = `pages:
  home:
    type: dashboard
    blocks:
      - kpi: { signal: heat, filter: name=Press, marks: { danger: '>80' } }
      - kpi: { signal: queue, key: desk }
      - chart: { signal: heat, chart: bar, limit: 5, label: Halls }
      - kpi: { object: machine, measure: count, label: Count, filter: name=Press }
`;
const model = loadSpec([
  { path: 'app.yaml', text: APP },
  {
    path: 'objects/machine.yaml',
    text: 'object: machine\nfields: { name: text, most: { type: int, label: Most } }\npermissions: { chief: all, sensor: [read] }\n',
  },
  { path: 'views/_app.yaml', text: PAGE },
]).model!;
const signals = model.app.signals!;

describe('signals of app.yaml (faz-33/04b)', () => {
  const [heat, queue, mode] = signalRows(APP, 'en', [
    { file: 'app.yaml', line: 5, code: 'SG004', message: 'x', hint: '' },
  ]);

  it('are read with what belongs to each', () => {
    expect(heat!.settings).toMatchObject({ unit: '°C', of: 'machine', sample: '21.5, 22' });
    expect(queue!.problems).toHaveLength(1);
    expect(heat!.problems).toEqual([]);
    expect(mode!.optionItems).toEqual(['on', 'off']);
  });

  it('are written as their type wants them', () => {
    expect(signalOps(heat!, 'sample', '1, x')).toEqual([
      { at: 'signals.heat.sample', set: [1, 'x'] },
    ]);
    expect(signalOps(heat!, 'type', 'select')).toEqual([
      { at: 'signals.heat.type', set: 'select' },
      { at: 'signals.heat.unit', remove: true },
      { at: 'signals.heat.alerts', remove: true },
      { at: 'signals.heat.sample', remove: true },
    ]);
    expect(signalOps(mode!, 'type', 'bool')).toEqual([
      { at: 'signals.mode.type', set: 'bool' },
      { at: 'signals.mode.options', remove: true },
    ]);
    expect(signalOps(heat!, 'read', 'chief, sensor')).toEqual([
      { at: 'signals.heat.read', set: ['chief', 'sensor'] },
    ]);
    expect(signalOps(queue!, 'every', '')).toEqual([{ at: 'signals.queue.every', remove: true }]);
    expect(signalOps(heat!, 'label', 'Isı', 'tr')).toEqual([
      { at: 'signals.heat.label', set: { tr: 'Isı' } },
    ]);
    const s = {
      title: 'Speed',
      name: 'speed',
      type: 'int',
      of: '',
      write: ['sensor'],
      read: ['a'],
    };
    const set = { type: 'int', label: 'Speed', read: ['a'], write: ['sensor'] };
    expect(newSignalOps([], s)).toEqual([{ at: 'signals', set: { speed: set } }]);
    expect(newSignalOps([heat!], s)).toEqual([{ at: 'signals.speed', set }]);
    const alert = heat!.alerts[0]!;
    expect(alert).toEqual({ when: '>80', silent: '', for: '2m', back: '', to: ['chief'] });
    expect(alertOps(heat!, 1, { ...alert, back: '5', to: ['chief', 'keeper'] })).toEqual([
      {
        at: 'signals.heat.alerts.1',
        set: { when: '>80', for: '2m', back: 5, to: ['chief', 'keeper'] },
      },
    ]);
    expect(alertOps(queue!, 0, alert)).toEqual([
      { at: 'signals.queue.alerts', set: [{ when: '>80', for: '2m', to: 'chief' }] },
    ]);
    expect(alertOps(heat!, 0)).toEqual([{ at: 'signals.heat.alerts', remove: true }]);
    expect(removeSignalOps([heat!], 'heat')).toEqual([{ at: 'signals', remove: true }]);
  });
});

describe('blocks of a signal in the page editor (faz-33/04b)', () => {
  const blocks = pageOf(PAGE, 'home')!.blocks;

  it('are changed to and from records, with what fits both', () => {
    const at = 'pages.home.blocks';
    expect(sourceSwitchOps(blocks[3]!, 'signal:heat', signals)).toEqual([
      // The filter stays: they are of the same object.
      { at: `${at}.3.kpi.label`, remove: true },
      { at: `${at}.3.kpi.object`, remove: true },
      { at: `${at}.3.kpi.measure`, remove: true },
      { at: `${at}.3.kpi.signal`, set: 'heat' },
    ]);
    expect(sourceSwitchOps(blocks[0]!, 'signal:queue', signals)).toEqual([
      { at: `${at}.0.kpi.filter`, remove: true },
      { at: `${at}.0.kpi.signal`, set: 'queue' },
    ]);
    expect(sourceSwitchOps(blocks[2]!, 'machine', signals)).toEqual([
      { at: `${at}.2.chart.signal`, remove: true },
      { at: `${at}.2.chart.object`, set: 'machine' },
      { at: `${at}.2.chart.group`, set: 'created_at' },
      { at: `${at}.2.chart.by`, set: 'month' },
    ]);
    expect(blockOps('home', blocks[2]!, 'chart', 'line')).toEqual([
      { at: `${at}.2.chart.chart`, set: 'line' },
      { at: `${at}.2.chart.limit`, remove: true },
    ]);
    expect(newBlock('chart', 'signal:heat')).toEqual({ chart: { signal: 'heat', chart: 'bar' } });
    expect(filterableObjects(blocks.slice(0, 1), model.objects, signals)).toHaveLength(1);
    expect(filterableObjects(blocks.slice(1, 2), model.objects, signals)).toEqual([]);
  });
});

describe('signals in the studio', () => {
  beforeAll(async () => {
    await import('./studio.js');
    await import('./signals-editor.js');
    await import('./page-editor.js');
  });

  const open = (path: string) => {
    const src = fakeSource({
      model,
      roles: ['chief'],
      signedIn: true,
      studio: { ok: true, summary: 'ok', diagnostics: [], roles: ['chief', 'sensor'] },
      studioFiles: { 'app.yaml': APP, 'views/_app.yaml': PAGE },
    });
    const asked: PatchOp[][] = [];
    const patch = src.studioPatch!;
    src.studioPatch = (file, ops, opts) => {
      asked.push(ops);
      return patch(file, ops, opts);
    };
    render(<App source={src} initialPath={path} />);
    return { last: () => asked.at(-1), user: userEvent.setup() };
  };

  it('are made and changed by choice', async () => {
    const { last, user } = open('/studio/app/signals');
    const mode = await screen.findByRole('group', { name: 'mode' });
    expect(within(mode).getByDisplayValue('off')).toBeTruthy();
    expect(within(mode).queryByLabelText('mode Unit')).toBeNull();
    const queue = screen.getByRole('group', { name: 'queue' });
    // A time written by hand stays among the choices.
    expect(within(queue).getByLabelText<HTMLSelectElement>('queue At most one in').value).toBe(
      '7s',
    );
    await user.selectOptions(screen.getByLabelText('heat Old after'), '5m');
    await waitFor(() => expect(last()).toEqual([{ at: 'signals.heat.stale_after', set: '5m' }]));
    await user.click(screen.getByRole('button', { name: 'Remove heat' }));
    expect(await screen.findByText(/^heat is shown on: Home\./)).toBeTruthy();
    const form = screen.getByRole('form', { name: 'New live value' });
    const add = within(form).getByRole<HTMLButtonElement>('button', { name: 'Add live value' });
    await user.type(within(form).getByLabelText('Name'), 'Speed');
    expect(add.disabled).toBe(true);
    await user.selectOptions(within(form).getByLabelText(/One for each/), 'machine');
    await user.click(within(form).getByLabelText('New live value: Sent by sensor'));
    await waitFor(() => expect(add.disabled).toBe(false));
    await user.click(add);
    await waitFor(() =>
      expect(last()?.at(-1)).toEqual({
        at: 'signals.speed',
        set: { type: 'decimal', label: 'Speed', of: 'machine', write: ['sensor'] },
      }),
    );
  });

  it('tell people of a limit and of silence, by choice (faz-34/06)', async () => {
    const { last, user } = open('/studio/app/signals');
    const alert = await screen.findByRole('group', { name: 'heat Alert 1' });
    const limit = within(alert).getByLabelText('heat Alert 1: Limit');
    await user.clear(limit);
    await user.type(limit, '85');
    await user.tab();
    await waitFor(() =>
      expect(last()).toEqual([
        { at: 'signals.heat.alerts.0', set: { when: '>85', for: '2m', to: 'chief' } },
      ]),
    );
    // Or a number field of the record (35/01a).
    await user.selectOptions(screen.getByLabelText('heat Alert 1: Limit: from'), 'Most');
    await waitFor(() =>
      expect(last()?.at(-1)).toEqual({
        at: 'signals.heat.alerts.0',
        set: { when: '>most', for: '2m', to: 'chief' },
      }),
    );
    expect(screen.queryByLabelText('heat Alert 1: Limit')).toBeNull();
    await user.selectOptions(screen.getByLabelText('heat Decimal places'), '1');
    await waitFor(() => expect(last()?.at(-1)).toEqual({ at: 'signals.heat.decimals', set: 1 }));
    await user.selectOptions(screen.getByLabelText('heat Alert 1: When'), 'No values come');
    await waitFor(() =>
      expect(last()?.at(-1)).toEqual({
        at: 'signals.heat.alerts.0',
        set: { silent: '2m', to: 'chief' },
      }),
    );
    // Only those who may see the values can be told; the last one is not taken away by a tick.
    expect(within(alert).queryByLabelText('heat Alert 1: Told keeper')).toBeNull();
    await user.click(screen.getByLabelText('heat Alert 1: Told chief'));
    expect(await screen.findByText(/^Somebody has to be told/)).toBeTruthy();
    // Of a choice it waits for a value; a new alert there is about silence.
    await user.click(screen.getByRole('button', { name: 'mode: Add alert' }));
    await waitFor(() =>
      expect(last()?.at(-1)).toEqual({
        at: 'signals.mode.alerts',
        set: [{ silent: '5m', to: 'chief' }],
      }),
    );
    await user.selectOptions(screen.getByLabelText('mode Alert 1: When'), 'off');
    await waitFor(() =>
      expect(last()?.at(-1)).toEqual({
        at: 'signals.mode.alerts.0',
        set: { when: 'off', to: 'chief' },
      }),
    );
    expect(screen.queryByLabelText('mode Alert 1: Over when back by')).toBeNull();
  });

  it('are offered to figures and charts of a page', async () => {
    const { last, user } = open('/studio/page/home');
    const first = await screen.findByRole('group', { name: 'Block 1 (Figure)' });
    const shows = within(first).getByLabelText<HTMLSelectElement>('Block 1 (Figure) Shows');
    expect(shows.value).toBe('signal:heat');
    expect([...shows.options].map((o) => o.text)).toEqual([
      'Machine',
      'Live: Heat',
      'Live: Queue',
      'Live: Mode',
    ]);
    // One of many is found by a filter; one without records by its key.
    expect(within(first).queryByLabelText(/Which one/)).toBeNull();
    const desk = screen.getByLabelText('Block 2 (Figure) Which one');
    expect((desk as HTMLInputElement).value).toBe('desk');
    const chart = screen.getByRole('group', { name: 'Block 3 (Chart)' });
    // Charts need numbers.
    expect(within(chart).getByLabelText('Block 3 (Chart) Shows').textContent).not.toContain('Mode');
    expect(
      [...within(chart).getByLabelText<HTMLSelectElement>('Block 3 (Chart) Chart').options].length,
    ).toBe(3);
    const limit = within(first).getByLabelText(/Critical when, limit$/);
    await user.clear(limit);
    await user.type(limit, '90');
    await user.tab();
    await waitFor(() =>
      expect(last()).toEqual([{ at: 'pages.home.blocks.0.kpi.marks', set: { danger: '>90' } }]),
    );
  });
});
