// SPDX-License-Identifier: AGPL-3.0-or-later
import { Suspense, lazy, useContext, type ComponentType } from 'react';
import { ErrorState, Spinner } from '../components/feedback.js';
import { t } from '../i18n.js';
import { AppContext, loadPrefs } from './context.js';

/** The app's language; the browser's before sign-in. */
const useLang = () => useContext(AppContext)?.lang ?? loadPrefs().lang;

/** Shown when a page's script did not load, e.g. the server was updated under an open tab. */
function NotLoaded() {
  const lang = useLang();
  return <ErrorState lang={lang} onRetry={() => globalThis.location.reload()} />;
}

/** A page outside the daily work, loaded when it is first opened (bundle budget, D-128). */
export function lazyPage<P extends object = object>(
  load: () => Promise<ComponentType<P>>,
): ComponentType<P> {
  const Page = lazy<ComponentType<object>>(() =>
    load().then(
      (C) => ({ default: C as ComponentType<object> }),
      () => ({ default: NotLoaded }),
    ),
  );
  return function LazyPage(props: P) {
    const lang = useLang();
    return (
      <Suspense fallback={<Spinner label={t('state.loading', lang)} />}>
        <Page {...props} />
      </Suspense>
    );
  };
}
