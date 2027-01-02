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
} from 'react-router';
import { Spinner } from '../components/feedback.js';
import { LANGS, appLangs, label, t, type Lang } from '../i18n.js';
import { loadComponentBundle } from './component-bundle.js';
import { lookNow } from './updates.js';
import type { SignalFeed } from '../model/signals.js';
import {
  SourceError,
  type AppSource,
  type DemoInfo,
  type LiveHandlers,
  type Me,
} from '../model/source.js';
import { readOnlyModel } from '../model/keeping.js';
import { LIVE_GAP, batcher, createLiveBus, liveKeys } from '../model/live.js';
import { useAppTheme } from './theme.js';
import { AppContext, loadPrefs, savePrefs, type AppState, type Theme, useApp } from './context.js';
import { OfflinePage, useOffline } from './offline.js';
import { Home, ObjectPage, Page, aheadOf, dailyParts } from './screens.js';
import { Shell } from './shell.js';
import { lazyPage } from './lazy-page.js';
import { UndoProvider } from './undo.js';
import { sayProblem } from '../model/say-error.js';

const LoginPage = lazyPage(() => import('./login.js').then((m) => m.LoginPage), 'window');
const StudioPage = lazyPage(() => import('./studio.js').then((m) => m.StudioPage));
const WorkPage = lazyPage(() => import('./work.js').then((m) => m.WorkPage));
const DraftsPage = lazyPage(() => import('./drafts.js').then((m) => m.DraftsPage));
const ProposalsPage = lazyPage(() => import('./proposals.js').then((m) => m.ProposalsPage));
const IntegrationsPage = lazyPage(() =>
  import('./integrations.js').then((m) => m.IntegrationsPage),
);
const OrganisationPage = lazyPage(() =>
  import('./organisation.js').then((m) => m.OrganisationPage),
);
const AccountPage = lazyPage(() => import('./account.js').then((m) => m.AccountPage));
const ConfirmDialog = lazyPage(() => import('./confirm.js').then((m) => m.ConfirmDialog));
const SecondStepWall = lazyPage(() => import('./second-step.js').then((m) => m.SecondStepWall));
const PeoplePage = lazyPage(() => import('./people.js').then((m) => m.PeoplePage));
const EmailsPage = lazyPage(() => import('./emails.js').then((m) => m.EmailsPage));
const PersonalPage = lazyPage(() => import('./personal.js').then((m) => m.PersonalPage));
const RepeatsPage = lazyPage(() => import('./repeats.js').then((m) => m.RepeatsPage));
const TrashPage = lazyPage(() => import('./trash.js').then((m) => m.TrashPage));
const SetPasswordPage = lazyPage(() => import('./set-password.js').then((m) => m.SetPasswordPage));

const PrintPage = lazyPage(() => import('./print.js').then((m) => m.PrintPage));
const PublicFormPage = lazyPage(() => import('./public-form.js').then((m) => m.PublicFormPage));

export interface AppProps {
  source: AppSource;
  /** Tests: start at this path in memory instead of the browser URL. */
  initialPath?: string;
}

type Status =
  | { kind: 'loading' }
  | { kind: 'offline' }
  | { kind: 'out'; notice?: string; email?: string }
  /** The organisation asks for a second step this person has not set up (faz-26/01b). */
  | { kind: 'set-up'; me: Me }
  | { kind: 'in'; me: Me; model: SpecModel; demo: DemoInfo | null };

/** Refused because the organisation asks for a second step first (AU017). */
const needsSetUp = (e: unknown): boolean =>
  e instanceof SourceError && e.issues.some((i) => i.code === 'AU017');

