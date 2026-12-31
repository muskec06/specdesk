// SPDX-License-Identifier: AGPL-3.0-or-later
/** Everything of the organisation as one file (faz-26/05b), on the organisation screen. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '../components/button.js';
import { ErrorState } from '../components/feedback.js';
import { Input } from '../components/fields.js';
import { t } from '../i18n-account.js';
import { stepError, when } from '../model/account.js';
import type { TakeOutSource } from '../model/source-people.js';
import { useApp } from './context.js';

const KEY = ['take-out'];

export const sizeText = (bytes: number, lang: string): string => {
  const [n, unit] =
    bytes < 1e6 ? [bytes / 1e3, 'KB'] : bytes < 1e9 ? [bytes / 1e6, 'MB'] : [bytes / 1e9, 'GB'];
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n)} ${unit}`;
};

export function TakeOut({ api }: { api: TakeOutSource }) {
  const { lang, model } = useApp();
  const client = useQueryClient();
  const q = useQuery({
    queryKey: KEY,
    queryFn: () => api.state(),
    retry: false,
    refetchInterval: (x) => (x.state.data?.file?.status === 'running' ? 3000 : false),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  // A server without it (demo mode) has no such address.
  if (!q.data) return null;
  const { asks, file } = q.data;
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await f();
    } catch (e) {
      setError(stepError(e, lang));
    } finally {
      setBusy(false);
      void client.invalidateQueries({ queryKey: KEY });
    }
  };
  const fetchIt = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const link = await api.link(file!.id, {
        ...(asks.password ? { password } : {}),
        ...(asks.code ? { code: code.trim() } : {}),
      });
      setPassword('');
      setCode('');
      const a = document.createElement('a');
      a.href = link;
      a.download = '';
      a.click();
    });
  };
  return (
    <section aria-label={t('takeOut.title', lang)} className="sd-card flex flex-col gap-3 p-4">
      <h2 className="text-sm font-medium">{t('takeOut.title', lang)}</h2>
      <p className="text-sm text-muted">{t('takeOut.text', lang)}</p>
      {error ? <ErrorState lang={lang} lines={[error]} /> : null}
      <div role="status" className="text-sm">
        {file?.status === 'running' ? t('takeOut.running', lang) : null}
        {file?.status === 'failed' ? t('takeOut.failed', lang) : null}
        {file?.status === 'ready' ? (
          <>
            <p className="font-medium">
              {t('takeOut.ready', lang, { size: sizeText(file.bytes ?? 0, lang) })}
            </p>
            <p className="text-muted">
              {t('takeOut.until', lang, {
                when: when(file.expires_at!, model.app.timezone),
              })}
            </p>
            {file.missing ? (
              <p className="text-warning">{t('takeOut.missing', lang, { n: file.missing })}</p>
            ) : null}
          </>
        ) : null}
      </div>
      {file?.status === 'ready' ? (
        <form onSubmit={fetchIt} className="flex flex-wrap items-end gap-3">
          {asks.password ? (
            <label className="flex flex-col gap-1 text-sm">
              {t('account.password', lang)}
              <Input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          ) : null}
          {asks.code ? (
            <label className="flex flex-col gap-1 text-sm">
              {t('account.anyCode', lang)}
              <Input
                autoComplete="one-time-code"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          ) : null}
          <Button type="submit" variant="primary" loading={busy}>
            {t('takeOut.fetch', lang)}
          </Button>
          <Button disabled={busy} onClick={() => void run(() => api.remove(file.id))}>
            {t('takeOut.remove', lang)}
          </Button>
        </form>
      ) : (
        <Button
          className="self-start"
          disabled={busy}
          onClick={() =>
            void run(() => (file?.status === 'running' ? api.remove(file.id) : api.ask()))
          }
        >
          {t(file?.status === 'running' ? 'takeOut.stop' : 'takeOut.ask', lang)}
        </Button>
      )}
    </section>
  );
}
