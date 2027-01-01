// SPDX-License-Identifier: AGPL-3.0-or-later
import { localDate, type Field, type SpecModel } from '@specdesk/spec/browser';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/button.js';
import { Checkbox, NativeSelect } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-more.js';
import { label, type Lang } from '../i18n.js';
import { formatValue } from '../model/format.js';
import type { ReportMailInput, ReportMailItem } from '../model/source.js';
import { useApp } from './context.js';
import { sayProblem } from '../model/say-error.js';

const DAY = { name: 'day', type: 'date', label: {}, required: false } as unknown as Field;
const EVERY = ['day', 'week', 'month'] as const;

const titleOf = (model: SpecModel, m: ReportMailItem, lang: Lang): string => {
  const v = model.views?.find((x) => x.object === m.object && x.name === m.view);
  return v ? label(v.label, lang) : `${m.object}.${m.view}`;
};

/** Set up on its day after its hour: the next one is a whole period away. */
export function passedToday(
  m: Pick<ReportMailItem, 'every' | 'last_sent_at' | 'next_run_at'>,
  today: string,
): boolean {
  if (m.last_sent_at || m.next_run_at.slice(0, 10) <= today) return false;
  if (m.every === 'month') return today.endsWith('-01');
  return m.every === 'day' || new Date(`${today}T00:00:00Z`).getUTCDay() === 1;
}

/** "Email me" on a report (faz-21/03): when, and the person's own report emails. */
export function ReportMailButton(p: { object: string; view: string; query: string }) {
  const { model, source, lang } = useApp();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<
    Partial<Pick<ReportMailInput, 'every' | 'skip_empty' | 'attach' | 'format'>>
  >({});
  const key = ['report-mails'];
  const q = useQuery({ queryKey: key, queryFn: () => source.reportMails!(), enabled: open });
  const mine = q.data?.find(
    (m) => m.object === p.object && m.view === p.view && m.query === p.query,
  );
  const now = {
    every: mine?.every ?? 'week',
    skip_empty: mine?.skip_empty ?? false,
    attach: mine?.attach ?? false,
    format: mine?.format ?? 'xlsx',
    ...draft,
  };
  const done = () => {
    setDraft({});
    return client.invalidateQueries({ queryKey: key });
  };
  const save = useMutation({
    mutationFn: () => source.saveReportMail!({ ...p, ...now }),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: (id: string) => source.removeReportMail!(id),
    onSuccess: done,
  });
  const send = useMutation({ mutationFn: (id: string) => source.sendReportMail!(id) });
  const error = save.error ?? remove.error ?? send.error ?? q.error;
  const today = localDate(new Date(), model.app.timezone);
  const day = (iso: string) =>
    formatValue(DAY, localDate(new Date(iso), model.app.timezone), { lang });

  return (
    <>
      <Button size="sm" variant="secondary" icon="mail" onClick={() => setOpen(true)}>
        {t('reportMail.button', lang)}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          setDraft({});
          save.reset();
          remove.reset();
          send.reset();
        }}
        title={t('reportMail.title', lang)}
        description={t(p.query ? 'reportMail.textFiltered' : 'reportMail.text', lang)}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>{t('action.close', lang)}</Button>
            <Button
              variant="primary"
              loading={save.isPending}
              disabled={!q.data || (!!mine && !Object.keys(draft).length)}
              onClick={() => save.mutate()}
            >
              {t(mine ? 'action.save' : 'reportMail.start', lang)}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm">
          <label className="flex flex-col gap-1">
            {t('reportMail.every', lang)}
            <NativeSelect
              value={now.every}
              onChange={(e) =>
                setDraft({ ...draft, every: e.target.value as ReportMailInput['every'] })
              }
            >
              {EVERY.map((x) => (
                <option key={x} value={x}>
                  {t(`reportMail.${x}`, lang)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="flex items-center gap-2 touch:min-h-11">
            <Checkbox
              checked={now.skip_empty}
              onCheckedChange={(on) => setDraft({ ...draft, skip_empty: on })}
            />
            {t('reportMail.skip', lang)}
          </label>
          <label className="flex flex-col gap-1">
            {t('reportMail.file', lang)}
            <NativeSelect
              value={now.attach ? now.format : ''}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  attach: e.target.value !== '',
                  format: e.target.value === 'pdf' ? 'pdf' : 'xlsx',
                })
              }
            >
              <option value="">{t('reportMail.noFile', lang)}</option>
              <option value="pdf">{t('export.pdf', lang)}</option>
              <option value="xlsx">{t('export.xlsx', lang)}</option>
            </NativeSelect>
          </label>
          {error ? (
            <p role="alert" className="text-danger">
              {sayProblem(error, lang, model)}
            </p>
          ) : null}
          {send.data ? (
            <p role="status" className={send.data.problem ? 'text-danger' : 'text-success'}>
              {send.data.problem
                ? t('reportMail.problem', lang, { why: send.data.problem })
                : t('reportMail.sent', lang)}
            </p>
          ) : null}
          {q.data?.length ? (
            <section aria-label={t('reportMail.mine', lang)}>
              <h3 className="font-medium">{t('reportMail.mine', lang)}</h3>
              <ul className="divide-y divide-line">
                {q.data.map((m) => (
                  <li key={m.id} className="flex items-center gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <Link
                        className="sd-tap text-accent hover:underline"
                        to={`/${m.object}/views/${m.view}${m.query ? `?${m.query}` : ''}`}
                        onClick={() => setOpen(false)}
                      >
                        {titleOf(model, m, lang)}
                      </Link>
                      <p className="text-xs text-muted">
                        {[
                          t(`reportMail.${m.every}`, lang),
                          m.query ? t('reportMail.filtered', lang) : '',
                          t('reportMail.next', lang, { date: day(m.next_run_at) }),
                          passedToday(m, today) ? t('reportMail.passed', lang) : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {m.problem ? (
                        <p className="text-xs text-danger">
                          {t('reportMail.problem', lang, { why: m.problem })}
                        </p>
                      ) : null}
                    </div>
                    {source.sendReportMail ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={send.isPending && send.variables === m.id}
                        aria-label={`${t('reportMail.now', lang)}: ${titleOf(model, m, lang)}`}
                        onClick={() => send.mutate(m.id)}
                      >
                        {t('reportMail.now', lang)}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="trash"
                      loading={remove.isPending && remove.variables === m.id}
                      aria-label={t('reportMail.stop', lang, { name: titleOf(model, m, lang) })}
                      onClick={() => remove.mutate(m.id)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
