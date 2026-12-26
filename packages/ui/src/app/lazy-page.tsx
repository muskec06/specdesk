// SPDX-License-Identifier: AGPL-3.0-or-later
import { Suspense, lazy, useContext, useLayoutEffect, useState, type ComponentType } from 'react';
import { ErrorState, LoadingRows, Spinner } from '../components/feedback.js';
import { t } from '../i18n.js';
import { AppContext, loadPrefs } from './context.js';

/** The app's language; the browser's before sign-in. */
const useLang = () => useContext(AppContext)?.lang ?? loadPrefs().lang;

/** Shown when a page's script did not load, e.g. the server was updated under an open tab. */
function NotLoaded() {
  const lang = useLang();
  return <ErrorState lang={lang} onRetry={() => globalThis.location.reload()} />;
}

/** What stands in the place meanwhile: a ring, the outline of a screen, a ring in the middle of
 * the window, nothing. */
type Wait = 'ring' | 'rows' | 'window' | 'nothing';

let waiting = 0;
/** Whether a part's place still waits: React also holds back what has come, for a moment. */
export const partsComing = (): boolean => waiting > 0;

function Waiting({ wait }: { wait: Wait }) {
  const lang = useLang();
  useLayoutEffect(() => {
    waiting++;
    return () => void waiting--;
  }, []);
  if (wait === 'nothing') return null;
  if (wait === 'rows') return <LoadingRows label={t('state.loading', lang)} />;
  const ring = <Spinner label={t('state.loading', lang)} />;
  return wait === 'ring' ? (
    ring
  ) : (
    <div className="flex min-h-screen items-center justify-center">{ring}</div>
  );
}

export type LazyPage<P extends object> = ComponentType<P> & {
  /** Fetches the part before it is asked for; opened after that it is there at once. */
  ahead: () => Promise<void>;
};

/** A part that not every start needs, loaded when it is first opened (bundle budget, D-128). */
export function lazyPage<P extends object = object>(
  load: () => Promise<ComponentType<P>>,
  wait: Wait = 'ring',
): LazyPage<P> {
  let there: ComponentType<P> | undefined;
  let coming: Promise<ComponentType<P>> | undefined;
  const get = () => {
    if (coming) return coming;
    return (coming = load().then(
      (C) => (there = C),
      (e: unknown) => {
        coming = undefined; // the next one who asks tries again
        throw e;
      },
    ));
  };
  const Page = lazy<ComponentType<object>>(() =>
    get().then(
      (C) => ({ default: C as ComponentType<object> }),
      () => ({ default: NotLoaded }),
    ),
  );
  function LazyPage(props: P) {
    // One that is there already is drawn at once, without a ring for one frame. Fixed for the
    // life of the place: a change of the component would begin its state anew.
    const [Ready] = useState(() => there);
    if (Ready) return <Ready {...props} />;
    return (
      <Suspense fallback={<Waiting wait={wait} />}>
        <Page {...props} />
      </Suspense>
    );
  }
  return Object.assign(LazyPage, {
    ahead: () =>
      get().then(
        () => undefined,
        () => undefined,
      ),
  });
}
