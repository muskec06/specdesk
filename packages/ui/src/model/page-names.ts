// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the studio's frame needs of pages; the rest comes with the page editor (faz-34/01). */
import { isMap, isScalar, parseDocument } from 'yaml';
import type { Lang } from '../i18n.js';
import type { PatchOp } from './object-editor.js';

export function pageNames(source: string): string[] {
  const pages = parseDocument(source).get('pages', true);
  return isMap(pages)
    ? pages.items.map(({ key }) => String((isScalar(key) ? key.value : key) ?? ''))
    : [];
}

export const newText = (lang: Lang) => ({ text: lang === 'tr' ? 'Yeni metin' : 'New text' });

const NAME_RE = /^[a-z][a-z0-9_]*$/;

/** Ops for a new page with one text block. */
export function newPageOps(
  source: string,
  name: string,
  type: 'dashboard' | 'page',
  lang: Lang = 'en',
): PatchOp[] | string {
  const n = name.trim();
  if (!NAME_RE.test(n)) return 'use lower-case letters, digits and _ (start with a letter)';
  if (pageNames(source).includes(n)) return `'${n}' already exists`;
  return [{ at: `pages.${n}`, set: { type, blocks: [newText(lang)] } }];
}
