// SPDX-License-Identifier: AGPL-3.0-or-later
import { cn } from '../cn.js';
import { CARD, STACK } from './studio-parts.js';
import { RATE_FIELDS, zoneNames } from '@specdesk/spec/browser';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Input } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import {
  APP_SETTINGS,
  APP_TEXT_FORMS,
  COMPANY_SETTINGS,
  appOps,
  appSettings,
  companyOps,
  rateFields,
  roleOps,
} from '../model/app-editor.js';
import { roleLabel } from '../model/role-label.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { CheckList } from './check-list.js';
import { Choice } from './choice.js';
import { useApp } from './context.js';
import { RolePicks } from './role-picks.js';
import { useSpecModel, useSpecRoles, useStudioDraft } from './studio-draft.js';
import { SourceError } from '../model/source.js';

const PLACEHOLDERS: Record<string, string> = {
  roles: 'manager, clerk',
  languages: 'en, tr',
  currency: 'EUR',
  currencies: 'USD, GBP',
  offline: '7',
  keep_deleted: '90',
  logo: 'assets/logo.svg',
};

const zones = zoneNames().filter((z) => z.includes('/'));

const RATES = 'exchange_rate';

/** Makes the object that holds the exchange rates and names it in app.yaml (D-248). */
function MakeRates({ currencies, onMade }: { currencies: string; onMade: (name: string) => void }) {
  const { source, lang } = useApp();
  const roles = useSpecRoles();
  const client = useQueryClient();
  const [change, setChange] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    setError('');
    try {
      await source.studioCreateObject!(RATES, rateFields(currencies), {
        change,
        read: roles.filter((r) => !change.includes(r)),
      });
      await client.invalidateQueries({ queryKey: ['studio'] });
      onMade(RATES);
    } catch (e) {
      setError(e instanceof SourceError ? (e.issues[0]?.message ?? e.message) : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-start gap-2 rounded-sd-sm bg-surface-2 p-3 text-sm sm:col-span-2">
      <p>{t('studio.rates.hint', lang)}</p>
      <RolePicks
        legend={t('studio.rates.who', lang)}
        name={t('studio.rates.who', lang)}
        hint={t('studio.pickRole', lang)}
        roles={roles}
        value={change}
        onChange={setChange}
      />
      <Button size="sm" disabled={!change.length} loading={busy} onClick={() => void make()}>
        {t('studio.rates.make', lang)}
      </Button>
      {error ? (
        <p role="alert" className="text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The plain settings of app.yaml (faz-19/02). */
export function AppEditor({ checked }: { checked: StudioDiagnostic[] }) {
  const { lang, source } = useApp();
  const { objects } = useSpecModel();
  const d = useStudioDraft('app.yaml', checked);
  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;
  const app = appSettings(d.text ?? '', lang);
  /** Objects that can hold rates. */
  const holders = objects
    .filter((o) =>
      Object.entries(RATE_FIELDS).every(([n, type]) =>
        o.fields.some((f) => f.name === n && f.type === type),
      ),
    )
    .map((o) => o.name);
  const needsRates = app.settings.currencies && !app.settings.rates && !holders.length;

  return (
    <section aria-label={t('studio.appSettings', lang)} className="flex flex-col gap-3">
      {d.bar}
      <fieldset
        disabled={d.pendingCheck}
        className={cn(CARD, 'grid grid-cols-1 gap-3 sm:grid-cols-2')}
        key={d.version}
      >
        <label className={STACK}>
          {t('studio.appLabel', lang)}
          <Input
            defaultValue={app.label}
            placeholder={app.labelFallback}
            onBlur={(e) => d.add(appOps(app, 'label', e.target.value, lang))}
          />
        </label>
        {APP_SETTINGS.filter((k) => k !== 'rates' || app.settings.currencies).map((k) => (
          <label key={k} className={STACK}>
            {t(`studio.app.${k}`, lang)}
            {k === 'timezone' ? (
              <Choice
                name={t('studio.app.timezone', lang)}
                value={app.settings.timezone}
                options={zones}
                empty="UTC"
                className="w-full"
                onChange={(v) => d.add(appOps(app, k, v, lang))}
              />
            ) : k === 'paper' ? (
              <Choice
                name={t('studio.app.paper', lang)}
                value={app.settings.paper}
                options={['Letter']}
                empty="A4"
                className="w-full"
                onChange={(v) => d.add(appOps(app, k, v, lang))}
              />
            ) : k === 'rates' ? (
              <Choice
                name={t('studio.app.rates', lang)}
                value={app.settings.rates}
                options={holders}
                empty="—"
                className="w-full"
                onChange={(v) => d.add(appOps(app, k, v, lang))}
              />
            ) : (
              <Input
                data-text={APP_TEXT_FORMS[k]}
                defaultValue={app.settings[k]}
                placeholder={PLACEHOLDERS[k] ?? ''}
                onBlur={(e) => d.add(appOps(app, k, e.target.value, lang))}
              />
            )}
          </label>
        ))}
        {needsRates && source.studioCreateObject ? (
          <MakeRates
            currencies={app.settings.currencies}
            onMade={(name) => d.add(appOps(app, 'rates', name, lang))}
          />
        ) : null}
        {Object.keys(app.roles).length ? (
          <fieldset className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3">
            <legend className="mb-1 text-sm font-medium">{t('studio.roleLabels', lang)}</legend>
            {Object.entries(app.roles).map(([r, l]) => (
              <label key={r} className={STACK}>
                <span className="font-mono">{r}</span>
                <Input
                  defaultValue={l.label}
                  placeholder={l.labelFallback || roleLabel(r)}
                  onBlur={(e) => d.add(roleOps(app, r, e.target.value, lang))}
                />
              </label>
            ))}
          </fieldset>
        ) : null}
        <fieldset className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3">
          <legend className="mb-1 text-sm font-medium">{t('studio.company', lang)}</legend>
          {COMPANY_SETTINGS.map((k) => (
            <label key={k} className={STACK}>
              {t(`studio.company.${k}`, lang)}
              <Input
                data-text={APP_TEXT_FORMS[k]}
                defaultValue={app.company[k]}
                placeholder={PLACEHOLDERS[k] ?? ''}
                onBlur={(e) => d.add(companyOps(app, k, e.target.value))}
              />
            </label>
          ))}
        </fieldset>
      </fieldset>
      <CheckList diagnostics={d.diagnostics} />
    </section>
  );
}
