// SPDX-License-Identifier: AGPL-3.0-or-later
/** The organisation's own details (faz-25/04): what prints, emails and the menu show of it. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate } from 'react-router';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { Input, Textarea } from '../components/fields.js';
import { t } from '../i18n-more.js';
import { ORGANISATION_FIELDS, organisationView } from '../model/organisation.js';
import { SourceError, type Organisation, type OrganisationText } from '../model/source.js';
import { useApp } from './context.js';
import { HistoryCheck } from './history-check.js';
import { TakeOut } from './take-out.js';
import { sayProblem } from '../model/say-error.js';

export function OrganisationPage() {
  const { source, model, me, lang, reload } = useApp();
  const client = useQueryClient();
  const allowed = Boolean(me.admin && source.organisation && source.saveOrganisation);
  const q = useQuery({
    queryKey: ['organisation'],
    queryFn: () => source.organisation!(),
    enabled: allowed,
  });
  const [draft, setDraft] = useState<Partial<Record<OrganisationText, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: string; text: string }>();
  const [saved, setSaved] = useState(false);
  if (!allowed) return <Navigate to="/" replace />;
  if (q.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (q.isError)
    return (
      <ErrorState
        lang={lang}
        lines={[sayProblem(q.error, lang, model.objects)]}
        onRetry={() => void q.refetch()}
      />
    );
  const org = q.data;
  const vm = organisationView(org, lang);
  const dirty = Object.keys(draft).length > 0;

  const run = async (f: () => Promise<Organisation>, after?: () => void) => {
    setBusy(true);
    setError(undefined);
    setSaved(false);
    try {
      client.setQueryData(['organisation'], await f());
      after?.();
      setSaved(true);
      void client.invalidateQueries({ queryKey: ['print'] });
      // The menu shows the name and the logo.
      reload();
    } catch (e) {
      setError({
        field: e instanceof SourceError ? (e.issues[0]?.target ?? '') : '',
        text: sayProblem(e, lang, model.objects),
      });
    } finally {
      setBusy(false);
    }
  };
  const set = (key: OrganisationText, value: string) => {
    setSaved(false);
    const rest = Object.fromEntries(Object.entries(draft).filter(([k]) => k !== key));
    setDraft(value === (org[key] ?? '') ? rest : { ...rest, [key]: value });
  };
  const logo = org.logo && source.organisationLogoUrl?.(org.logo);
  const problem = (field: string) =>
    error?.field === field ? (
      <span role="alert" className="text-sm text-danger">
        {error.text}
      </span>
    ) : null;
  const known = (field: string) =>
    field === 'logo' || (ORGANISATION_FIELDS as readonly string[]).includes(field);

  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">{vm.title}</h1>
        <p className="text-sm text-muted">{t('organisation.hint', lang)}</p>
      </div>
      <form
        aria-label={vm.title}
        className="sd-card flex flex-col gap-4 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty)
            void run(
              () => source.saveOrganisation!(draft),
              () => setDraft({}),
            );
        }}
      >
        {vm.rows.map((r) => (
          <div key={r.field} className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{r.label}</span>
              {r.field === 'address' ? (
                <Textarea
                  rows={3}
                  value={draft[r.field] ?? r.text}
                  onChange={(e) => set(r.field, e.target.value)}
                />
              ) : (
                <Input
                  type={r.field === 'email' ? 'email' : 'text'}
                  aria-invalid={error?.field === r.field}
                  value={draft[r.field] ?? r.text}
                  onChange={(e) => set(r.field, e.target.value)}
                />
              )}
            </label>
            {problem(r.field)}
          </div>
        ))}
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary" loading={busy} disabled={!dirty}>
            {t('action.save', lang)}
          </Button>
          {saved && !dirty ? (
            <span role="status" className="text-sm text-success">
              {t('organisation.saved', lang)}
            </span>
          ) : null}
          {error && !known(error.field) ? (
            <span role="alert" className="text-sm text-danger">
              {error.text}
            </span>
          ) : null}
        </div>
      </form>
      {source.setOrganisationLogo ? (
        <section
          aria-label={t('organisation.logo', lang)}
          className="sd-card flex flex-col gap-3 p-4"
        >
          <h2 className="text-sm font-medium">{t('organisation.logo', lang)}</h2>
          {logo ? (
            <img
              src={logo}
              alt={t('organisation.logo', lang)}
              className="h-16 w-auto max-w-full self-start rounded-sd-sm border border-border bg-white object-contain p-2"
            />
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="file"
              accept="image/png,image/jpeg"
              aria-label={t('organisation.chooseLogo', lang)}
              className="text-sm"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void run(() => source.setOrganisationLogo!(file));
              }}
            />
            {logo ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void run(() => source.setOrganisationLogo!(null))}
              >
                {t('organisation.removeLogo', lang)}
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted">{t('organisation.logoHint', lang)}</p>
          {problem('logo')}
        </section>
      ) : null}
      {source.historyCheck ? <HistoryCheck /> : null}
      {source.takeOut ? <TakeOut api={source.takeOut} /> : null}
    </section>
  );
}
