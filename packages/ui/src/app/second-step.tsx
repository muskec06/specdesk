// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The account page and the set-up of the second step (faz-26/01b). The secret and the recovery
 * codes are shown once and kept nowhere in the browser.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Navigate } from 'react-router';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { Input } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-account.js';
import type { Lang } from '../i18n.js';
import { accountView, stepError } from '../model/account.js';
import { qrPath } from '../model/qr.js';
import type { AppSource, Me, SecondStepSource } from '../model/source.js';
import { AuthPage } from './auth-page.js';
import { useApp } from './context.js';

const LABEL = 'flex flex-col gap-1 text-sm';

function PasswordField({
  lang,
  value,
  onChange,
}: {
  lang: Lang;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className={LABEL}>
      {t('account.password', lang)}
      <Input
        type="password"
        autoComplete="current-password"
        required
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function CodeField({
  label,
  value,
  onChange,
  focus = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  focus?: boolean;
}) {
  return (
    <label className={LABEL}>
      {label}
      <Input
        autoComplete="one-time-code"
        required
        autoFocus={focus}
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-48 font-mono tracking-widest"
      />
    </label>
  );
}

function RecoveryCodes({ codes, lang, app }: { codes: string[]; lang: Lang; app: string }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');
  const copy = async () => {
    await navigator.clipboard?.writeText(text);
    setCopied(true);
  };
  const file = `${app} — ${t('account.codesTitle', lang)}\n\n${text}\n`;
  return (
    <>
      <p className="text-sm">{t('account.codesText', lang)}</p>
      <ul
        aria-label={t('account.codesTitle', lang)}
        className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-sd-sm bg-surface-2 p-3 font-mono text-sm"
      >
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => void copy().catch(() => undefined)}>
          {t(copied ? 'account.copied' : 'account.copy', lang)}
        </Button>
        <Button asChild size="sm">
          <a
            href={`data:text/plain;charset=utf-8,${encodeURIComponent(file)}`}
            download="recovery-codes.txt"
          >
            {t('account.save', lang)}
          </a>
        </Button>
      </div>
    </>
  );
}

function Picture({ uri, lang }: { uri: string; lang: Lang }) {
  const qr = qrPath(uri);
  if (!qr) return null;
  // Dark on white in both themes: many cameras do not read it the other way round.
  return (
    <svg
      role="img"
      aria-label={t('account.picture', lang)}
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      shapeRendering="crispEdges"
      className="h-48 w-48 self-center rounded-sd-sm bg-white"
    >
      <path d={qr.path} fill="#000" />
    </svg>
  );
}

/** The three pages of the set-up: password, picture and first code, recovery codes. */
function useSetUp(api: SecondStepSource, lang: Lang, app: string, onDone: () => void) {
  const [password, setPassword] = useState('');
  const [begun, setBegun] = useState<{ secret: string; uri: string }>();
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[]>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (codes) return onDone();
    setBusy(true);
    setError(undefined);
    try {
      if (begun) setCodes(await api.confirm(code));
      else {
        setBegun(await api.begin(password));
        setPassword('');
      }
    } catch (x) {
      setError(stepError(x, lang));
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  let body: ReactNode;
  if (codes) body = <RecoveryCodes codes={codes} lang={lang} app={app} />;
  else if (begun)
    body = (
      <>
        <p className="text-sm">{t('account.scan', lang)}</p>
        <Picture uri={begun.uri} lang={lang} />
        <p className="text-sm text-muted">{t('account.byHand', lang)}</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 rounded-sd-sm bg-surface-2 px-2 py-1 text-sm break-words">
            {begun.secret.replace(/(.{4})(?=.)/g, '$1 ')}
          </code>
          <Button asChild size="sm">
            <a href={begun.uri}>{t('account.openApp', lang)}</a>
          </Button>
        </div>
        <CodeField label={t('account.code', lang)} value={code} onChange={setCode} />
      </>
    );
  else
    body = (
      <>
        <p className="text-sm text-muted">{t('account.stepText', lang)}</p>
        <PasswordField lang={lang} value={password} onChange={setPassword} />
      </>
    );
  return {
    submit: (e: FormEvent) => void submit(e),
    busy,
    /** The codes are there: closing the window must not lose them. */
    last: codes !== undefined,
    title: t(codes ? 'account.codesTitle' : 'account.step', lang),
    button: t(codes ? 'account.done' : begun ? 'account.confirm' : 'account.next', lang),
    body: (
      <>
        {body}
        {error ? <ErrorState lang={lang} lines={[error]} /> : null}
      </>
    ),
  };
}

/** Alone on the screen: the organisation asks for a second step the person has not set up. */
export function SecondStepWall({
  source,
  me,
  lang,
  onDone,
  onSignOut,
}: {
  source: AppSource;
  me: Me;
  lang: Lang;
  onDone: () => void;
  onSignOut: () => void;
}) {
  const s = useSetUp(source.secondStep!, lang, me.tenant?.name ?? '', onDone);
  return (
    <AuthPage source={source} lang={lang} title={s.title} onSubmit={s.submit}>
      {s.last ? null : <p className="text-sm">{t('account.required', lang)}</p>}
      {s.body}
      <Button type="submit" variant="primary" loading={s.busy}>
        {s.button}
      </Button>
      {s.last ? null : (
        <Button type="button" variant="ghost" onClick={onSignOut}>
          {t('action.signOut', lang)}
        </Button>
      )}
    </AuthPage>
  );
}

function SetUpDialog({
  api,
  lang,
  app,
  onClose,
}: {
  api: SecondStepSource;
  lang: Lang;
  app: string;
  onClose: () => void;
}) {
  const s = useSetUp(api, lang, app, onClose);
  return (
    <Dialog open onOpenChange={(o) => (o || s.last ? undefined : onClose())} title={s.title}>
      <form onSubmit={s.submit} className="flex flex-col gap-4">
        {s.body}
        <div className="flex justify-end gap-2">
          {s.last ? null : (
            <Button type="button" onClick={onClose}>
              {t('action.cancel', lang)}
            </Button>
          )}
          <Button type="submit" variant="primary" loading={s.busy}>
            {s.button}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Password and a code, to turn it off or to get new recovery codes. */
function ProveDialog({
  what,
  required,
  api,
  lang,
  app,
  onClose,
}: {
  what: 'off' | 'codes';
  required: boolean;
  api: SecondStepSource;
  lang: Lang;
  app: string;
  onClose: () => void;
}) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[]>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (codes) return onClose();
    setBusy(true);
    setError(undefined);
    try {
      if (what === 'codes') setCodes(await api.renewCodes(password, code));
      else {
        await api.turnOff(password, code);
        onClose();
      }
    } catch (x) {
      setError(stepError(x, lang));
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  const title = t(what === 'off' ? 'account.turnOff' : 'account.newCodes', lang);
  return (
    <Dialog
      open
      onOpenChange={(o) => (o || codes ? undefined : onClose())}
      title={codes ? t('account.codesTitle', lang) : title}
    >
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        {codes ? (
          <RecoveryCodes codes={codes} lang={lang} app={app} />
        ) : (
          <>
            <p className="text-sm text-muted">
              {t(
                what === 'codes'
                  ? 'account.newCodesText'
                  : required
                    ? 'account.turnOffRequired'
                    : 'account.turnOffText',
                lang,
              )}
            </p>
            <PasswordField lang={lang} value={password} onChange={setPassword} />
            <CodeField label={t('account.anyCode', lang)} value={code} onChange={setCode} />
          </>
        )}
        {error ? <ErrorState lang={lang} lines={[error]} /> : null}
        <div className="flex justify-end gap-2">
          {codes ? null : (
            <Button type="button" onClick={onClose}>
              {t('action.cancel', lang)}
            </Button>
          )}
          <Button type="submit" variant={what === 'off' ? 'danger' : 'primary'} loading={busy}>
            {codes ? t('account.done', lang) : title}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function AccountPage() {
  const { source, me, lang, reload } = useApp();
  const client = useQueryClient();
  const api = me.second_step ? source.secondStep : undefined;
  const [open, setOpen] = useState<'set-up' | 'off' | 'codes'>();
  const q = useQuery({
    queryKey: ['second-step'],
    queryFn: () => api!.state(),
    enabled: api !== undefined,
  });
  if (!api) return <Navigate to="/" replace />;
  if (q.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (q.isError)
    return (
      <ErrorState lang={lang} lines={[stepError(q.error, lang)]} onRetry={() => void q.refetch()} />
    );
  const vm = accountView(me.user, q.data, lang);
  const close = () => {
    setOpen(undefined);
    void client.invalidateQueries({ queryKey: ['second-step'] });
    // Turned off although it is asked for: the set-up comes at once.
    reload();
  };
  const app = me.tenant?.name ?? '';
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">{vm.title}</h1>
        <p className="text-sm text-muted">{vm.person}</p>
      </div>
      <section
        aria-label={vm.step.title}
        className="flex flex-col gap-3 rounded-sd-sm border border-border bg-surface p-4"
      >
        <h2 className="font-semibold">{vm.step.title}</h2>
        <p className="text-sm text-muted">{t('account.stepText', lang)}</p>
        <p className="text-sm">
          <span className={q.data.on ? 'font-medium text-success' : 'font-medium'}>
            {vm.step.state}
          </span>
          {vm.step.codes ? <span className="text-muted"> · {vm.step.codes}</span> : null}
        </p>
        {vm.step.note ? <p className="text-sm">{vm.step.note}</p> : null}
        <div className="flex flex-wrap gap-2">
          {q.data.on ? (
            <>
              <Button onClick={() => setOpen('codes')}>{t('account.newCodes', lang)}</Button>
              <Button onClick={() => setOpen('off')}>{t('account.turnOff', lang)}</Button>
            </>
          ) : q.data.available ? (
            <Button variant="primary" onClick={() => setOpen('set-up')}>
              {t('account.setUp', lang)}
            </Button>
          ) : null}
        </div>
      </section>
      {open === 'set-up' ? <SetUpDialog api={api} lang={lang} app={app} onClose={close} /> : null}
      {open === 'off' || open === 'codes' ? (
        <ProveDialog
          what={open}
          required={q.data.required === true}
          api={api}
          lang={lang}
          app={app}
          onClose={close}
        />
      ) : null}
    </section>
  );
}
