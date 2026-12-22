// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect } from 'react';
import { Button } from '../components/button.js';
import { t, type Lang } from '../i18n.js';

/** Seconds between quiet tries while the server does not answer. */
const TRY_EVERY = 10;

/** Shown in place of the app when the server cannot be reached at the start (faz-18/04). */
export function OfflinePage({ lang, onRetry }: { lang: Lang; onRetry: () => void }) {
  useEffect(() => {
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
