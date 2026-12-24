// SPDX-License-Identifier: AGPL-3.0-or-later
import { zoneNames } from '@specdesk/spec/browser';
import { Spinner } from '../components/feedback.js';
import { Input } from '../components/fields.js';
import { t } from '../i18n.js';
import {
  APP_SETTINGS,
  APP_TEXT_FORMS,
  COMPANY_SETTINGS,
  appOps,
  appSettings,
  companyOps,
} from '../model/app-editor.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { CheckList } from './check-list.js';
import { Choice } from './choice.js';
import { useApp } from './context.js';
import { useStudioDraft } from './studio-draft.js';

const PLACEHOLDERS: Record<string, string> = {
  roles: 'manager, clerk',
  languages: 'en, tr',
  currency: 'EUR',
  offline: '7',
  keep_deleted: '90',
  logo: 'assets/logo.svg',
};

const zones = zoneNames().filter((z) => z.includes('/'));

/** The plain settings of app.yaml (faz-19/02). */
export function AppEditor({ checked }: { checked: StudioDiagnostic[] }) {
  const { lang } = useApp();
  const d = useStudioDraft('app.yaml', checked);
  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;
  const app = appSettings(d.text ?? '', lang);

  return (
    <section aria-label={t('studio.appSettings', lang)} className="flex flex-col gap-3">
      <h3 className="font-semibold">{t('studio.appSettings', lang)}</h3>
      {d.bar}
      <fieldset
        disabled={d.pendingCheck}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        key={d.version}
      >
        <label className="flex flex-col gap-1 text-sm">
          {t('studio.appLabel', lang)}
          <Input
            defaultValue={app.label}
            placeholder={app.labelFallback}
            onBlur={(e) => d.add(appOps(app, 'label', e.target.value, lang))}
          />
        </label>
        {APP_SETTINGS.map((k) => (
          <label key={k} className="flex flex-col gap-1 text-sm">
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
        <fieldset className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3">
          <legend className="mb-1 text-sm font-medium">{t('studio.company', lang)}</legend>
          {COMPANY_SETTINGS.map((k) => (
            <label key={k} className="flex flex-col gap-1 text-sm">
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
