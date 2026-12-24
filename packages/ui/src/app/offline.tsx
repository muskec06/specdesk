// SPDX-License-Identifier: AGPL-3.0-or-later
import { useZone } from './zone.js';
import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router';
import { Button } from '../components/button.js';
import { t, type Lang } from '../i18n.js';
import type { Draft } from '../model/drafts.js';
import type { OfflineState } from '../model/keeping.js';
import type { AppSource } from '../model/source.js';
import { useApp } from './context.js';

/** Seconds between quiet tries while the server does not answer. */
const TRY_EVERY = 10;

/** Shown in place of the app when the server cannot be reached at the start (faz-18/04). */
export function OfflinePage({ lang, onRetry }: { lang: Lang; onRetry: () => void }) {
  // Listens from the moment the page shows: an event just after it is not missed.
  useLayoutEffect(() => {
    const id = setInterval(onRetry, TRY_EVERY * 1000);
    globalThis.addEventListener('online', onRetry);
    return () => {
      clearInterval(id);
      globalThis.removeEventListener('online', onRetry);
    };
  }, [onRetry]);
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-bg p-6 text-center text-text">
      <h1 className="text-xl font-semibold">{t('offline.title', lang)}</h1>
      <p className="max-w-sm text-sm text-muted">{t('offline.hint', lang)}</p>
      <Button variant="primary" onClick={onRetry}>
        {t('action.retry', lang)}
      </Button>
    </main>
  );
}

const never = () => () => undefined;

export function useOffline(source: AppSource): OfflineState | undefined {
  const o = source.offline;
  return useSyncExternalStore(o?.subscribe ?? never, () => o?.get());
}

const NONE: Draft[] = [];

/** The user's records that wait for a network (faz-24/04). */
export function useDrafts(source: AppSource): Draft[] {
  const d = source.drafts;
  return useSyncExternalStore(d?.subscribe ?? never, () => d?.get() ?? NONE);
}

/** While kept answers are shown: how old they are, and that nothing is saved (faz-18/05). */
export function OfflineBanner() {
  const { offline, drafting, source, lang } = useApp();
  const zone = useZone();
  const { pathname, search } = useLocation();
  useEffect(() => source.offline?.screen(), [source, pathname, search]);
  if (!offline) return null;
  const at =
    offline.asOf === undefined
      ? undefined
      : new Intl.DateTimeFormat(lang, {
          dateStyle: 'medium',
          timeStyle: 'short',
          ...(zone ? { timeZone: zone } : {}),
        }).format(offline.asOf);
  return (
    <p role="status" className="bg-warning-soft px-3 py-1.5 text-center text-sm text-warning">
      {at ? t('offline.asOf', lang, { at }) : t('offline.now', lang)}{' '}
      {t(drafting ? 'offline.drafts' : 'offline.noSave', lang)}
      {offline.missed ? ` ${t('offline.missed', lang)}` : null}
    </p>
  );
}
