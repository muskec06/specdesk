// SPDX-License-Identifier: AGPL-3.0-or-later
/** On the people screen: which roles need a second step at sign-in (faz-26/01b). */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button } from '../components/button.js';
import { ErrorState } from '../components/feedback.js';
import { Checkbox } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-account.js';
import { stepError } from '../model/account.js';
import { roleLabel } from '../model/role-label.js';
import { useApp } from './context.js';

/** The word of the server for "whatever the role". */
const EVERYBODY = '*';

export function SecondStepPolicy({ roles }: { roles: string[] }) {
  const { source, me, lang, reload } = useApp();
  const client = useQueryClient();
  const id = useId();
  const [picked, setPicked] = useState<string[]>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ['second-step', 'policy'],
    queryFn: () => source.secondStep!.policy(),
  });
  if (!q.data) return null;
  const now = q.data.roles;
  const words = now.includes(EVERYBODY)
    ? t('account.everybody', lang)
    : now.map(roleLabel).join(', ') || t('account.policyNone', lang);
  const all = picked?.includes(EVERYBODY) ?? false;
  const self =
    me.second_step?.on === false && picked?.some((r) => r === EVERYBODY || me.roles.includes(r));
  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await source.secondStep!.setPolicy(all ? [EVERYBODY] : picked!);
      await client.invalidateQueries({ queryKey: ['second-step'] });
      setPicked(undefined);
      // It may count for this very person.
      if (self) reload();
    } catch (e) {
      setError(stepError(e, lang));
    } finally {
      setBusy(false);
    }
  };
  const box = (role: string, text: string, off = false) => (
    <div key={role} className="flex items-center gap-2 text-sm touch:min-h-9">
      <Checkbox
        id={`${id}-${role}`}
        checked={off || (picked?.includes(role) ?? false)}
        disabled={off}
        onCheckedChange={(on) =>
          setPicked((p) => (on ? [...(p ?? []), role] : p?.filter((r) => r !== role)))
        }
      />
      <label htmlFor={`${id}-${role}`}>{text}</label>
    </div>
  );
  return (
    <>
      <Button onClick={() => setPicked(now)}>
        {t('account.policy', lang)}: {words}
      </Button>
      <Dialog
        open={picked !== undefined}
        onOpenChange={(o) => {
          if (!o) setPicked(undefined);
        }}
        title={t('account.policyTitle', lang)}
        description={t('account.policyText', lang)}
        footer={
          <>
            <Button onClick={() => setPicked(undefined)}>{t('action.cancel', lang)}</Button>
            <Button variant="primary" loading={busy} onClick={() => void save()}>
              {t('action.save', lang)}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2">
          {box(EVERYBODY, t('account.everybody', lang))}
          {roles.map((r) => box(r, roleLabel(r), all))}
          {self ? <p className="text-sm">{t('account.policySelf', lang)}</p> : null}
          {error ? <ErrorState lang={lang} lines={[error]} /> : null}
        </div>
      </Dialog>
    </>
  );
}
