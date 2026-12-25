// SPDX-License-Identifier: AGPL-3.0-or-later
/** Personal data (faz-26/03): an admin finds what names somebody, saves it as one file and erases it. */
import { useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import { Button } from '../components/button.js';
import { Dialog } from '../components/overlays.js';
import { Badge, ErrorState } from '../components/feedback.js';
import { Checkbox, Input } from '../components/fields.js';
import { t } from '../i18n-account.js';
import { label, t as uiText } from '../i18n.js';
import { stepError } from '../model/account.js';
import type { Erased, PersonalFound, PersonalHit, PersonalRef } from '../model/source.js';
import { useApp } from './context.js';
import { KeepingTimes } from './keeping.js';

const refOf = (r: PersonalHit): PersonalRef => ({
  object: r.object,
  id: r.id,
  ...(r.proposal ? { proposal: true } : {}),
});
const PARTS = ['history', 'comments', 'messages', 'notices', 'proposals', 'files'] as const;

const keyOf = (r: PersonalHit) => `${r.object}/${r.id}`;

export function PersonalPage() {
  const { source, me, model, lang } = useApp();
  const id = useId();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ q: string } & PersonalFound>();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<'taken' | 'erased'>();
  /** What erasing would do, while the dialog asks. */
  const [plan, setPlan] = useState<Erased>();
  const [again, setAgain] = useState('');
  const api = me.admin ? source.personal : undefined;
  const marked = useQuery({
    queryKey: ['personal-fields'],
    queryFn: () => api!.fields(),
    enabled: api !== undefined,
  });
  if (!api) return <Navigate to="/" replace />;

  const objectOf = (name: string) => model.objects.find((o) => o.name === name);
  const objectName = (name: string) => label(objectOf(name)?.label ?? { en: name }, lang);
  const fieldName = (object: string, field: string) =>
    label(objectOf(object)?.fields.find((f) => f.name === field)?.label ?? { en: field }, lang);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    setDone(undefined);
    try {
      await f();
    } catch (e) {
      setError(stepError(e, lang));
    } finally {
      setBusy(false);
    }
  };
  const search = (e: FormEvent) => {
    e.preventDefault();
    const words = q.trim();
    if (words.length < 3) return setError(t('personal.short', lang));
    void run(async () => {
      const r = await api.find(words);
      setFound({ q: words, ...r });
      setPicked(new Set());
    });
  };
  const takeOut = () =>
    run(async () => {
      const data = await api.takeOut(found!.q, chosen());
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = 'personal-data.json';
      a.click();
      URL.revokeObjectURL(url);
      setDone('taken');
    });
  const chosen = () => rows.filter((r) => picked.has(keyOf(r))).map(refOf);
  const askErase = () =>
    run(async () => {
      setAgain('');
      setPlan(await api.erase(found!.q, chosen()));
    });
  const erase = (e: FormEvent) => {
    e.preventDefault();
    if (again.trim() !== found!.q) return;
    void run(async () => {
      await api.erase(found!.q, chosen(), again.trim());
      setPlan(undefined);
      setFound({ q: found!.q, ...(await api.find(found!.q)) });
      setPicked(new Set());
      setDone('erased');
    });
  };
  const rows = found?.records ?? [];
  const nothing = found && !rows.length && !found.accounts.length;

  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">{t('personal.title', lang)}</h1>
        <p className="text-sm text-muted">{t('personal.text', lang)}</p>
        {marked.data ? (
          <p className="text-sm text-muted">
            {marked.data.length
              ? `${t('personal.searched', lang)}: ${marked.data
                  .map(
                    (o) =>
                      `${objectName(o.object)} (${[
                        ...new Set(o.fields.map((f) => fieldName(o.object, f.field))),
                      ].join(', ')})`,
                  )
                  .join(', ')}`
              : t('personal.none', lang)}
          </p>
        ) : null}
      </div>
      <form onSubmit={search} role="search" className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 basis-64 flex-col gap-1 text-sm">
          {t('personal.q', lang)}
          <Input autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Button type="submit" variant="primary" loading={busy}>
          {t('personal.find', lang)}
        </Button>
      </form>
      {error && !plan ? <ErrorState lang={lang} lines={[error]} /> : null}
      {done === 'erased' ? (
        <p role="status" className="text-sm">
          {t('personal.erased', lang)}
        </p>
      ) : null}
      {nothing ? (
        <p role={done ? undefined : 'status'} className="text-sm">
          {t('personal.nothing', lang)}
        </p>
      ) : null}
      {found?.accounts.length ? (
        <p className="text-sm">
          {t('personal.accounts', lang, {
            names: found.accounts
              .map((a) => (a.full_name ? `${a.full_name} (${a.email})` : a.email))
              .join(', '),
          })}
        </p>
      ) : null}
      {rows.length ? (
        <>
          <p className="text-sm">{t('personal.pick', lang)}</p>
          {found!.more ? <p className="text-sm text-warning">{t('personal.more', lang)}</p> : null}
          <div className="rounded-sd-sm border border-border bg-surface">
            <div className="flex items-center gap-3 border-b border-border px-3 py-2 text-sm">
              <Checkbox
                id={`${id}-all`}
                checked={picked.size === rows.length}
                onCheckedChange={(on) => setPicked(new Set(on ? rows.map(keyOf) : []))}
              />
              <label htmlFor={`${id}-all`}>{t('personal.all', lang)}</label>
            </div>
            <ul aria-label={t('personal.title', lang)} className="divide-y divide-border text-sm">
              {rows.map((r) => {
                const key = keyOf(r);
                return (
                  <li key={key} className="flex items-center gap-3 px-3 py-2">
                    <Checkbox
                      aria-label={r.title}
                      checked={picked.has(key)}
                      onCheckedChange={(on) =>
                        setPicked((p) => {
                          const next = new Set(p);
                          if (on) next.add(key);
                          else next.delete(key);
                          return next;
                        })
                      }
                    />
                    <span className="min-w-0 flex-1">
                      {r.deleted || r.proposal ? (
                        r.title
                      ) : (
                        <Link to={`/${r.object}/${r.id}`} className="font-medium hover:underline">
                          {r.title}
                        </Link>
                      )}{' '}
                      {r.deleted ? <Badge>{t('personal.deleted', lang)}</Badge> : null}
                      <span className="block text-xs text-muted">
                        {[
                          objectName(r.object),
                          ...r.in.map((x) => t(`personal.in.${x}`, lang)),
                        ].join(' · ')}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      ) : null}
      {done === 'taken' ? (
        <p role="status" className="text-sm">
          {t('personal.taken', lang)}
        </p>
      ) : null}
      {found && !nothing ? (
        <div className="flex flex-wrap gap-2">
          <Button
            loading={busy}
            disabled={!picked.size && !found.accounts.length}
            onClick={() => void takeOut()}
          >
            {!picked.size && found.accounts.length
              ? t('personal.takeAccounts', lang)
              : t('personal.takeOut', lang, { n: picked.size })}
          </Button>
          {rows.length ? (
            <Button
              variant="danger"
              disabled={busy || !picked.size}
              onClick={() => void askErase()}
            >
              {t('personal.erase', lang, { n: picked.size })}
            </Button>
          ) : null}
        </div>
      ) : null}
      <KeepingTimes api={api} />
      <Dialog
        open={plan !== undefined}
        onOpenChange={(o) => {
          if (!o && !busy) setPlan(undefined);
        }}
        title={t('personal.eraseTitle', lang, { n: picked.size })}
        description={t('personal.eraseText', lang)}
        footer={
          <>
            <Button onClick={() => setPlan(undefined)} disabled={busy}>
              {uiText('action.cancel', lang)}
            </Button>
            <Button
              type="submit"
              form={`${id}-erase`}
              variant="danger"
              loading={busy}
              disabled={again.trim() !== found?.q}
            >
              {t('personal.eraseNow', lang)}
            </Button>
          </>
        }
      >
        {plan ? (
          <form id={`${id}-erase`} onSubmit={erase} className="flex flex-col gap-3 text-sm">
            {error ? <ErrorState lang={lang} lines={[error]} /> : null}
            <div>
              <p className="font-medium">{t('personal.goes', lang)}</p>
              <ul className="ml-4 list-disc">
                {plan.fields ? (
                  <li>
                    {t('personal.go.fields', lang, { n: plan.fields, records: plan.records })}
                  </li>
                ) : null}
                {PARTS.filter((k) => plan[k]).map((k) => (
                  <li key={k}>{t(`personal.go.${k}`, lang, { n: plan[k] })}</li>
                ))}
                {!plan.fields && PARTS.every((k) => !plan[k]) ? (
                  <li>{t('personal.go.nothing', lang)}</li>
                ) : null}
              </ul>
            </div>
            <p className="text-muted">{t('personal.stays', lang)}</p>
            {plan.kept.length ? (
              <p className="text-muted">
                {t('personal.kept', lang, {
                  names: plan.kept.map((k) => fieldName(k.object, k.field)).join(', '),
                })}
              </p>
            ) : null}
            <label className="flex flex-col gap-1">
              {t('personal.again', lang, { q: found?.q ?? '' })}
              <Input autoComplete="off" value={again} onChange={(e) => setAgain(e.target.value)} />
            </label>
          </form>
        ) : null}
      </Dialog>
    </section>
  );
}
