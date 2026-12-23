// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SpecModel } from '@specdesk/spec/browser';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Navigate,
  Route,
  RouterProvider,
  Routes,
  createBrowserRouter,
  createMemoryRouter,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router';
import { Spinner } from '../components/feedback.js';
import { LANGS, appLangs, label, t, type Lang } from '../i18n.js';
import { loadComponentBundle } from './component-bundle.js';
import { SourceError, type AppSource, type DemoInfo, type Me } from '../model/source.js';
import { readOnlyModel } from '../model/keeping.js';
import { LIVE_GAP, batcher, createLiveBus, liveKeys } from '../model/live.js';
import { findView } from '../model/views.js';
import { BoardPage } from './board.js';
import { CalendarPage } from './calendar.js';
import { DashboardPage } from './dashboard.js';
import { useAppTheme } from './theme.js';
import { AppContext, loadPrefs, savePrefs, useApp, type AppState, type Theme } from './context.js';
import { FormPage } from './form.js';
import { ListPage } from './list.js';
import { LoginPage } from './login.js';
import { MasterDetailPage } from './master-detail.js';
import { OfflinePage, useOffline } from './offline.js';
import { PrintPage } from './print.js';
import { ReportPage } from './report.js';
import { Shell } from './shell.js';
import { lazyPage } from './lazy-page.js';
import { UndoProvider } from './undo.js';
import { WorkPage } from './work.js';

const StudioPage = lazyPage(() => import('./studio.js').then((m) => m.StudioPage));
const ProposalsPage = lazyPage(() => import('./proposals.js').then((m) => m.ProposalsPage));
const IntegrationsPage = lazyPage(() =>
  import('./integrations.js').then((m) => m.IntegrationsPage),
);
const PeoplePage = lazyPage(() => import('./people.js').then((m) => m.PeoplePage));
const TrashPage = lazyPage(() => import('./trash.js').then((m) => m.TrashPage));
const SetPasswordPage = lazyPage(() => import('./set-password.js').then((m) => m.SetPasswordPage));

const PublicFormPage = lazyPage(() => import('./public-form.js').then((m) => m.PublicFormPage));

export interface AppProps {
  source: AppSource;
  /** Tests: start at this path in memory instead of the browser URL. */
  initialPath?: string;
}

/** Start screen: the app's `home` page when views/_app.yaml has one (D-061), else a greeting. */
function Home() {
  const { me, lang, model } = useApp();
  const home = model.pages?.find((p) => p.name === 'home');
  if (home) return <DashboardPage key={home.name} page={home} />;
  return (
    <section className="flex flex-col gap-2">
      <h1 className="text-xl font-semibold">
        {t('home.title', lang, { name: me.user.full_name ?? me.user.email })}
      </h1>
      <p className="text-sm text-muted">{t('home.hint', lang, { keys: 'Ctrl/⌘ K' })}</p>
    </section>
  );
}

/** An app page from views/_app.yaml (`/p/<name>`). */
function Page() {
  const { model } = useApp();
  const { page = '' } = useParams();
  const def = model.pages?.find((p) => p.name === page);
  if (!def) return <Navigate to="/" replace />;
  return <DashboardPage key={def.name} page={def} />;
}

/** Object screens: list, or form for one record (`new` = create). */
function ObjectPage({ mode }: { mode: 'list' | 'form' }) {
  const { model } = useApp();
  const { object = '', id, view = 'list' } = useParams();
  const def = model.objects.find((o) => o.name === object);
  if (!def) return <Navigate to="/" replace />;
  if (mode === 'list') {
    const v = findView(model, object, view);
    if (v?.type === 'master_detail')
      return <MasterDetailPage key={`${def.name}/${view}`} def={def} view={view} id={id} />;
    if (v?.type === 'calendar')
      return <CalendarPage key={`${def.name}/${view}`} def={def} view={view} />;
    if (v?.type === 'report')
      return <ReportPage key={`${def.name}/${view}`} def={def} view={view} />;
    if (v?.type === 'kanban')
      return <BoardPage key={`${def.name}/${view}`} def={def} view={view} />;
    if (view !== 'list' && v?.type !== 'list') return <Navigate to={`/${object}`} replace />;
    return <ListPage key={`${def.name}/${view}`} def={def} view={view} />;
  }
  return <FormPage key={`${def.name}/${id ?? ''}`} def={def} id={id} />;
}

