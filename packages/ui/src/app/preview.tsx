// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The frame in which the studio shows a screen of the unsaved spec (faz-22/03b): the app's own
 * pages on the server's read-only app of that spec. The next picture is drawn out of sight and
 * takes the place of the last one when it is done.
 */
import type { SpecModel, ThemeDef } from '@specdesk/spec/browser';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Outlet, RouterProvider, createMemoryRouter, useLocation, useNavigate } from 'react-router';
import { Button } from '../components/button.js';
import { ErrorState } from '../components/feedback.js';
import { appLangs, t, type Lang } from '../i18n.js';
import { heard, type PreviewAsk, type PreviewSays } from '../model/preview.js';
import { createHttpSource } from '../model/http-source.js';
import type { AppSource, Me } from '../model/source.js';
import { loadComponentBundle } from './component-bundle.js';
import { fullPage } from './window-page.js';
import { AppContext, useApp, type AppState } from './context.js';
import { partsComing } from './lazy-page.js';
import { PrintPage } from './print.js';
import { PublicFormPage } from './public-form.js';
import { Home, ObjectPage, Page } from './screens.js';
import { useAppTheme } from './theme.js';
import { UndoProvider } from './undo.js';

/** Gives the frame a storage of its own: the app beside it shares the browser's. */
export function ownStorage(target: object = globalThis): void {
  const kept = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return kept.size;
    },
    clear: () => kept.clear(),
    getItem: (k) => kept.get(k) ?? null,
    key: (i) => [...kept.keys()][i] ?? null,
    removeItem: (k) => void kept.delete(k),
    setItem: (k, v) => void kept.set(k, String(v)),
  };
  Object.defineProperty(target, 'localStorage', { value: storage, configurable: true });
}

/** The API of an unsaved app: a write stops here, before it is sent. */
export function previewSource(
  id: string,
  on: { refused: () => void; gone: () => void; lang: Lang; fetch?: typeof fetch },
): AppSource {
  const send = on.fetch ?? globalThis.fetch.bind(globalThis);
  const source = createHttpSource({
    baseUrl: `/api/v1/_studio/sandbox/${id}`,
    fetch: async (input, init) => {
      if ((init?.method ?? 'GET') !== 'GET') {
        on.refused();
        const message = t('preview.refused', on.lang);
        return new Response(
          JSON.stringify({ errors: [{ target: 'preview', code: 'ST005', message }] }),
          { status: 403 },
        );
      }
      const res = await send(input, init);
      if (res.status === 404 && (await res.clone().text()).includes('"ST006"')) on.gone();
      return res;
    },
  });
  delete source.live;
  // The server knows the signals of the app as it is, not of the draft.
  source.signals = async (watch) => {
    const { sampleSignals } = await import('../model/signal-values.js');
    return sampleSignals(await source.spec(), source.list.bind(source), () => new Date())(watch);
  };
  return source;
}

/** `/item/@2` → the address of the second record, as `specdesk render` reads it. */
export async function recordRoute(source: AppSource, route: string): Promise<string> {
  const m = /^(.*\/)@(\d+)(.*)$/.exec(route);
  if (!m) return route;
  const object = route.split('/')[1]!;
  const page = await source.list(object, `limit=1&offset=${Math.max(0, Number(m[2]) - 1)}`);
  // Without records the empty form says as much.
  return page.rows[0] ? `${m[1]}${page.rows[0].id}${m[3]}` : `/${object}/new`;
}

const PAUSE = 60;
/** A picture that is still loading something after this is shown as it is (ms). */
const LONGEST = 8000;

interface PictureProps {
  ask: PreviewAsk;
  /** Loaded and quiet: it can be shown. */
  onDrawn: (theme: ThemeDef | undefined) => void;
  onRefused: () => void;
  onGone: (id: string) => void;
}

function Picture({ ask, onDrawn, onRefused, onGone }: PictureProps) {
  const { id, route, lang } = ask;
  const on = useRef({ onDrawn, onRefused, onGone });
  on.current = { onDrawn, onRefused, onGone };
  const source = useMemo(
    () =>
      previewSource(id, {
        lang,
        refused: () => on.current.onRefused(),
        gone: () => on.current.onGone(id),
      }),
    [id, lang],
  );
  const client = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' },
          mutations: { networkMode: 'always' },
        },
      }),
    [],
  );
  const [app, setApp] = useState<{ me: Me; model: SpecModel; route: string } | string>();
  useEffect(() => {
    let left = false;
    void (async () => {
      const [me, model, to] = await Promise.all([
        source.me(),
        source.spec(),
        recordRoute(source, route),
      ]);
      await loadComponentBundle(model);
      if (!left) setApp({ me, model, route: to });
    })().catch((e: unknown) => {
      if (!left) setApp(e instanceof Error ? e.message : String(e));
    });
    return () => {
      left = true;
    };
  }, [source, route]);

  // Done when nothing has been loading for two looks in a row.
  useEffect(() => {
    if (app === undefined) return;
    const start = Date.now();
    let quiet = 0;
    const timer = setInterval(() => {
      quiet = client.isFetching() || partsComing() ? 0 : quiet + 1;
      if (quiet < 2 && Date.now() - start < LONGEST) return;
      clearInterval(timer);
      on.current.onDrawn(typeof app === 'string' ? undefined : app.model.app.theme);
    }, PAUSE);
    return () => clearInterval(timer);
  }, [app, client]);

  if (app === undefined) return null;
  if (typeof app === 'string') return <ErrorState lines={[app]} lang={lang} />;
  return <Screen {...app} source={source} client={client} ask={ask} />;
}

