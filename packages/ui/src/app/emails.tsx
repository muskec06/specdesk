// SPDX-License-Identifier: AGPL-3.0-or-later
/** Emails to people outside that go by themselves (faz-28/01): read before an admin turns them on. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate } from 'react-router';
import { Button } from '../components/button.js';
import { Badge, ErrorState } from '../components/feedback.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-account.js';
import { LANG_NAMES, label, t as uiText, type Lang } from '../i18n.js';
import { stepError } from '../model/account.js';
import { emailTitle, emailVersions, emailWhen } from '../model/email-rules.js';
import type { EmailRuleRow } from '../model/source-people.js';
import { useApp } from './context.js';

const KEY = ['email-rules'];

export function EmailsPage() {
  const { source, me, model, lang } = useApp();
  const client = useQueryClient();
  const [asked, setAsked] = useState<EmailRuleRow>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const api = me.admin ? source.emails : undefined;
  const list = useQuery({ queryKey: KEY, queryFn: () => api!.list(), enabled: !!api });
  if (!api) return <Navigate to="/" replace />;

  const defOf = (r: EmailRuleRow) => model.objects.find((o) => o.name === r.object);
  const fieldName = (r: EmailRuleRow, ref: string) => {
    let fields = defOf(r)?.fields;
    const names = ref.split('.').map((name) => {
      const f = fields?.find((x) => x.name === name);
      fields = f?.fields ?? model.objects.find((o) => o.name === f?.to)?.fields;
      return f ? label(f.label, lang) : name;
    });
    return names.join(' · ');
  };
  const printName = (r: EmailRuleRow) => {
    const v = model.views?.find((x) => x.object === r.object && x.name === r.rule.print);
    return v ? label(v.label, lang) : r.rule.print!;
  };
  const set = async (r: EmailRuleRow, on: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      client.setQueryData(KEY, await api.set(r.object, r.rule.name, on, r.key));
      setAsked(undefined);
    } catch (e) {
      setError(stepError(e, lang));
      void client.invalidateQueries({ queryKey: KEY });
    } finally {
      setBusy(false);
    }
  };

  const { data } = list;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">{t('emails.title', lang)}</h1>
        <p className="text-sm text-muted">{t('emails.text', lang)}</p>
      </div>
      {list.error ? <ErrorState lang={lang} lines={[stepError(list.error, lang)]} /> : null}
      {error && !asked ? <ErrorState lang={lang} lines={[error]} /> : null}
      {data && !data.mail ? (
        <p className="text-sm text-warning">{t('emails.noServer', lang)}</p>
      ) : null}
      {data && !data.rules.length ? <p className="text-sm">{t('emails.none', lang)}</p> : null}
      {data?.rules.map((r) => (
        <section
          key={`${r.object}.${r.rule.name}`}
          aria-label={emailTitle(model, r, lang)}
          className="flex flex-col gap-2 rounded-sd-sm border border-border bg-surface p-3 text-sm"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1 basis-64">
              <h2 className="font-medium">
                {emailTitle(model, r, lang)}{' '}
                <Badge>{t(r.on ? 'keeping.on' : 'keeping.off', lang)}</Badge>
              </h2>
              <p>{emailWhen(model, r, lang)}</p>
              {r.rule.where ? (
                <p className="text-muted">
                  {t('keeping.where', lang)} <code>{r.rule.where}</code>
                </p>
              ) : null}
              <p className="text-muted">
                {t('emails.to', lang, { to: r.rule.to.map((x) => fieldName(r, x)).join(', ') })}
              </p>
            </div>
            <Button
              size="sm"
              disabled={busy || (!r.on && !data.mail)}
              onClick={() => (r.on ? void set(r, false) : setAsked(r))}
            >
              {t(r.on ? 'keeping.turnOff' : 'keeping.turnOn', lang)}
            </Button>
          </div>
          {r.changed ? <p className="text-warning">{t('emails.changed', lang)}</p> : null}
          <div className="rounded-sd-sm border border-border p-2">
            {emailVersions(model, r.rule).map((v) => (
              <div
                key={v.lang}
                className="[&+&]:mt-2 [&+&]:border-t [&+&]:border-border [&+&]:pt-2"
              >
                {v.lang ? (
                  <p className="text-xs text-muted">{LANG_NAMES[v.lang as Lang] ?? v.lang}</p>
                ) : null}
                <p className="font-medium break-words">{v.subject}</p>
                <p className="break-words whitespace-pre-line">{v.text}</p>
              </div>
            ))}
            {r.rule.print ? (
              <p className="mt-1 text-muted">{t('emails.pdf', lang, { name: printName(r) })}</p>
            ) : null}
          </div>
          <p className="text-muted">
            {t('emails.counts', lang, { sent: r.sent, waiting: r.waiting, failed: r.failed })}
          </p>
        </section>
      ))}
      <Dialog
        open={asked !== undefined}
        onOpenChange={(o) => {
          if (!o && !busy) setAsked(undefined);
        }}
        title={asked ? t('emails.ask', lang, { name: emailTitle(model, asked, lang) }) : ''}
        description={asked ? emailWhen(model, asked, lang) : ''}
        footer={
          <>
            <Button onClick={() => setAsked(undefined)} disabled={busy}>
              {uiText('action.cancel', lang)}
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void set(asked!, true)}>
              {t('keeping.turnOn', lang)}
            </Button>
          </>
        }
      >
        {asked ? (
          <div className="flex flex-col gap-2 text-sm">
            {error ? <ErrorState lang={lang} lines={[error]} /> : null}
            <p>{t('emails.warn', lang)}</p>
            {asked.hidden.length ? (
              <p className="text-warning">
                {t('emails.hidden', lang, {
                  fields: asked.hidden.map((x) => fieldName(asked, x)).join(', '),
                })}
              </p>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