type Status =
  | { kind: 'loading' }
  | { kind: 'offline' }
  | { kind: 'out'; notice?: string; email?: string }
  | { kind: 'in'; me: Me; model: SpecModel; demo: DemoInfo | null };

function Root({ source }: { source: AppSource }) {
  const [status, setStatus] = useState<Status>({ kind: 'loading' });
  const [prefs, setPrefs] = useState(loadPrefs);

  const load = useCallback(async () => {
    try {
      const [me, model, demo] = await Promise.all([
        source.me(),
        source.spec(),
        source.demo ? source.demo().catch(() => null) : Promise.resolve(null),
      ]);
      // The language saved on the user wins over this browser's last choice (D-116).
      const saved = me.lang;
      await loadComponentBundle(model);
      if (saved && (LANGS as readonly string[]).includes(saved))
        setPrefs((p) => ({ ...p, lang: saved as Lang }));
      setStatus({ kind: 'in', me, model, demo });
    } catch (e) {
      if (e instanceof SourceError && e.status === 401) setStatus({ kind: 'out' });
      else if (e instanceof SourceError && e.unreachable) setStatus({ kind: 'offline' });
      else setStatus({ kind: 'out', notice: e instanceof Error ? e.message : String(e) });
    }
  }, [source]);

  useEffect(() => {
    void load();
  }, [load]);
  const retry = useCallback(() => void load(), [load]);
  useEffect(() => {
    document.documentElement.dataset['theme'] = prefs.theme;
    document.documentElement.lang = prefs.lang;
    savePrefs(prefs);
  }, [prefs]);

  // Any 401 from a data query means the session ended.
  const client = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          // `always`: a request without a network fails at once instead of waiting for one,
          // so a screen shows its kept answer or the error.
          queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' },
          mutations: { networkMode: 'always' },
        },
        queryCache: new QueryCache({
          onError: (e) => {
            if (e instanceof SourceError && e.status === 401) {
              setStatus({ kind: 'out', notice: t('session.expired', loadPrefs().lang) });
            }
          },
        }),
      }),
    [],
  );

  useAppTheme(status.kind === 'in' ? status.model.app.theme : undefined);
  // The page comes with the name in the app's first language; follow the user's.
  const title = status.kind === 'in' ? label(status.model.app.label, prefs.lang) : undefined;
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);

  // Kept answers (faz-18/05): screens load again when the server goes and when it is back.
  const offline = useOffline(source);
  const off = offline?.off ?? false;
  const wasOff = useRef(off);
  useEffect(() => {
    if (wasOff.current !== off) void client.invalidateQueries();
    wasOff.current = off;
  }, [off, client]);
  // Listens from the moment the offline line shows: an event just after it is not missed.
  useLayoutEffect(() => {
    if (!off || !source.offline) return;
    const { probe } = source.offline;
    // The start is done again: roles, spec and session may have changed meanwhile.
    const look = () => void probe().then((back) => (back ? load() : undefined));
    const id = setInterval(look, 10_000);
    globalThis.addEventListener('online', look);
    return () => {
      clearInterval(id);
      globalThis.removeEventListener('online', look);
    };
  }, [off, source, load]);
  const served = status.kind === 'in' ? status.model : undefined;
  const model = useMemo(() => (served && off ? readOnlyModel(served) : served), [served, off]);

  // Live updates (faz-15/04b): refetch what a change touches, everything after a gap.
  const bus = useMemo(() => createLiveBus(), []);
  const signedIn = status.kind === 'in';
  useEffect(() => {
    if (!signedIn || !source.live) return;
    const batch = batcher(
      (changes) => {
        const seen = new Set<string>();
        for (const e of changes)
          for (const key of liveKeys(e)) {
            const k = JSON.stringify(key);
            if (seen.has(k)) continue;
            seen.add(k);
            void client.invalidateQueries({ queryKey: key });
          }
      },
      150,
      LIVE_GAP,
    );
    const stop = source.live({
      change: (e) => {
        batch.push(e);
        bus.emit(e);
      },
      open: (again) => {
        if (again) void client.invalidateQueries();
      },
    });
    return () => {
      batch.stop();
      stop();
    };
  }, [signedIn, source, client, bus]);

  const { pathname } = useLocation();
  const navigate = useNavigate();
  if (pathname === '/set-password') {
    const done = async (email?: string) => {
      if (email !== undefined) {
        // Whoever was signed in here before; the person signs in with the new password.
        await source.logout().catch(() => undefined);
        client.clear();
        setStatus({ kind: 'out', email, notice: t('password.done', prefs.lang) });
      }
      await navigate('/', { replace: true });
    };
    return (
      <SetPasswordPage source={source} lang={prefs.lang} onDone={(email) => void done(email)} />
    );
  }
  if (status.kind === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (status.kind === 'offline') return <OfflinePage lang={prefs.lang} onRetry={retry} />;
  if (status.kind === 'out') {
    return (
      <LoginPage
        source={source}
        lang={prefs.lang}
        {...(status.notice ? { notice: status.notice } : {})}
        {...(status.email ? { email: status.email } : {})}
        onSignedIn={() => void load()}
      />
    );
  }

  const langs = appLangs(status.model);
  const state: AppState = {
    model: model ?? status.model,
    ...(offline?.off ? { offline } : {}),
    source,
    me: status.me,
    demo: status.demo,
    ...(source.live ? { live: bus } : {}),
    lang: langs.includes(prefs.lang) ? prefs.lang : langs[0]!,
    langs,
    setLang: (lang: Lang) => {
      setPrefs((p) => ({ ...p, lang }));
      source.setLang?.(lang).catch(() => undefined);
    },
    theme: prefs.theme,
    setTheme: (theme: Theme) => setPrefs((p) => ({ ...p, theme })),
    reload: retry,
    reloadModel: async () => {
      const model = await source.spec();
      setStatus((s) => (s.kind === 'in' ? { ...s, model } : s));
      await client.invalidateQueries();
    },
    signOut: async () => {
      try {
        await source.logout();
      } finally {
        client.clear();
        setStatus({ kind: 'out' });
      }
    },
  };
  return (
    <QueryClientProvider client={client}>
      <AppContext.Provider value={state}>
        <Routes>
          <Route path="/:object/:id/print" element={<PrintPage />} />
          <Route path="/:object/:id/print/:view" element={<PrintPage />} />
          <Route path="*" element={<ShellRoutes />} />
        </Routes>
      </AppContext.Provider>
    </QueryClientProvider>
  );
}

