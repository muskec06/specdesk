// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../components/button.js';
import { ErrorState } from '../components/feedback.js';
import { Input } from '../components/fields.js';
import { label, t, type Lang } from '../i18n.js';
import { useAppTheme } from './theme.js';
import {
  SourceError,
  type AppSource,
  type Brand,
  type DemoInfo,
  type Session,
} from '../model/source.js';

/** `purchase_manager` → `Purchase manager`. */
export const roleLabel = (role: string): string => {
  const s = role.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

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
  onSignedIn: (s: Session) => void;
}

export function LoginPage({ source, lang, notice, onSignedIn }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tenant, setTenant] = useState('');
  const [tenants, setTenants] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string[]>(() => {
    const m = ssoError(globalThis.location?.search ?? '', lang);
    return m ? [m] : [];
  });
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState<DemoInfo | null>(null);
  const [brand, setBrand] = useState<Brand | null>(null);
  useAppTheme(brand?.theme);

  useEffect(() => {
    let live = true;
    source
      .demo?.()
      .then((d) => live && setDemo(d))
      .catch(() => undefined);
    source
      .brand?.()
      .then((b) => live && setBrand(b))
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
      onSignedIn(await source.login(email, password, tenant || undefined));
    } catch (x) {
      if (x instanceof SourceError) {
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

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg p-4">
      <form
        onSubmit={(e) => void submit(e)}
        className="flex w-full max-w-sm flex-col gap-4 rounded-sd border border-border bg-surface p-6 shadow-sm"
        aria-labelledby="login-title"
      >
        {brand ? (
          <div className="flex items-center gap-2">
            {brand.theme?.logo && source.assetUrl ? (
              <img
                src={source.assetUrl(brand.theme.logo)}
                alt=""
                className="h-8 w-auto max-w-32 object-contain"
              />
            ) : null}
            <p className="font-semibold">{label(brand.label, lang)}</p>
          </div>
        ) : null}
        <h1 id="login-title" className="text-lg font-semibold">
          {t('login.title', lang)}
        </h1>
        {notice ? <p className="text-sm text-muted">{notice}</p> : null}
        {demo?.roles.length ? (
          <section aria-labelledby="demo-title" className="flex flex-col gap-2">
            <h2 id="demo-title" className="text-sm font-medium">
              {t('login.demo', lang)}
            </h2>
            <div className="flex flex-wrap gap-2">
              {demo.roles.map((r) => (
                <Button
                  key={r}
                  type="button"
                  variant="primary"
                  disabled={busy}
                  onClick={() => void demoSignIn(r)}
                >
                  {roleLabel(r)}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted">{t('login.or', lang)}</p>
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
          <Button
            type="submit"
            variant={demo?.roles.length || sso ? 'secondary' : 'primary'}
            loading={busy}
          >
            {t('action.signIn', lang)}
          </Button>
        ) : null}
      </form>
    </main>
  );
}
