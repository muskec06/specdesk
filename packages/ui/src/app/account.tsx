// SPDX-License-Identifier: AGPL-3.0-or-later
/** The signed-in person's own account (faz-26/02): second step, password, sessions, sign-ins. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Navigate } from 'react-router';
import { Button } from '../components/button.js';
import { Badge, ErrorState, Spinner } from '../components/feedback.js';
import { Input } from '../components/fields.js';
import { t } from '../i18n-account.js';
import { accountView, stepError, type AccountViewModel } from '../model/account.js';
import type { AccountSource } from '../model/source-people.js';
import { EventList } from './account-events.js';
import { useApp } from './context.js';
import { useZone } from './zone.js';
import { PasswordField, SecondStepCard } from './second-step.js';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-sd-sm border border-border bg-surface p-4"
    >
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function PasswordCard({ api }: { api: AccountSource }) {
  const { lang } = useApp();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api.changePassword(old, next);
      setOpen(false);
      setDone(true);
      setOld('');
      setNext('');
      void client.invalidateQueries({ queryKey: ['account'] });
    } catch (x) {
      setError(stepError(x, lang));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t('login.password', lang)}>
      {open ? (
        <form onSubmit={(e) => void submit(e)} className="flex max-w-sm flex-col gap-3">
          <PasswordField lang={lang} value={old} onChange={setOld} />
          <label className="flex flex-col gap-1 text-sm">
            {t('account.newPassword', lang)}
            <Input
              type="password"
              autoComplete="new-password"
              required
              aria-describedby="new-password-hint"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </label>
          <p id="new-password-hint" className="-mt-1 text-xs text-muted">
            {t('password.hint', lang, { n: 10 })}
          </p>
          {error ? <ErrorState lang={lang} lines={[error]} /> : null}
          <div className="flex gap-2">
            <Button type="submit" variant="primary" loading={busy}>
              {t('account.changePassword', lang)}
            </Button>
            <Button type="button" onClick={() => setOpen(false)}>
              {t('action.cancel', lang)}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p role={done ? 'status' : undefined} className="text-sm text-muted">
            {t(done ? 'account.passwordChanged' : 'account.passwordText', lang)}
          </p>
          <div>
            <Button
              onClick={() => {
                setDone(false);
                setOpen(true);
              }}
            >
              {t('account.changePassword', lang)}
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

function SessionsCard({ api, vm }: { api: AccountSource; vm: AccountViewModel }) {
  const { lang } = useApp();
  const client = useQueryClient();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const run = async (key: string, f: () => Promise<void>) => {
    setBusy(key);
    setError(undefined);
    try {
      await f();
    } catch (e) {
      setError(stepError(e, lang));
    } finally {
      setBusy(undefined);
      void client.invalidateQueries({ queryKey: ['account'] });
    }
  };
  return (
    <Card title={t('account.sessions', lang)}>
      <ul className="flex flex-col divide-y divide-border text-sm">
        {vm.sessions.map((s) => (
          <li key={s.id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {s.device} {s.current ? <Badge tone="success">{s.current}</Badge> : null}
              </p>
              <p className="text-xs text-muted">{s.text}</p>
            </div>
            {s.current ? null : (
              <Button
                size="sm"
                loading={busy === s.id}
                aria-label={t('account.endOf', lang, { device: s.device })}
                onClick={() => void run(s.id, () => api.endSession(s.id))}
              >
                {t('account.end', lang)}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {error ? <ErrorState lang={lang} lines={[error]} /> : null}
      {vm.sessions.length > 1 ? (
        <div>
          <Button loading={busy === 'all'} onClick={() => void run('all', api.endOthers)}>
            {t('account.endOthers', lang)}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

export function AccountPage() {
  const { source, me, lang } = useApp();
  const zone = useZone();
  const api = me.account ? source.account : undefined;
  const q = useQuery({
    queryKey: ['account'],
    queryFn: () => api!.get(),
    enabled: api !== undefined,
  });
  if (!api) return <Navigate to="/" replace />;
  if (q.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (q.isError)
    return (
      <ErrorState lang={lang} lines={[stepError(q.error, lang)]} onRetry={() => void q.refetch()} />
    );
  const vm = accountView(me.user, q.data, undefined, { lang, zone });
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">{vm.title}</h1>
        <p className="text-sm text-muted">{vm.person}</p>
      </div>
      {vm.password ? <PasswordCard api={api} /> : null}
      {me.second_step && source.secondStep ? <SecondStepCard api={source.secondStep} /> : null}
      <SessionsCard api={api} vm={vm} />
      <Card title={t('account.events', lang)}>
        <p className="text-sm text-muted">{t('account.eventsText', lang)}</p>
        <EventList rows={vm.events} />
      </Card>
    </section>
  );
}
