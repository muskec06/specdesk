// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Integrations screen (faz-11/03b): admins see each outside system with its roles,
 * limits and use, issue a new key (shown once) or revoke it. Never shows a stored secret.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate } from 'react-router';
import { Button } from '../components/button.js';
import { Badge, EmptyState, ErrorState, Spinner } from '../components/feedback.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-more.js';
import { integrationsView } from '../model/integrations.js';
import { SourceError } from '../model/source.js';
import { useApp } from './context.js';

const message = (e: unknown): string =>
  e instanceof SourceError ? (e.issues[0]?.message ?? e.message) : String(e);

export function IntegrationsPage() {
  const { source, me, lang } = useApp();
  const client = useQueryClient();
  const [fresh, setFresh] = useState<{ name: string; token: string }>();
  const [revoking, setRevoking] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const q = useQuery({
    queryKey: ['integrations'],
    queryFn: () => source.integrations!(),
    enabled: Boolean(me.admin && source.integrations),
  });
  if (!me.admin || !source.integrations) return <Navigate to="/" replace />;
  if (q.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (q.isError)
    return <ErrorState lang={lang} lines={[message(q.error)]} onRetry={() => void q.refetch()} />;
  const vm = integrationsView(q.data, lang);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await f();
      await client.invalidateQueries({ queryKey: ['integrations'] });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const rotate = (name: string) =>
    run(async () => {
      const k = await source.rotateIntegration!(name);
      setFresh({ name, token: k.token });
    });
  const revoke = (name: string) =>
    run(async () => {
      await source.revokeIntegration!(name);
      setRevoking(undefined);
      if (fresh?.name === name) setFresh(undefined);
    });

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{vm.title}</h1>
      {error ? <ErrorState lang={lang} lines={[error]} /> : null}
      {fresh ? (
        <div
          role="status"
          className="rounded-sd-sm border border-accent bg-accent-soft p-3 text-sm"
        >
          <p>{t('integrations.newKey', lang, { name: fresh.name })}</p>
          <div className="mt-2 flex items-center gap-2">
            <code className="break-all rounded-sd-sm bg-surface px-2 py-1" aria-label="api key">
              {fresh.token}
            </code>
            <Button size="sm" onClick={() => void navigator.clipboard?.writeText(fresh.token)}>
              {t('integrations.copy', lang)}
            </Button>
          </div>
        </div>
      ) : null}
      {!vm.rows.length ? (
        <EmptyState lang={lang} title={vm.empty} />
      ) : (
        <div className="relative overflow-x-auto rounded-sd-sm border border-border">
          <table className="w-full border-collapse text-sm" aria-label={vm.title}>
            <thead className="bg-surface-2 text-left text-xs text-muted">
              <tr>
                {vm.columns.map((c, i) => (
                  <th key={c} className={i === 5 ? 'px-pad py-1 text-right' : 'px-pad py-1'}>
                    {c}
                  </th>
                ))}
                <th className="px-pad py-1">
                  <span className="sr-only">actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {vm.rows.map((r) => (
                <tr key={r.name} className="border-t border-border">
                  <td className="px-pad py-1.5 font-medium">{r.name}</td>
                  <td className="px-pad py-1.5">{r.roles}</td>
                  <td className="px-pad py-1.5">{r.objects}</td>
                  <td className="px-pad py-1.5">{r.rate}</td>
                  <td className="px-pad py-1.5">{r.lastUsed}</td>
                  <td className="px-pad py-1.5 text-right tabular-nums">{r.uses}</td>
                  <td className="px-pad py-1.5">
                    <Badge tone={r.active ? 'success' : 'neutral'}>{r.status}</Badge>
                  </td>
                  <td className="flex justify-end gap-2 px-pad py-1.5">
                    <Button size="sm" disabled={busy} onClick={() => void rotate(r.name)}>
                      {t('integrations.rotate', lang)}
                    </Button>
                    {r.active ? (
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={busy}
                        onClick={() => setRevoking(r.name)}
                      >
                        {t('integrations.revoke', lang)}
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog
        open={revoking !== undefined}
        onOpenChange={(o) => {
          if (!o) setRevoking(undefined);
        }}
        title={t('integrations.revokeTitle', lang, { name: revoking ?? '' })}
        description={t('integrations.revokeText', lang)}
        footer={
          <>
            <Button onClick={() => setRevoking(undefined)}>{t('action.cancel', lang)}</Button>
            <Button variant="danger" loading={busy} onClick={() => void revoke(revoking!)}>
              {t('integrations.revoke', lang)}
            </Button>
          </>
        }
      />
    </section>
  );
}
