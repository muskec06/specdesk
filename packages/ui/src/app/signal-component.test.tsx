// SPDX-License-Identifier: AGPL-3.0-or-later
/** Components of an app that show signals (D-332): `signals()` for the text, `useSignal` in the view. */
import { loadSpec } from '@specdesk/spec';
import { act, cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearComponents, registerComponent, type SignalNow } from '../model/components.js';
import type { LiveHandlers, SignalValue } from '../model/source.js';
import { componentContext } from '../model/dashboard.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';
import { clearComponentViews, registerComponentView } from './component-view.js';
import { useSignal } from './follow-signals.js';
import { Link } from './screen-link.js';

const model = loadSpec([
  {
    path: 'app.yaml',
    text: `app: plant
roles: [chief]
signals:
  heat: { type: decimal, unit: °C, of: machine, write: [chief], stale_after: 10s }
`,
  },
  {
    path: 'objects/machine.yaml',
    text: 'object: machine\ntitle_field: name\nfields: { name: text }\npermissions: { chief: all }\n',
  },
  {
    path: 'components/wall.ts',
    text: 'export const props = {};\nexport function data() {}\nexport function text() {}\n',
  },
  { path: 'components/wall.tsx', text: '' },
  {
    path: 'views/_app.yaml',
    text: 'pages:\n  home:\n    type: dashboard\n    blocks:\n      - component: { name: wall }\n',
  },
]).model!;
const value = (key: string, v: number, age = 0): SignalValue => ({
  signal: 'heat',
  key,
  value: v,
  at: new Date(Date.now() - age).toISOString(),
  age,
  stale: false,
});
const say = (v: SignalNow | undefined) => (v ? `${v.key}=${v.text}${v.stale ? ' old' : ''}` : '-');

describe('components with signals', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    cleanup();
    clearComponents();
    clearComponentViews();
    vi.useRealTimers();
  });
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  function source(asked: string[]) {
    const src = fakeSource({
      model,
      roles: ['chief'],
      signedIn: true,
      records: { machine: [{ id: 'm1', record_name: 'M-1', version: 1, name: 'Press' }] },
    });
    src.signals = (watch) => {
      asked.push(JSON.stringify(watch));
      return Promise.resolve([value('m1', 71), value('m2', 40)]);
    };
    return src;
  }
  const View = () => {
    const all = useSignal('heat');
    const one = useSignal('heat', 'm1');
    // Not in the app, or not for this role.
    const none = useSignal('nothing');
    return (
      <p data-testid="wall">
        {all.map(say).join(', ')} | {say(one)} | {none.length}
      </p>
    );
  };
  const wall = async () => (await screen.findByTestId('wall')).textContent;

  it('begin with what the page asked for and follow the stream', async () => {
    registerComponent('wall', {
      props: {},
      signals: () => [{ signal: 'heat' }, { signal: 'nothing' }],
      text: (_p, d) => d.signals.map(say).join('\n'),
    });
    registerComponentView('wall', View);
    const asked: string[] = [];
    const src = source(asked);
    const streams: { h: LiveHandlers; watch: string | undefined }[] = [];
    src.live = (h, watch) => {
      streams.push({ h, watch });
      return () => undefined;
    };
    render(<App source={src} initialPath="/p/home" />);
    expect(await wall()).toBe('m1=71 °C, m2=40 °C | m1=71 °C | 0');
    expect(asked).toEqual(['[{"signal":"heat"}]']);

    await vi.waitFor(() => expect(streams.at(-1)!.watch).toBe('heat'));
    const s = streams.at(-1)!;
    act(() => s.h.open!(false));
    act(() => s.h.signal!({ all: true, values: [value('m1', 72.5)] }));
    await wait(1100);
    expect(await wall()).toBe('m1=72.5 °C | m1=72.5 °C | 0');
    await wait(11_000);
    expect(await wall()).toBe('m1=72.5 °C old | m1=72.5 °C old | 0');
    act(() => s.h.signal!({ values: [], gone: [{ signal: 'heat', key: 'm1' }] }));
    await wait(1100);
    expect(await wall()).toBe(' | - | 0');
  });

  it('ask by themselves where nothing was asked and no stream comes through', async () => {
    registerComponent('wall', { props: {}, text: () => '' });
    registerComponentView('wall', View);
    const asked: string[] = [];
    render(<App source={source(asked)} initialPath="/p/home" />);
    expect(await wall()).toBe(' | - | 0');
    expect(asked).toEqual([]);
    await wait(1100);
    await wait(1100);
    expect(await wall()).toBe('m1=71 °C, m2=40 °C | m1=71 °C | 0');
  });

  it('show the text form without a view', async () => {
    registerComponent('wall', {
      props: {},
      signals: () => [{ signal: 'heat', key: 'm1' }],
      text: (_p, d) => `now ${d.signals.map(say).join()}`,
    });
    render(<App source={source([])} initialPath="/p/home" />);
    // Only what it asked for, whatever else the answer has.
    expect(await screen.findByText('now m1=71 °C')).toBeTruthy();
  });
});

describe('links of components (D-339)', () => {
  afterEach(() => {
    cleanup();
    clearComponents();
    clearComponentViews();
  });
  it('name what the reader may open, and nothing else', () => {
    const href = (to: string, id?: string, roles = ['chief']) =>
      componentContext(model, undefined, { lang: 'en', roles }).href(to, id);
    expect(href('machine', 'a b/c')).toBe('/machine/a%20b%2Fc');
    expect(href('machine?name=Press&sort=-name')).toBe('/machine?name=Press&sort=-name');
    expect(href('page:home?x=1')).toBe('/p/home?x=1');
    expect([href('machine', 'm1', ['guest']), href('nothing'), href('page:nothing')]).toEqual([
      ...[undefined, undefined, undefined],
    ]);
  });

  it('open a record without loading the page anew, by keyboard too, and the way back works', async () => {
    registerComponent('wall', {
      props: {},
      data: () => ({ object: 'machine' }),
      text: () => '',
    });
    registerComponentView('wall', ({ data, ctx }) => (
      <>
        <Link to={ctx.href('machine', data.rows[0]!.id)}>To the press</Link>
        <Link to={ctx.href('secret')}>Nowhere</Link>
        <Link to="//elsewhere.example">Elsewhere</Link>
        <Link to="javascript:alert(1)">Script</Link>
      </>
    ));
    const src = fakeSource({
      model,
      roles: ['chief'],
      signedIn: true,
      records: { machine: [{ id: 'm1', record_name: 'M-1', version: 1, name: 'Press' }] },
    });
    window.history.replaceState(null, '', '/p/home');
    render(<App source={src} />);
    const link = await screen.findByRole('link', { name: 'To the press' });
    for (const name of ['Nowhere', 'Elsewhere', 'Script']) {
      expect(screen.getByText(name).closest('a')).toBeNull();
    }
    link.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByDisplayValue('Press')).toBeTruthy();
    expect(window.location.pathname).toBe('/machine/m1');
    act(() => window.history.back());
    expect(await screen.findByRole('link', { name: 'To the press' })).toBeTruthy();
  });
});