function Screen({
  me,
  model,
  route,
  source,
  client,
  ask,
}: {
  me: Me;
  model: SpecModel;
  route: string;
  source: AppSource;
  client: QueryClient;
  ask: PreviewAsk;
}) {
  const [router] = useState(() =>
    createMemoryRouter(
      [
        { path: '/f/:name', element: <PublicFormPage source={source} /> },
        { path: '/:object/:id/print', element: <PrintPage /> },
        { path: '/:object/:id/print/:view', element: <PrintPage /> },
        {
          element: <Walk home={route} lang={ask.lang} />,
          children: [
            { path: '/p/:page', element: <Page /> },
            { path: '/:object', element: <ObjectPage mode="list" /> },
            { path: '/:object/views/:view', element: <ObjectPage mode="list" /> },
            { path: '/:object/views/:view/:id', element: <ObjectPage mode="list" /> },
            { path: '/:object/new', element: <ObjectPage mode="form" /> },
            { path: '/:object/:id', element: <ObjectPage mode="form" /> },
            { path: '*', element: <Home /> },
          ],
        },
      ],
      { initialEntries: [route] },
    ),
  );
  const langs = appLangs(model);
  const none = () => undefined;
  const state: AppState = {
    model,
    source,
    me,
    langs,
    lang: langs.includes(ask.lang) ? ask.lang : langs[0]!,
    setLang: none,
    theme: ask.theme,
    setTheme: none,
    reload: none,
    reloadModel: () => Promise.resolve(),
    signOut: () => Promise.resolve(),
  };
  return (
    <QueryClientProvider client={client}>
      <AppContext.Provider value={state}>
        <RouterProvider router={router} />
      </AppContext.Provider>
    </QueryClientProvider>
  );
}

/** The part of the shell a screen needs; whoever walks away in it finds the way back. */
function Walk({ home, lang }: { home: string; lang: Lang }) {
  const { model } = useApp();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const away = pathname !== home.split('?')[0];
  return (
    <UndoProvider>
      {away ? (
        <div className="sticky top-0 z-30 border-b border-border bg-surface px-4 py-2">
          <Button size="sm" onClick={() => void navigate(home)}>
            {t('preview.back', lang)}
          </Button>
        </div>
      ) : null}
      <main
        className={fullPage(model, pathname) ? 'flex h-dvh min-w-0 flex-col' : 'min-w-0 p-4 md:p-6'}
      >
        <Outlet />
      </main>
    </UndoProvider>
  );
}

const keyOf = (a: PreviewAsk) => JSON.stringify([a.id, a.start, a.route, a.lang]);

/** The page of the frame: waits for the studio's word and draws what it asks for. */
export function PreviewFrame({ studio = globalThis.parent }: { studio?: Window }) {
  const [asked, setAsked] = useState<PreviewAsk>();
  const [shown, setShown] = useState<{ ask: PreviewAsk; theme: ThemeDef | undefined }>();
  const [refused, setRefused] = useState(0);
  const say = useCallback(
    (m: PreviewSays) => studio.postMessage(m, globalThis.location.origin),
    [studio],
  );
  useLayoutEffect(() => {
    const hear = (e: MessageEvent) => {
      const m = heard<PreviewAsk>(e, studio);
      if (m?.type === 'specdesk:draw') setAsked(m);
    };
    globalThis.addEventListener('message', hear);
    say({ type: 'specdesk:ready' });
    return () => globalThis.removeEventListener('message', hear);
  }, [say, studio]);

  const refuse = useCallback(() => setRefused((n) => n + 1), []);
  useEffect(() => {
    if (!refused) return;
    const timer = setTimeout(() => setRefused(0), 5000);
    return () => clearTimeout(timer);
  }, [refused]);
  // Whatever the preview's own router did not take leads out of it, a new tab included.
  useLayoutEffect(() => {
    const stop = (e: MouseEvent) => {
      if (e.defaultPrevented || !(e.target as Element | null)?.closest?.('a[href]')) return;
      e.preventDefault();
      refuse();
    };
    document.addEventListener('click', stop);
    document.addEventListener('auxclick', stop);
    return () => {
      document.removeEventListener('click', stop);
      document.removeEventListener('auxclick', stop);
    };
  }, [refuse]);

  useAppTheme(shown?.theme);
  const { theme, lang } = asked ?? {};
  useEffect(() => {
    if (theme) document.documentElement.dataset['theme'] = theme;
    if (lang) document.documentElement.lang = lang;
  }, [theme, lang]);

  if (!asked) return null;
  const same = shown && keyOf(shown.ask) === keyOf(asked);
  const pictures = shown && !same ? [shown.ask, asked] : [asked];
  return (
    <div className="relative min-h-screen">
      {pictures.map((ask) => {
        const up = shown !== undefined && keyOf(ask) === keyOf(shown.ask);
        return (
          // Out of sight it also cannot take the focus from the studio.
          <div
            key={keyOf(ask)}
            data-picture={up ? 'shown' : 'next'}
            className={up ? undefined : 'invisible absolute inset-0 overflow-hidden'}
            inert={!up}
          >
            <Picture
              ask={{ ...ask, theme: asked.theme }}
              onDrawn={(t) => {
                setShown({ ask, theme: t });
                say({ type: 'specdesk:drawn', id: ask.id });
              }}
              onRefused={refuse}
              onGone={(id) => say({ type: 'specdesk:gone', id })}
            />
          </div>
        );
      })}
      {refused ? (
        <p
          role="status"
          className="fixed inset-x-0 bottom-4 z-50 mx-auto w-fit max-w-[90%] rounded-sd border border-border bg-surface px-4 py-2 text-sm shadow-pop"
        >
          {t('preview.refused', asked.lang)}
        </p>
      ) : null}
    </div>
  );
}
