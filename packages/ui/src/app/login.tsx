// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../components/button.js';
import { ErrorState } from '../components/feedback.js';
import { Input } from '../components/fields.js';
import { t, type Lang } from '../i18n.js';
import { roleLabel } from '../model/role-label.js';
import { SourceError, type AppSource, type DemoInfo, type Session } from '../model/source.js';
import { AuthPage, useBrand } from './auth-page.js';

/** Tenants offered by an AU003 message: `choose a tenant: <id> (<name>), …` (our server's format). */
export function tenantChoices(message: string): { id: string; name: string }[] {
  return [...message.matchAll(/([0-9a-f-]{36}) \(([^)]*)\)/g)].map((m) => ({
    id: m[1]!,
    name: m[2]!,
  }));
}

/** Message of a failed provider sign-in (`?sso_error=` from the server, faz-13/01). */
export function ssoError(search: string, lang: Lang): string | undefined {
  const code = new URLSearchParams(search).get('sso_error');
  if (!code) return undefined;
  return t(code === 'AU010' ? 'login.ssoUnknown' : 'login.ssoFailed', lang);
}

/** The current path without `sso_error`, where provider sign-in comes back to. */
function here(): string {
  const loc = globalThis.location;
  if (!loc) return '/';
  const q = new URLSearchParams(loc.search);
  q.delete('sso_error');
  return loc.pathname + (q.size ? `?${q}` : '');
}

export interface LoginPageProps {
  source: AppSource;
  lang: Lang;
  notice?: string;
  /** Filled in, e.g. after choosing a password. */
  email?: string;
  onSignedIn: (s: Session) => void;
}