/** Every screen inside the app shell; the print page stands alone (D-112). */
function ShellRoutes() {
  return (
    <Shell>
      <UndoProvider>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/p/:page" element={<Page />} />
          <Route path="/studio" element={<StudioPage />} />
          <Route path="/admin/integrations" element={<IntegrationsPage />} />
          <Route path="/admin/people" element={<PeoplePage />} />
          <Route path="/_work" element={<WorkPage />} />
          <Route path="/_proposals" element={<ProposalsPage />} />
          <Route path="/studio/:kind/:name" element={<StudioPage />} />
          <Route path="/:object" element={<ObjectPage mode="list" />} />
          <Route path="/:object/views/:view" element={<ObjectPage mode="list" />} />
          <Route path="/:object/views/:view/:id" element={<ObjectPage mode="list" />} />
          <Route path="/:object/_deleted" element={<TrashPage />} />
          <Route path="/:object/new" element={<ObjectPage mode="form" />} />
          <Route path="/:object/:id" element={<ObjectPage mode="form" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </UndoProvider>
    </Shell>
  );
}

/** The whole app: sign-in gate, shell and routes (D-041); a data router for leave guards. */
export function App({ source, initialPath }: AppProps): ReactNode {
  const [router] = useState(() => {
    const routes = [
      // Apart from the app: a visitor has no session, and one there is not used.
      { path: '/f/:name', element: <PublicFormPage source={source} /> },
      { path: '*', element: <Root source={source} /> },
    ];
    return initialPath === undefined
      ? createBrowserRouter(routes)
      : createMemoryRouter(routes, { initialEntries: [initialPath] });
  });
  return <RouterProvider router={router} />;
}
