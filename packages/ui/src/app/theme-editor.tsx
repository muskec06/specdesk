// SPDX-License-Identifier: AGPL-3.0-or-later
import { cn } from '../cn.js';
import { studioName } from '../model/studio-names.js';
import { CARD, STACK } from './studio-parts.js';
import {
  THEME_ACCENTS,
  THEME_DENSITIES,
  THEME_FONTS,
  THEME_NEUTRALS,
  THEME_RADII,
  THEME_SIDEBARS,
  accentHex,
  themeTokens,
  type ThemeDef,
} from '@specdesk/spec/browser';
import type { CSSProperties } from 'react';
import { Spinner } from '../components/feedback.js';
import { Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { themeOf, themeOps, type ThemeKey } from '../model/theme-editor.js';
import { CheckList } from './check-list.js';
import { useApp } from './context.js';
import { useStudioDraft } from './studio-draft.js';

const APP_FILE = 'app.yaml';
const CHOICES: Partial<Record<ThemeKey, readonly string[]>> = {
  neutral: THEME_NEUTRALS,
  radius: THEME_RADII,
  density: THEME_DENSITIES,
  font: THEME_FONTS,
  sidebar: THEME_SIDEBARS,
};

/** app.yaml `theme:` fields with a live light/dark preview (faz-12/01). */
export function ThemeEditor({ checked }: { checked: StudioDiagnostic[] }) {
  const { lang } = useApp();
  const d = useStudioDraft(APP_FILE, checked);
  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;
  const theme = themeOf(d.text ?? '');
  const set = (key: ThemeKey, value: string) => d.add(themeOps(theme, key, value));
  const preset = theme.accent && THEME_ACCENTS[theme.accent] ? theme.accent : '';
  const def = t('studio.themeDefault', lang);

  return (
    <section aria-label={t('studio.theme', lang)} className="flex flex-col gap-3">
      {d.bar}
      <fieldset
        disabled={d.pendingCheck}
        className={cn(CARD, 'grid grid-cols-1 gap-3 sm:grid-cols-2')}
        key={d.version}
      >
        <label className={STACK}>
          {t('studio.themeAccent', lang)}
          <span className="flex gap-1">
            <NativeSelect
              aria-label={t('studio.themeAccent', lang)}
              value={preset}
              onChange={(e) => set('accent', e.target.value)}
            >
              <option value="">{theme.accent && !preset ? theme.accent : def}</option>
              {Object.keys(THEME_ACCENTS).map((a) => (
                <option key={a} value={a}>
                  {studioName('theme', a, lang)}
                </option>
              ))}
            </NativeSelect>
            <Input
              aria-label={t('studio.themeHex', lang)}
              data-text="color"
              placeholder="#rrggbb"
              defaultValue={theme.accent && !preset ? theme.accent : ''}
              onBlur={(e) => e.target.value.trim() && set('accent', e.target.value)}
              className="w-28 font-mono"
            />
          </span>
        </label>
        {(['neutral', 'radius', 'density', 'font', 'sidebar'] as const).map((k) => (
          <label key={k} className={STACK}>
            {t(`studio.theme.${k}`, lang)}
            <NativeSelect value={theme[k] ?? ''} onChange={(e) => set(k, e.target.value)}>
              <option value="">{def}</option>
              {CHOICES[k]!.map((c) => (
                <option key={c} value={c}>
                  {studioName('theme', c, lang)}
                </option>
              ))}
            </NativeSelect>
          </label>
        ))}
        <label className={STACK}>
          {t('studio.theme.logo', lang)}
          <Input
            data-text="asset"
            placeholder="assets/logo.svg"
            defaultValue={theme.logo ?? ''}
            onBlur={(e) => set('logo', e.target.value)}
          />
        </label>
        <label className={STACK}>
          {t('studio.theme.logo_dark', lang)}
          <Input
            data-text="asset"
            placeholder="assets/logo-dark.svg"
            defaultValue={theme.logo_dark ?? ''}
            onBlur={(e) => set('logo_dark', e.target.value)}
          />
        </label>
        <label className={STACK}>
          {t('studio.theme.icon', lang)}
          <Input
            data-text="asset"
            placeholder="assets/icon.png"
            defaultValue={theme.icon ?? ''}
            onBlur={(e) => set('icon', e.target.value)}
          />
        </label>
      </fieldset>
      <CheckList diagnostics={d.diagnostics} />
      <ThemePreview theme={theme} />
    </section>
  );
}

/** The theme on sample controls, light and dark side by side, without touching the page. */
export function ThemePreview({ theme }: { theme: ThemeDef }) {
  const { lang } = useApp();
  // An invalid accent previews as the default; check reports TH001 for it.
  const { accent, ...rest } = theme;
  const safe: ThemeDef = accentHex(accent) ? theme : rest;
  const { light, dark } = themeTokens(safe);
  return (
    <div
      role="group"
      aria-label={t('studio.themePreview', lang)}
      className="grid grid-cols-1 gap-2 sm:grid-cols-2"
    >
      {(
        [
          ['light', light],
          ['dark', { ...light, ...dark }],
        ] as const
      ).map(([mode, tokens]) => (
        <div
          key={mode}
          data-preview={mode}
          style={tokens as CSSProperties}
          className="flex flex-col gap-2 rounded-sd border border-border bg-bg p-3 text-text"
        >
          <p className="text-xs text-muted">{t(`studio.theme.${mode}`, lang)}</p>
          <p className="rounded-sd-sm bg-nav p-2 text-sm text-nav-muted">
            <span className="block rounded-sd-sm bg-nav-active px-2 py-1 font-medium text-nav-on">
              {t('studio.theme.sidebar', lang)}
            </span>
          </p>
          <div className="flex flex-col gap-2 rounded-sd border border-border bg-surface p-3">
            <p className="font-semibold">{t('studio.themeSample', lang)}</p>
            <a className="text-sm text-accent underline">{t('studio.themeLink', lang)}</a>
            <div className="flex gap-2">
              <span className="rounded-sd-sm bg-accent px-3 py-1 text-sm text-accent-text">
                {t('action.save', lang)}
              </span>
              <span className="rounded-sd-sm bg-accent-soft px-3 py-1 text-sm text-accent">
                {t('studio.themeSoft', lang)}
              </span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
