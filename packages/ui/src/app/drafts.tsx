// SPDX-License-Identifier: AGPL-3.0-or-later
/** `/_drafts` (faz-24/04): new records on this device that the server does not have yet. */
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/button.js';
import { ErrorState } from '../components/feedback.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-more.js';
import { draftsView } from '../model/drafts.js';
import { sayProblems } from '../model/say-error.js';
import { SourceError } from '../model/source.js';
import { useApp } from './context.js';
import { useDrafts } from './offline.js';

export function DraftsPage() {
  const { source, model, lang, offline } = useApp();
  const client = useQueryClient();
  const drafts = useDrafts(source);
  const vm = draftsView(model, drafts, { lang, offline: !!offline });
  const [busy, setBusy] = useState<string>();
  const [dropping, setDropping] = useState<string>();
  const [error, setError] = useState<string[]>();
  const run = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id);
    setError(undefined);
    try {
      await work();
      await client.invalidateQueries();
    } catch (e) {
      // A refusal stands at the draft itself.
      const here = e instanceof SourceError && !e.unreachable && e.status < 500 && e.status !== 429;
      if (!here) setError(sayProblems(e, lang, model.objects));
    } finally {
      setBusy(undefined);
      setDropping(undefined);
    }
  };
  return (
    <section className="flex max-w-3xl flex-col gap-3">
      <header>
        <h1 className="text-xl font-semibold">{vm.title}</h1>
        <p className="text-sm text-muted">{vm.rows.length ? vm.note : vm.empty}</p>
      </header>
      {error ? <ErrorState lang={lang} lines={error} /> : null}
      {vm.rows.length ? (
        <ul className="divide-y divide-border sd-card">
          {vm.rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-pad text-sm">
              <div className="flex min-w-48 flex-1 flex-col gap-1">
                <Link to={r.href} className="font-medium break-words text-accent hover:underline">
                  {r.title}
                </Link>
                <span className="text-xs text-muted">{r.at}</span>
                {r.problems.map((p) => (
                  <span key={p} className="text-xs text-danger">
                    {p}
                  </span>
                ))}
              </div>
              <div className="ml-auto flex gap-2">
                {offline ? null : (
                  <Button
                    size="sm"
                    loading={busy === r.id}
                    disabled={busy !== undefined}
                    onClick={() => void run(r.id, () => source.drafts!.send(r.id))}
                  >
                    {t('drafts.send', lang)}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="danger-quiet"
                  disabled={busy !== undefined}
                  onClick={() => setDropping(r.id)}
                >
                  {t('drafts.drop', lang)}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <Dialog
        open={dropping !== undefined}
        onOpenChange={(open) => (open ? undefined : setDropping(undefined))}
        title={t('drafts.dropTitle', lang)}
        description={t('drafts.dropText', lang)}
        footer={
          <>
            <Button onClick={() => setDropping(undefined)}>{t('action.cancel', lang)}</Button>
            <Button
              variant="danger"
              onClick={() => void run(dropping!, () => source.drafts!.drop(dropping!))}
            >
              {t('drafts.drop', lang)}
            </Button>
          </>
        }
      />
    </section>
  );
}
