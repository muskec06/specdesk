// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The page a password link opens (faz-20/02b): `/set-password#sdl_…`. The secret leaves the
 * address bar at once, so it is not in the history, a bookmark or a screenshot.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { Checkbox, Input } from '../components/fields.js';
import { t } from '../i18n-more.js';
import type { Lang } from '../i18n.js';
import { peopleError } from '../model/people.js';
import type { AppSource } from '../model/source.js';
import type { LinkInfo } from '../model/source-people.js';
import { AuthPage } from './auth-page.js';

/** Shortest password the server takes (core `PASSWORD_LENGTH`). */
const MIN = 10;

export interface SetPasswordPageProps {
  source: AppSource;
  lang: Lang;
  /** The password is set, or the person goes back to sign-in (no email then). */
  onDone: (email?: string) => void;
}

export function SetPasswordPage({ source, lang, onDone }: SetPasswordPageProps) {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [token, setToken] = useState(() => hash.slice(1));
  const [link, setLink] = useState<LinkInfo>();
  /** The link itself does not work; `error` is about the password typed. */
  const [dead, setDead] = useState<string>();
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Also a second link opened in the same tab.
    if (hash.length < 2) return;
    setToken(hash.slice(1));
    void navigate('/set-password', { replace: true });
  }, [hash, navigate]);

  useEffect(() => {
    let live = true;
    setLink(undefined);
    setDead(undefined);
    if (!token || !source.openLink) setDead(t('people.error.PL032', lang));
    else
      source.openLink(token).then(
        (l) => live && setLink(l),
        (e: unknown) => live && setDead(peopleError(e, lang)),
      );
    return () => {
      live = false;
    };
  }, [token, source, lang]);

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if ([...password].length < MIN) return setError(t('people.error.PL034', lang));
    setBusy(true);
    setError(undefined);
    try {
      const { email } = await source.setPassword!(token, password);
      onDone(email);
    } catch (x) {
      setError(peopleError(x, lang));
      setBusy(false);
    }
  }

  return (
    <AuthPage
      source={source}
      lang={lang}
      title={t(link?.kind === 'invite' ? 'password.welcome' : 'password.title', lang)}
      onSubmit={(e) => void submit(e)}
    >
      {dead ? (
        <>
          <ErrorState lang={lang} lines={[dead]} />
          <Button type="button" onClick={() => onDone()}>
            {t('password.toSignIn', lang)}
          </Button>
        </>
      ) : !link ? (
        <Spinner label={t('state.loading', lang)} />
      ) : (
        <>
          <p className="text-sm text-muted">
            {t('password.for', lang, {
              name: link.full_name ? `${link.full_name} (${link.email})` : link.email,
            })}
          </p>
          {/* Lets a password manager save the password under the right account. */}
          <input type="email" autoComplete="username" value={link.email} readOnly hidden />
          <label className="flex flex-col gap-1 text-sm">
            {t('password.new', lang)}
            <Input
              type={visible ? 'text' : 'password'}
              autoComplete="new-password"
              required
              autoFocus
              aria-describedby="password-hint"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <p id="password-hint" className="-mt-2 text-xs text-muted">
            {t('password.hint', lang, { n: MIN })}
          </p>
          <div className="flex items-center gap-2 text-sm">
            <Checkbox id="password-show" checked={visible} onCheckedChange={setVisible} />
            <label htmlFor="password-show">{t('password.show', lang)}</label>
          </div>
          {error ? <ErrorState lang={lang} lines={[error]} /> : null}
          <Button type="submit" variant="primary" loading={busy}>
            {t('password.save', lang)}
          </Button>
        </>
      )}
    </AuthPage>
  );
}
