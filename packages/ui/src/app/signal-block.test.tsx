// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveHandlers, SignalValue } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const model: SpecModel = loadSpec([
  {
    path: 'app.yaml',
    text: `app: plant
roles: [chief]
signals:
  heat: { type: decimal, unit: °C, of: machine, write: [chief], stale_after: 10s }
  queue: { type: int, read: [chief], write: [chief], stale_after: 10s }
  force: { type: decimal, decimals: 2, unit: kN, of: machine, write: [chief] }
`,
  },
  {
    path: 'objects/machine.yaml',
    text: 'object: machine\ntitle_field: name\nfields: { name: text, most: int }\npermissions: { chief: all }\n',
  },
  {
    path: 'views/_app.yaml',
    text: `pages:
  home:
    type: dashboard
    blocks:
      - kpi: { signal: heat, filter: name=Press 1, marks: { danger: '>80' } }
      - kpi: { signal: queue, key: desk }
      - chart: { signal: heat, chart: hbar }
      - chart: { signal: heat, chart: line, filter: name=Press 1 }
  forces:
    type: dashboard
    blocks:
      - chart: { signal: force, chart: hbar, marks: { danger: '>most', warning: '>5' } }
`,
  },
]).model!;
const machine = (n: number) => ({
  id: `m${n}`,
  record_name: `MACHINE-${n}`,
  version: 1,
  name: `Press ${n}`,
  most: n === 1 ? 10 : n === 2 ? 20 : null,
});
const value = (signal: string, key: string, v: number, age = 0): SignalValue => ({
  signal,
  key,
  value: v,
  at: new Date(Date.now() - age).toISOString(),
  age,
  stale: false,
});

describe('signals on a page (faz-33/04)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  async function open(stream: boolean) {
    const src = fakeSource({
      model,
      roles: ['chief'],
      signedIn: true,
      records: { machine: [machine(2), machine(1)] },
    });
    const streams: { h: LiveHandlers; watch: string | undefined }[] = [];
    let known: SignalValue[] = [value('heat', 'm1', 71)];
    let asked = 0;
    src.signals = () => {
      asked++;
      return Promise.resolve(known);
    };
    if (stream)
      src.live = (h, watch) => {
        streams.push({ h, watch });
        return () => undefined;
      };
    render(<App source={src} initialPath="/p/home" />);
    const tile = (await screen.findAllByText('Heat · Press 1'))[0]!.parentElement!;
    await vi.waitFor(() => expect(tile.textContent).toContain('71 °C'));
    return {
      tile,
      streams,
      asked: () => asked,
      know: (...v: SignalValue[]) => (known = v),
      desk: screen.getByText('Queue · desk').parentElement!,
    };
  }

  it('go by the limits of each record, with the places they deserve (D-344)', async () => {
    const src = fakeSource({
      model,
      roles: ['chief'],
      signedIn: true,
      records: { machine: [machine(1), machine(2), machine(3)] },
    });
    src.signals = () =>
      Promise.resolve([
        value('force', 'm1', 15),
        value('force', 'm2', 15.126),
        value('force', 'm3', 4),
      ]);
    render(<App source={src} initialPath="/p/forces" />);
    await screen.findAllByText(/15\.00 kN/);
    // Over 10 of its own, within 20 of its own but a warning, and none of its own.
    const says = (name: string) =>
      screen.getAllByText(name).map((e) => e.closest('li, tr, div')!.textContent);
    expect(['Press 1', 'Press 2', 'Press 3'].map(says)).toMatchInlineSnapshot(`
      [
        [
          "Press 1!! 15.00 kN",
          "Press 1!! 15.00 kN",
        ],
        [
          "Press 2! 15.13 kN",
          "Press 2! 15.13 kN",
        ],
        [
          "Press 34.00 kN",
          "Press 34.00 kN",
        ],
      ]
    `);
  });

  it('follow the stream, once a second, and say when they are old', async () => {
    const { tile, desk, streams, asked } = await open(true);
    expect(asked()).toBe(1);
    expect(tile.getAttribute('href')).toBe('/machine/m1');
    expect(desk.textContent).toContain('—');
    expect(desk.textContent).toContain('no value yet');
    await vi.waitFor(() => expect(streams.at(-1)!.watch).toBe('heat:m1:m2,queue:desk'));
    const s = streams.at(-1)!;
    act(() => s.h.open!(false));
    act(() =>
      s.h.signal!({ all: true, values: [value('heat', 'm1', 72), value('queue', 'desk', 0)] }),
    );
    await wait(1000);
    // Zero is a value.
    expect(desk.textContent).toBe('Queue · desk0');
    for (let i = 0; i < 9; i++) act(() => s.h.signal!({ values: [value('heat', 'm1', 80 + i)] }));
    expect(tile.textContent).not.toContain('88 °C');
    await wait(1000);
    expect(tile.textContent).toContain('88 °C');
    // Past its limit: a sign, and a word for who hears it.
    expect(tile.textContent).toContain('!!');
    expect(tile.closest('[aria-live]')).toBeNull();
    await wait(11_000);
    expect(tile.textContent).toMatch(/88 °C1\d s ago$/);
    expect(tile.textContent).not.toContain('!!');
    // Taken away: nothing of it stays, not even what the page was loaded with.
    act(() => s.h.signal!({ values: [], gone: [{ signal: 'heat', key: 'm1' }] }));
    await wait(1000);
    expect(tile.textContent).toContain('—');
  });

  it('ask again by themselves without a stream', async () => {
    const { tile, asked, know } = await open(false);
    know(value('heat', 'm1', 75, 2000));
    await wait(11_000);
    expect(asked()).toBeGreaterThan(1);
    expect(tile.textContent).toContain('75 °C');
  });

  it('bars go by name and a line has its points', async () => {
    const { streams } = await open(true);
    await vi.waitFor(() => expect(streams.at(-1)!.watch).toContain('heat'));
    const s = streams.at(-1)!;
    act(() => s.h.open!(false));
    for (const v of [60, 90]) {
      act(() =>
        s.h.signal!({ all: true, values: [value('heat', 'm1', v), value('heat', 'm2', 95)] }),
      );
      await wait(1100);
    }
    const bars = [...screen.getByRole('region', { name: 'Heat' }).querySelectorAll('li')];
    expect(bars.map((b) => b.textContent)).toEqual(['Press 190 °C', 'Press 295 °C']);
    expect(
      screen.getByRole('img', {
        name: /Since this page was opened: 3 values, from 60 °C to 90 °C/,
      }),
    ).toBeTruthy();
  });
});
