// SPDX-License-Identifier: AGPL-3.0-or-later
/** On the people screen (faz-26): who needs a second step, the new-browser email, sign-ins. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { Checkbox } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-account.js';
import { eventRows, stepError } from '../model/account.js';
import { roleLabel } from '../model/role-label.js';
import { EventList } from './account-events.js';
import { useApp } from './context.js';
import { useZone } from './zone.js';

/** The word of the server for "whatever the role". */
const EVERYBODY = '*';

export function SignInRulesButton({ roles }: { roles: string[] }) {
  const { source, model, me, lang, reload } = useApp();
  const client = useQueryClient();
  const id = useId();
  const [draft, setDraft] = useState<{ roles: string[]; mail: boolean }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const step = me.second_step?.available ? source.secondStep : undefined;
  const q = useQuery({
    queryKey: ['sign-in-rules'],
    queryFn: async () => {
      const [rules, policy] = await Promise.all([source.account!.rules(), step?.policy()]);
      return { ...rules, roles: policy?.roles ?? [] };
    },
  });
  if (!q.data || (!step && !q.data.mail)) return null;
  const now = q.data;
  const words = now.roles.includes(EVERYBODY)
    ? t('account.everybody', lang)
    : now.roles.map((r) => roleLabel(r, model.app, lang)).join(', ') ||
      t('account.policyNone', lang);
  const all = draft?.roles.includes(EVERYBODY) ?? false;
  const self =
    me.second_step?.on === false &&
    draft?.roles.some((r) => r === EVERYBODY || me.roles.includes(r));
  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (draft!.mail !== now.new_device_mail) await source.account!.setRules(draft!.mail);
      await step?.setPolicy(all ? [EVERYBODY] : draft!.roles);
      await client.invalidateQueries({ queryKey: ['sign-in-rules'] });
      setDraft(undefined);
      // It may count for this very person.
      if (self) reload();
    } catch (e) {
      setError(stepError(e, lang));
    } finally {
      setBusy(false);
    }
  };
  const box = (
    key: string,
    text: string,
    checked: boolean,
    onChange: (on: boolean) => void,
    disabled = false,
  ) => (
    <div key={key} className="flex items-center gap-2 text-sm touch:min-h-9">
      <Checkbox
        id={`${id}-${key}`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
      <label htmlFor={`${id}-${key}`}>{text}</label>
    </div>
  );
  const roleBox = (role: string, text: string, off = false) =>
    box(
      role,
      text,
      off || (draft?.roles.includes(role) ?? false),
      (on) =>
        setDraft((d) =>
          d ? { ...d, roles: on ? [...d.roles, role] : d.roles.filter((r) => r !== role) } : d,
        ),
      off,
    );
  return (
    <>
      <Button onClick={() => setDraft({ roles: now.roles, mail: now.new_device_mail })}>
        {step ? `${t('account.policy', lang)}: ${words}` : t('account.rules', lang)}
      </Button>
      <Dialog
        open={draft !== undefined}
        onOpenChange={(o) => {
          if (!o) setDraft(undefined);
        }}
        title={t('account.rules', lang)}
        footer={
          <>
            <Button onClick={() => setDraft(undefined)}>{t('action.cancel', lang)}</Button>
            <Button variant="primary" loading={busy} onClick={() => void save()}>
              {t('action.save', lang)}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {step ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="pb-1 text-sm font-medium">{t('account.policyTitle', lang)}</legend>
              <p className="pb-1 text-sm text-muted">{t('account.policyText', lang)}</p>
              {roleBox(EVERYBODY, t('account.everybody', lang))}
              {roles.map((r) => roleBox(r, roleLabel(r, model.app, lang), all))}
              {self ? <p className="text-sm">{t('account.policySelf', lang)}</p> : null}
            </fieldset>
          ) : null}
          {now.mail
            ? box('mail', t('account.mailNew', lang), draft?.mail ?? false, (on) =>
                setDraft((d) => (d ? { ...d, mail: on } : d)),
              )
            : null}
          {error ? <ErrorState lang={lang} lines={[error]} /> : null}
        </div>
      </Dialog>
    </>
  );
}

export function SignInsDialog({
  id,
  name,
  onClose,
}: {
  id: string;
  name: string;
  onClose: () => void;
}) {
  const { source, lang } = useApp();
  const zone = useZone();
  const q = useQuery({
    queryKey: ['people', 'sign-ins', id],
    queryFn: () => source.account!.signIns(id),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title={t('account.signInsOf', lang, { name })}
      footer={<Button onClick={onClose}>{t('action.close', lang)}</Button>}
    >
      {q.isPending ? (
        <Spinner label={t('state.loading', lang)} />
      ) : q.isError ? (
        <ErrorState lang={lang} lines={[stepError(q.error, lang)]} />
      ) : q.data.length ? (
        <EventList rows={eventRows(q.data, { lang, zone })} />
      ) : (
        <p className="text-sm text-muted">{t('account.noSignIns', lang)}</p>
      )}
    </Dialog>
  );
}
