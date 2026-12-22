// SPDX-License-Identifier: AGPL-3.0-or-later
import { themeCss, type ThemeDef } from '@specdesk/spec/browser';
import { useLayoutEffect } from 'react';

const STYLE_ID = 'sd-app-theme';

/**
 * Puts the app theme (faz-12/01) into a <style> after tokens.css, so its `--sd-*` values win
 * for :root and dark mode alike; no theme removes it and the built-in tokens apply.
 */
export function applyTheme(theme: ThemeDef | undefined, doc: Document = document): void {
  let el = doc.getElementById(STYLE_ID);
  if (!theme) {
    el?.remove();
    return;
  }
  if (!el) {
    el = doc.createElement('style');
    el.id = STYLE_ID;
    doc.head.appendChild(el);
  }
  const css = themeCss(theme);
  if (el.textContent !== css) el.textContent = css;
}

/** Applies `theme` while the component is mounted (keyed on its content). */
export function useAppTheme(theme: ThemeDef | undefined): void {
  const key = theme ? JSON.stringify(theme) : '';
  // Before the first paint with it, so the default colors do not flash.
  useLayoutEffect(() => {
    applyTheme(key ? (JSON.parse(key) as ThemeDef) : undefined);
  }, [key]);
}
