// SPDX-License-Identifier: AGPL-3.0-or-later
/** Studio theme editor (faz-12/01): app.yaml `theme:` as a draft and the ops that change it. */
import type { ThemeDef } from '@specdesk/spec/browser';
import { isMap, parseDocument } from 'yaml';
import type { PatchOp } from './object-editor.js';

export type ThemeKey = keyof ThemeDef;
export const THEME_KEYS: ThemeKey[] = [
  'accent',
  'neutral',
  'radius',
  'density',
  'sidebar',
  'font',
  'logo',
  'logo_dark',
  'icon',
];

/** The theme in app.yaml text; {} when there is none or the text does not parse. */
export function themeOf(text: string): ThemeDef {
  const doc = parseDocument(text);
  const node = doc.get('theme');
  if (!isMap(node)) return {};
  const out: Record<string, string> = {};
  for (const k of THEME_KEYS) {
    const v = node.get(k);
    if (typeof v === 'string') out[k] = v;
  }
  return out as ThemeDef;
}

/** Ops setting one theme key; an empty value removes it (and `theme` when nothing is left). */
export function themeOps(cur: ThemeDef, key: ThemeKey, value: string): PatchOp[] {
  const v = value.trim();
  if ((cur[key] ?? '') === v) return [];
  const has = Object.keys(cur).length > 0;
  if (!v) {
    const left = Object.keys(cur).filter((k) => k !== key);
    return left.length ? [{ at: `theme.${key}`, remove: true }] : [{ at: 'theme', remove: true }];
  }
  return has ? [{ at: `theme.${key}`, set: v }] : [{ at: 'theme', set: { [key]: v } }];
}