function Root({ source }: { source: AppSource }) {
  const [status, setStatus] = useState<Status>({ kind: 'loading' });
  const [prefs, setPrefs] = useState(loadPrefs);

  const load = useCallback(async () => {
    const speak = (saved?: string | null) => {
      if (saved && (LANGS as readonly string[]).includes(saved))
        setPrefs((p) => ({ ...p, lang: saved as Lang }));
    };
    try {
      const [me, model, demo] = await Promise.all([
        source.me(),
        source.spec(),
        source.demo ? source.demo().catch(() => null) : Promise.resolve(null),
      ]);
      // The language saved on the user wins over this browser's last choice (D-116).
      speak(me.lang);
      await loadComponentBundle(model);
      setStatus({ kind: 'in', me, model, demo });
    } catch (e) {
      if (e instanceof SourceError && e.status === 401) setStatus({ kind: 'out' });
      else if (needsSetUp(e)) {
        const me = await source.me().catch(() => undefined);
        speak(me?.lang);
        setStatus(me ? { kind: 'set-up', me } : { kind: 'out' });
      } else if (e instanceof SourceError && e.unreachable) setStatus({ kind: 'offline' });
      else setStatus({ kind: 'out', notice: sayProblem(e, loadPrefs().lang) });
    }
  }, [source]);

  const first = useRef(useLocation().pathname);
  useEffect(() => {
    aheadOf(first.current);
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
            } else if (needsSetUp(e)) void load();
          },
        }),
      }),
    [load],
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
  // What is opened next comes while nobody waits for it.
  const isIn = status.kind === 'in';
  useEffect(() => {
    if (!isIn) return;
    const id = setTimeout(() => void dailyParts(), 300);
    return () => clearTimeout(id);
  }, [isIn]);
  const served = status.kind === 'in' ? status.model : undefined;
  const model = useMemo(() => (served && off ? readOnlyModel(served) : served), [served, off]);

  // Drafts (faz-24/04): shown as soon as the user is known, sent as soon as the server answers.
  const mine = status.kind === 'in' ? status.me : undefined;
  useEffect(() => {
    const { drafts } = source;
    if (!mine || !drafts) return;
    const send = () =>
      drafts.sendAll().then((sent) => (sent ? client.invalidateQueries() : undefined));
    const opened = drafts.open(mine);
    if (off) return;
    void opened.then(send);
    // One whose answer got lost, or that came while the server was busy.
    const id = setInterval(() => {
      if (drafts.get().some((d) => !d.issues)) void send();
    }, 30_000);
    return () => clearInterval(id);
  }, [mine, off, source, client]);

  // Live updates (faz-15/04b): refetch what a change touches, everything after a gap.
  const bus = useMemo(() => createLiveBus(), []);
  const signedIn = status.kind === 'in';
  const withSignals = status.kind === 'in' && !!status.model.app.signals?.length;
  /** null: it could not be loaded. */
  const [signals, setSignals] = useState<SignalFeed | null>();
  useEffect(() => {
    if (!withSignals || !source.live) return;
    let on = true;
    const live = source.live.bind(source);
    void import('../model/signals.js')
      .then((m) => on && setSignals(m.createSignalFeed(live)))
      .catch(() => on && setSignals(null));
    return () => {
      on = false;
      setSignals(undefined);
    };
  }, [withSignals, source]);
  useEffect(() => {
    if (!signedIn || !source.live || (withSignals && signals === undefined)) return;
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
    const handlers: LiveHandlers = {
      change: (e) => {
        batch.push(e);
        bus.emit(e);
      },
      open: (again) => {
        if (!again) return;
        void client.invalidateQueries();
        // A server that was away may have come back as a newer one.
        lookNow();
      },
    };
    const stop = signals ? signals.start(handlers) : source.live(handlers);
    return () => {
      batch.stop();
      stop();
    };
  }, [signedIn, source, client, bus, withSignals, signals]);

  const { pathname, search } = useLocation();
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

  if (status.kind === 'set-up') {
    const signOut = async () => {
      await source.logout().catch(() => undefined);
      client.clear();
      setStatus({ kind: 'out' });
    };
    return (
      <SecondStepWall
        source={source}
        me={status.me}
        lang={prefs.lang}
        onDone={retry}
        onSignOut={() => void signOut()}
      />
    );
  }

  // An address from before the object got another name: an old email, a printed code.
  const [, was = ''] = pathname.split('/');
  const now = status.model.app.renamed?.[was];
  if (now) return <Navigate to={`/${now}${pathname.slice(was.length + 1)}${search}`} replace />;

  const langs = appLangs(status.model);
  const state: AppState = {
    model: model ?? status.model,
    ...(offline?.off ? { offline } : {}),
    ...(offline?.off && source.drafts && status.model.app.offline
      ? { drafting: status.model }
      : {}),
    source,
    me: status.me,
    demo: status.demo,
    ...(source.live ? { live: bus } : {}),
    ...(signals ? { signals } : {}),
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
        await source.drafts?.clear();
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

/** The password asked in between: the request that needed it goes on after it. */
function Confirming() {
  const { source } = useApp();
  const [done, setDone] = useState<(confirmed: boolean) => void>();
  const api = source.confirm;
  useEffect(() => {
    if (!api) return;
    // Two requests at the same time are one question.
    let asking: Promise<boolean> | undefined;
    api.ask = () =>
      (asking ??= new Promise<boolean>((resolve) => setDone(() => resolve)).finally(() => {
        asking = undefined;
      }));
    return () => {
      delete api.ask;
    };
  }, [api]);
  return api && done ? (
    <ConfirmDialog
      api={api}
      onDone={(confirmed) => {
        setDone(undefined);
        done(confirmed);
      }}
    />
  ) : null;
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
          <Route path="/admin/emails" element={<EmailsPage />} />
          <Route path="/admin/personal" element={<PersonalPage />} />
          <Route path="/admin/organisation" element={<OrganisationPage />} />
          <Route path="/admin/people" element={<PeoplePage />} />
          <Route path="/_account" element={<AccountPage />} />
          <Route path="/_work" element={<WorkPage />} />
          <Route path="/_drafts" element={<DraftsPage />} />
          <Route path="/_proposals" element={<ProposalsPage />} />
          <Route path="/studio/:kind/:name" element={<StudioPage />} />
          <Route path="/:object" element={<ObjectPage mode="list" />} />
          <Route path="/:object/views/:view" element={<ObjectPage mode="list" />} />
          <Route path="/:object/views/:view/:id" element={<ObjectPage mode="list" />} />
          <Route path="/:object/_repeats" element={<RepeatsPage />} />
          <Route path="/:object/_deleted" element={<TrashPage />} />
          <Route path="/:object/new" element={<ObjectPage mode="form" />} />
          <Route path="/:object/:id" element={<ObjectPage mode="form" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <Confirming />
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
