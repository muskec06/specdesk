// SPDX-License-Identifier: AGPL-3.0-or-later
/** Keeping times (faz-26/04): what goes by itself, shown before an admin turns it on. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/button.js';
import { Badge, ErrorState } from '../components/feedback.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-account.js';
import { label, t as uiText } from '../i18n.js';
import { stepError } from '../model/account.js';
import type { KeepingRule, PersonalSource } from '../model/source-people.js';
import { useApp } from './context.js';

const KEY = ['keeping'];

export function KeepingTimes({ api }: { api: PersonalSource }) {
  const { model, lang } = useApp();
  const client = useQueryClient();
  const [asked, setAsked] = useState<KeepingRule>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const rules = useQuery({ queryKey: KEY, queryFn: () => api.keeping() });
  if (rules.error) return <ErrorState lang={lang} lines={[stepError(rules.error, lang)]} />;
  if (!rules.data?.length) return null;

  const defOf = (r: KeepingRule) => model.objects.find((o) => o.name === r.object);
  const nameOf = (r: KeepingRule) => label(defOf(r)?.label ?? { en: r.object }, lang);
  const time = (r: KeepingRule) => {
    const [n = '', unit = ''] = r.keep.for.split(' ');
    return t(`keeping.${unit.replace(/s$/, '') as 'day' | 'month' | 'year'}`, lang, {
      n: Number(n),
    });
  };
  const after = (r: KeepingRule) => {
    const f = defOf(r)?.fields.find((x) => x.name === r.keep.after);
    return f ? label(f.label, lang) : t('keeping.created', lang);
  };
  const set = async (r: KeepingRule, on: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      client.setQueryData(KEY, await api.setKeeping(r.object, on, r.rule));
      setAsked(undefined);
    } catch (e) {
      setError(stepError(e, lang));
      void client.invalidateQueries({ queryKey: KEY });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={t('keeping.title', lang)} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">{t('keeping.title', lang)}</h2>
        <p className="text-sm text-muted">{t('keeping.text', lang)}</p>
      </div>
      {error && !asked ? <ErrorState lang={lang} lines={[error]} /> : null}
      {rules.data.map((r) => (
        <div
          key={r.object}
          role="group"
          aria-label={nameOf(r)}
          className="flex flex-col gap-2 rounded-sd-sm border border-border bg-surface p-3 text-sm"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1 basis-64">
              <p className="font-medium">
                {nameOf(r)} <Badge>{t(r.on ? 'keeping.on' : 'keeping.off', lang)}</Badge>
              </p>
              <p>{t(`keeping.${r.keep.then}`, lang, { time: time(r), date: after(r) })}</p>
              {r.keep.where ? (
                <p className="text-muted">
                  {t('keeping.where', lang)} <code>{r.keep.where}</code>
                </p>
              ) : null}
            </div>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => (r.on ? void set(r, false) : setAsked(r))}
            >
              {t(r.on ? 'keeping.turnOff' : 'keeping.turnOn', lang)}
            </Button>
          </div>
          {r.changed ? <p className="text-warning">{t('keeping.changed', lang)}</p> : null}
          <p className="text-muted">
            {t('keeping.due', lang, { n: r.due })} · {t('keeping.soon', lang, { n: r.soon })}
          </p>
          {r.linked ? (
            <p className="text-muted">{t('keeping.linked', lang, { n: r.linked })}</p>
          ) : null}
          {r.rows.length ? (
            <details>
              <summary className="cursor-pointer">{t('keeping.first', lang)}</summary>
              <ul className="mt-1 divide-y divide-border">
                {r.rows.map((x) => (
                  <li key={x.id} className="flex flex-wrap gap-x-3 py-1">
                    <span className="tabular-nums text-muted">{x.date}</span>
                    {x.deleted ? (
                      x.title
                    ) : (
                      <Link to={`/${r.object}/${x.id}`} className="hover:underline">
                        {x.title}
                      </Link>
                    )}
                    {x.deleted ? <Badge>{t('personal.deleted', lang)}</Badge> : null}
                    {x.linked ? <Badge>{t('keeping.stays', lang)}</Badge> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ))}
      <Dialog
        open={asked !== undefined}
        onOpenChange={(o) => {
          if (!o && !busy) setAsked(undefined);
        }}
        title={asked ? t('keeping.ask', lang, { name: nameOf(asked) }) : ''}
        description={
          asked
            ? t(`keeping.${asked.keep.then}`, lang, { time: time(asked), date: after(asked) })
            : ''
        }
        footer={
          <>
            <Button onClick={() => setAsked(undefined)} disabled={busy}>
              {uiText('action.cancel', lang)}
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void set(asked!, true)}>
              {t('keeping.turnOn', lang)}
            </Button>
          </>
        }
      >
        {asked ? (
          <div className="flex flex-col gap-2 text-sm">
            {error ? <ErrorState lang={lang} lines={[error]} /> : null}
            <p className="font-medium">
              {t('keeping.tonight', lang, { n: asked.due - asked.linked })}
            </p>
            <p>{t('keeping.warn', lang)}</p>
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}
