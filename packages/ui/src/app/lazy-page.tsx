// SPDX-License-Identifier: AGPL-3.0-or-later
import { Suspense, lazy, type ComponentType } from 'react';
import { ErrorState, Spinner } from '../components/feedback.js';
import { t } from '../i18n.js';
import { useApp } from './context.js';

/** Shown when a page's script did not load, e.g. the server was updated under an open tab. */
function NotLoaded() {
  const { lang } = useApp();
  return <ErrorState lang={lang} onRetry={() => globalThis.location.reload()} />;
}

/** A page outside the daily work, loaded when it is first opened (bundle budget, D-128). */
export function lazyPage(load: () => Promise<ComponentType>): ComponentType {
  const Page = lazy<ComponentType>(() =>
    load().then(
      (C) => ({ default: C }),
      () => ({ default: NotLoaded }),
    ),
  );
  return function LazyPage() {
    const { lang } = useApp();
    return (
      <Suspense fallback={<Spinner label={t('state.loading', lang)} />}>
        <Page />
      </Suspense>
    );
  };
}
