// SPDX-License-Identifier: AGPL-3.0-or-later
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { PreviewAsk, PreviewSays } from '../model/preview.js';
import { App } from './app.js';
import { PreviewFrame, ownStorage, previewSource, recordRoute } from './preview.js';
import { fakeSource } from '../testing/fake-source.js';

let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});
afterEach(() => vi.unstubAllGlobals());

const ME = { user: { id: 'u', email: 's@example.com' }, tenant_id: 't', roles: ['buyer'] };
const ID = '0195b1d0-0000-7000-8000-000000000001';
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** The server's apps: `a` and `b` differ in the name of an item. */
function server() {
  const asked: string[] = [];
  const hold: { b?: Promise<void> } = {};
  const fetch = async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    asked.push(`${init?.method ?? 'GET'} ${url}`);
    const [, id, path = ''] = /sandbox\/(\w+)(\/[^?]*)/.exec(url)!;
    if (id === 'gone')
      return answer({ errors: [{ target: 'x', code: 'ST006', message: '' }] }, 404);
    if (path === '/_auth/me') return answer({ data: ME });
    if (path === '/_spec') return answer(model);
    if (path === '/item') {
      if (id === 'b') await hold.b;
      const row = { id: ID, record_name: 'W-1', item_name: `Bolt ${id}`, version: 1 };
      return answer({ data: [row], total: 1, limit: 50, offset: 0 });
    }
    return answer({ data: [], total: 0, limit: 50, offset: 0, more: false });
  };
  vi.stubGlobal('fetch', fetch);
  return { asked, hold };
}

const ask = (id: string, more: Partial<PreviewAsk> = {}): PreviewAsk => ({
  type: 'specdesk:draw',
  id,
  start: 1,
  route: '/item',
  lang: 'en',
  theme: 'light',
  ...more,
});

function frame() {
  const said: PreviewSays[] = [];
  const studio = { postMessage: (m: PreviewSays) => said.push(m) } as unknown as Window;
  render(<PreviewFrame studio={studio} />);
  const tell = (m: PreviewAsk, source: unknown = studio, origin = location.origin) =>
    act(() => {
      const e = new MessageEvent('message', { data: m, origin });
      Object.defineProperty(e, 'source', { value: source });
      globalThis.dispatchEvent(e);
    });
  const picture = (which: string) => document.querySelector<HTMLElement>(`[data-picture=${which}]`);
  return { said, tell, picture };
}

it('draws what the studio asks for, and keeps the last picture until the next is done', async () => {
  const { hold } = server();
  const { said, tell, picture } = frame();
  expect(said).toEqual([{ type: 'specdesk:ready' }]);
  // Nobody else can ask.
  tell(ask('a'), {});
  tell(ask('a'), undefined, 'https://evil.example');
  expect(picture('next')).toBeNull();

  tell(ask('a'));
  await waitFor(() => expect(picture('shown')?.textContent).toContain('Bolt a'));
  expect(said).toContainEqual({ type: 'specdesk:drawn', id: 'a' });
  let go!: () => void;
  hold.b = new Promise((done) => (go = done));
  tell(ask('b'));
  await waitFor(() => expect(picture('next')).not.toBeNull());
  expect(picture('next')!.hasAttribute('inert')).toBe(true);
  expect(picture('shown')!.textContent).toContain('Bolt a');
  go();
  await waitFor(() => expect(picture('shown')?.textContent).toContain('Bolt b'));
  expect(picture('next')).toBeNull();
});

it('writes nothing and leads nowhere outside', async () => {
  const { asked } = server();
  const { tell, picture } = frame();
  tell(ask('a', { route: '/item/new' }));
  await waitFor(() => expect(picture('shown')).not.toBeNull());
  const shown = within(picture('shown')!);
  await userEvent.type(shown.getByLabelText('Code'), 'X-1');
  await userEvent.type(shown.getByLabelText('Name'), 'New bolt');
  await userEvent.click(shown.getByRole('button', { name: 'Save' }));
  // In the notice and in the box above the form, both without a code.
  expect((await screen.findAllByText(/^This is a preview: it saves nothing/)).length).toBe(2);
  expect(asked.filter((x) => !x.startsWith('GET'))).toEqual([]);

  // A link past the preview's own router.
  const out = document.createElement('a');
  out.href = 'https://example.com/';
  document.body.append(out);
  const click = new MouseEvent('click', { bubbles: true, cancelable: true });
  act(() => void out.dispatchEvent(click));
  expect(click.defaultPrevented).toBe(true);
  out.remove();
});

it('says when its app is gone', async () => {
  server();
  const { said, tell } = frame();
  tell(ask('gone'));
  await waitFor(() => expect(said).toContainEqual({ type: 'specdesk:gone', id: 'gone' }));
});

it('reads @n as the n-th record', async () => {
  const { asked } = server();
  const source = previewSource('a', { lang: 'en', refused: vi.fn(), gone: vi.fn() });
  expect(source.live).toBeUndefined();
  expect(await recordRoute(source, '/item/@2')).toBe(`/item/${ID}`);
  expect(asked[0]).toContain('limit=1&offset=1');
  expect(await recordRoute(source, '/item')).toBe('/item');
  expect(await recordRoute(source, '/purchase_order/@1')).toBe('/purchase_order/new');
});

it('keeps a storage apart from the app', () => {
  const win = { localStorage: globalThis.localStorage };
  ownStorage(win);
  win.localStorage.setItem('specdesk.test', '1');
  expect(win.localStorage.getItem('specdesk.test')).toBe('1');
  expect([win.localStorage.length, win.localStorage.key(0)]).toEqual([1, 'specdesk.test']);
  expect(globalThis.localStorage.getItem('specdesk.test')).toBeNull();
});

it('shows the screen first and the text on request; spec errors as lines', async () => {
  const source = fakeSource({
    model,
    roles: ['buyer'],
    signedIn: true,
    studio: { ok: true, summary: 'ok', diagnostics: [] },
    studioFiles: { 'views/_app.yaml': 'pages:\n  home:\n    label: Home\n    blocks: []\n' },
    studioRender: () => 'as text',
  });
  const apps = vi.fn().mockResolvedValue({ lines: ['views/_app.yaml:3 SD010 unknown key'] });
  source.studioSandbox = apps;
  render(<App source={source} initialPath="/studio/page/home" />);
  expect((await screen.findByTitle('Preview')).getAttribute('src')).toBe('/_preview');
  expect((await screen.findByText(/SD010 unknown key/)).getAttribute('role')).toBe('alert');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'View as' }), 'approver');
  await waitFor(() => expect(apps).toHaveBeenLastCalledWith('views/_app.yaml', [], 'approver'));
  await userEvent.click(screen.getByRole('button', { name: 'Text' }));
  await waitFor(() => expect(screen.getByLabelText('Preview').textContent).toContain('as text'));
  expect(screen.queryByTitle('Preview')).toBeNull();
});
