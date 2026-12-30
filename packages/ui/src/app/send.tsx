// SPDX-License-Identifier: AGPL-3.0-or-later
/** The window that emails a record with its PDF (faz-25/05): everything in it can be changed. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { Input, NativeSelect, Textarea } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { LANG_NAMES, label, type Lang } from '../i18n.js';
import { t } from '../i18n-more.js';
import { addressesIn, loadMessage, sendViews } from '../model/send.js';
import { SourceError } from '../model/source.js';
import { useApp } from './context.js';
import { sayProblems } from '../model/say-error.js';

export function SendDialog(p: {
  object: string;
  id: string;
  /** The print view to begin with; empty for the first one. */
  view: string;
  onClose: () => void;
}) {
  const { model, source, me, lang: appLang, langs } = useApp();
  const client = useQueryClient();
  const views = sendViews(model, p.object);
  const [view, setView] = useState(p.view || views[0]!.name);
  const [lang, setLang] = useState<Lang>(appLang);
  const [edit, setEdit] = useState<{ to?: string; subject?: string; text?: string }>({});
  const q = useQuery({
    queryKey: ['message', p.object, p.id, view, lang],
    queryFn: async () =>
      (await loadMessage(source, model, p.object, p.id, view, {
        lang,
        roles: me.roles,
        userId: me.user.id,
      })) ?? null,
    // What goes out is what the record says now.
    gcTime: 0,
  });
  const draft = q.data;
  const now = draft && {
    to: edit.to ?? draft.to.join(', '),
    subject: edit.subject ?? draft.subject,
    text: edit.text ?? draft.text,
  };
  const send = useMutation({
    mutationFn: () =>
      source.sendRecord!(p.object, p.id, {
        view,
        to: addressesIn(now!.to),
        subject: now!.subject,
        text: now!.text,
        lang,
        version: draft!.version,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['history', p.object, p.id] }),
    // The record changed meanwhile: show what it says now, keep what was typed.
    onError: (e) => {
      if (e instanceof SourceError && e.issues.some((x) => x.code === 'DA004')) void q.refetch();
    },
  });
  const lines = (e: Error) => sayProblems(e, lang, model.objects);
  const set = (key: keyof typeof edit, v: string) => setEdit({ ...edit, [key]: v });

  let content;
  if (send.isSuccess)
    content = (
      <p role="status" className="text-sm">
        {t('send.done', appLang, { to: addressesIn(now!.to).join(', ') })}
      </p>
    );
  else if (q.isError)
    content = <ErrorState lang={appLang} lines={lines(q.error)} onRetry={() => void q.refetch()} />;
  else if (q.isPending) content = <Spinner label={t('state.loading', appLang)} />;
  else if (!draft || !now)
    content = <ErrorState lang={appLang} lines={[t('form.notFound', appLang)]} />;
  else
    content = (
      <div className="flex flex-col gap-3 text-sm">
        {views.length > 1 || langs.length > 1 ? (
          <div className="flex flex-wrap gap-3">
            {views.length > 1 ? (
              <label className="flex flex-1 flex-col gap-1">
                {t('print.format', appLang)}
                <NativeSelect value={view} onChange={(e) => setView(e.target.value)}>
                  {views.map((v) => (
                    <option key={v.name} value={v.name}>
                      {label(v.label, appLang)}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            ) : null}
            {langs.length > 1 ? (
              <label className="flex flex-1 flex-col gap-1">
                {t('print.language', appLang)}
                <NativeSelect value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
                  {langs.map((l) => (
                    <option key={l} value={l}>
                      {LANG_NAMES[l]}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            ) : null}
          </div>
        ) : null}
        <label className="flex flex-col gap-1">
          {t('send.to', appLang)}
          <Input
            inputMode="email"
            autoCapitalize="none"
            value={now.to}
            onChange={(e) => set('to', e.target.value)}
          />
          <span className="text-xs text-muted">{t('send.toHint', appLang)}</span>
        </label>
        <label className="flex flex-col gap-1">
          {t('send.subject', appLang)}
          <Input
            maxLength={200}
            value={now.subject}
            onChange={(e) => set('subject', e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t('send.text', appLang)}
          <Textarea
            rows={6}
            maxLength={5000}
            value={now.text}
            onChange={(e) => set('text', e.target.value)}
          />
        </label>
        <p>
          {t('send.file', appLang, { file: draft.file })}{' '}
          {source.pdfUrl ? (
            <a
              className="sd-tap text-accent hover:underline"
              href={source.pdfUrl(p.object, p.id, { view, lang, paper: model.app.paper ?? 'A4' })}
              target="_blank"
              rel="noreferrer"
            >
              {t('send.look', appLang)}
            </a>
          ) : null}
        </p>
        {send.error ? (
          <p role="alert" className="text-danger">
            {lines(send.error).join(' ')}
          </p>
        ) : null}
      </div>
    );

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) p.onClose();
      }}
      title={t('send.title', appLang, { name: draft?.recordName ?? '' }).trim()}
      description={t('send.hint', appLang, { email: me.user.email })}
      footer={
        send.isSuccess ? (
          <Button variant="primary" onClick={p.onClose}>
            {t('action.close', appLang)}
          </Button>
        ) : (
          <>
            <Button onClick={p.onClose}>{t('action.cancel', appLang)}</Button>
            <Button
              variant="primary"
              icon="mail"
              loading={send.isPending}
              disabled={!now?.to.trim() || !now.subject.trim() || q.isFetching}
              onClick={() => send.mutate()}
            >
              {t('send.button', appLang)}
            </Button>
          </>
        )
      }
    >
      {content}
    </Dialog>
  );
}
