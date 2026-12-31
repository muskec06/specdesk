// SPDX-License-Identifier: AGPL-3.0-or-later
/** Asks for the password when the server wants to know who sits there (faz-26/05b, D-273). */
import { useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '../components/button.js';
import { ErrorState } from '../components/feedback.js';
import { Input } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-account.js';
import { stepError } from '../model/account.js';
import type { ConfirmSource } from '../model/source-people.js';
import { useApp } from './context.js';

export function ConfirmDialog({
  api,
  onDone,
}: {
  api: ConfirmSource;
  onDone: (confirmed: boolean) => void;
}) {
  const { lang } = useApp();
  const form = useId();
  const q = useQuery({ queryKey: ['confirm'], queryFn: () => api.asks(), retry: false });
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // The dialog may stand in another one's form.
    e.stopPropagation();
    setBusy(true);
    setError(undefined);
    try {
      await api.give({ password, ...(q.data?.code ? { code: code.trim() } : {}) });
      onDone(true);
    } catch (x) {
      setError(stepError(x, lang));
      setBusy(false);
    }
  };
  const asked = q.data?.password;
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onDone(false);
      }}
      title={t('confirm.title', lang)}
      description={t(asked === false ? 'confirm.signIn' : 'confirm.text', lang)}
      footer={
        <>
          <Button onClick={() => onDone(false)}>{t('action.cancel', lang)}</Button>
          {asked ? (
            <Button type="submit" form={form} variant="primary" loading={busy}>
              {t('confirm.go', lang)}
            </Button>
          ) : null}
        </>
      }
    >
      <form id={form} onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        {error || q.error ? (
          <ErrorState lang={lang} lines={[error ?? stepError(q.error, lang)]} />
        ) : null}
        {asked ? (
          <label className="flex flex-col gap-1 text-sm">
            {t('account.password', lang)}
            <Input
              type="password"
              autoComplete="current-password"
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        ) : null}
        {asked && q.data?.code ? (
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
      </form>
    </Dialog>
  );
}