export function LoginPage({ source, lang, notice, email: known, onSignedIn }: LoginPageProps) {
  const [email, setEmail] = useState(known ?? '');
  const [password, setPassword] = useState('');
  const [tenant, setTenant] = useState('');
  const [tenants, setTenants] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string[]>(() => {
    const m = ssoError(globalThis.location?.search ?? '', lang);
    return m ? [m] : [];
  });
  /** The password was right and the account has a second step (faz-26/01b). */
  const [asking, setAsking] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState<DemoInfo | null>(null);
  const brand = useBrand(source);
  /** "Forgot password?": the form asks for the email only, then says what happens next. */
  const [forgot, setForgot] = useState<'ask' | 'sent'>();

  useEffect(() => {
    let live = true;
    source
      .demo?.()
      .then((d) => live && setDemo(d))
      .catch(() => undefined);
    // The error is shown once; a reload should not repeat it.
    const loc = globalThis.location;
    if (loc?.search.includes('sso_error='))
      globalThis.history?.replaceState(null, '', here() + loc.hash);
    return () => {
      live = false;
    };
  }, [source]);
  const sso = brand?.sso && source.ssoUrl ? brand.sso : undefined;
  const passwords = brand?.password !== false;

  async function demoSignIn(role: string): Promise<void> {
    setBusy(true);
    setError([]);
    try {
      onSignedIn(await source.demoLogin!(role));
    } catch (x) {
      setError(x instanceof SourceError ? x.issues.map((i) => i.message) : [String(x)]);
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setError([]);
    try {
      const at = tenant || undefined;
      onSignedIn(
        await (asking
          ? source.login(email, password, at, code)
          : source.login(email, password, at)),
      );
    } catch (x) {
      if (x instanceof SourceError) {
        const first = x.issues[0];
        if (first?.code === 'AU015') {
          setCode('');
          return setAsking(true);
        }
        if (asking && first?.code === 'AU016') {
          setCode('');
          return setError([t('login.wrongCode', lang)]);
        }
        const choice = x.issues.find((i) => i.code === 'AU003');
        const options = choice ? tenantChoices(choice.message) : [];
        if (options.length) {
          setTenants(options);
          setTenant(options[0]!.id);
        } else setError(x.issues.map((i) => i.message));
      } else setError([String(x)]);
    } finally {
      setBusy(false);
    }
  }

  async function sendLink(e: FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setError([]);
    try {
      await source.forgotPassword!(email);
      setForgot('sent');
    } catch (x) {
      const late = x instanceof SourceError && x.issues.some((i) => i.code === 'AU004');
      setError([late ? t('people.error.AU004', lang) : x instanceof Error ? x.message : String(x)]);
    } finally {
      setBusy(false);
    }
  }
  const emailField = (
    <label className="flex flex-col gap-1 text-sm">
      {t('login.email', lang)}
      <Input
        type="email"
        autoComplete="username"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
    </label>
  );

  if (forgot)
    return (
      <AuthPage
        source={source}
        lang={lang}
        brand={brand}
        title={t('forgot.title', lang)}
        onSubmit={(e) => void sendLink(e)}
      >
        {forgot === 'sent' ? (
          <p role="status" className="text-sm">
            {t('forgot.sent', lang, { email })}
          </p>
        ) : (
          <>
            <p className="text-sm text-muted">{t('forgot.text', lang)}</p>
            {emailField}
            {error.length ? <ErrorState lang={lang} lines={error} /> : null}
            <Button type="submit" variant="primary" loading={busy}>
              {t('forgot.send', lang)}
            </Button>
          </>
        )}
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setError([]);
            setForgot(undefined);
          }}
        >
          {t('password.toSignIn', lang)}
        </Button>
      </AuthPage>
    );

  if (asking)
    return (
      <AuthPage
        source={source}
        lang={lang}
        brand={brand}
        title={t('login.title', lang)}
        onSubmit={(e) => void submit(e)}
      >
        <p className="text-sm text-muted">{email}</p>
        <label className="flex flex-col gap-1 text-sm">
          {t('login.code', lang)}
          <Input
            autoComplete="one-time-code"
            required
            autoFocus
            spellCheck={false}
            aria-describedby="code-hint"
            className="font-mono tracking-widest"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        <p id="code-hint" className="-mt-2 text-xs text-muted">
          {t('login.codeHint', lang)}
        </p>
        {error.length ? <ErrorState lang={lang} lines={error} /> : null}
        <Button type="submit" variant="primary" loading={busy}>
          {t('action.signIn', lang)}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setError([]);
            setAsking(false);
            setPassword('');
          }}
        >
          {t('login.otherAccount', lang)}
        </Button>
      </AuthPage>
    );

  return (
    <AuthPage
      source={source}
      lang={lang}
      brand={brand}
      title={t('login.title', lang)}
      onSubmit={(e) => void submit(e)}
    >
      {notice ? <p className="text-sm text-muted">{notice}</p> : null}
      {demo?.roles.length ? (
        <section aria-labelledby="demo-title" className="flex flex-col gap-2">
          <h2 id="demo-title" className="text-sm font-medium">
            {t('login.demo', lang)}
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {demo.roles.map((r) => (
              <Button
                key={r}
                type="button"
                variant="secondary"
                icon="user"
                className="justify-start"
                disabled={busy}
                onClick={() => void demoSignIn(r)}
              >
                {roleLabel(r)}
              </Button>
            ))}
          </div>
          <p className="mt-2 border-t border-border pt-3 text-xs text-muted">
            {t('login.or', lang)}
          </p>
        </section>
      ) : null}
      {sso ? (
        <section className="flex flex-col gap-2">
          <Button asChild variant="primary">
            <a href={source.ssoUrl!(here())}>{t('login.sso', lang, { name: sso.name })}</a>
          </Button>
          {passwords ? <p className="text-xs text-muted">{t('login.ssoOr', lang)}</p> : null}
        </section>
      ) : null}
      {passwords ? (
        <>
          {emailField}
          <label className="flex flex-col gap-1 text-sm">
            {t('login.password', lang)}
            <Input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {tenants.length ? (
            <label className="flex flex-col gap-1 text-sm">
              {t('login.tenant', lang)}
              <select
                className="h-row rounded-sd-sm border border-border bg-surface px-pad"
                value={tenant}
                onChange={(e) => setTenant(e.target.value)}
              >
                {tenants.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </>
      ) : null}
      {error.length ? <ErrorState lang={lang} lines={error} /> : null}
      {passwords ? (
        <Button type="submit" variant={sso ? 'secondary' : 'primary'} loading={busy}>
          {t('action.signIn', lang)}
        </Button>
      ) : null}
      {passwords && brand?.forgot && source.forgotPassword ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setError([]);
            setForgot('ask');
          }}
        >
          {t('login.forgot', lang)}
        </Button>
      ) : null}
    </AuthPage>
  );
}
