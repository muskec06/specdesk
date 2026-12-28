// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Translatable texts of spec files (D-115): labels, titles, footers and page texts. The
 * checker warns about missing declared languages; `specdesk i18n` exports and imports them.
 */
import type { Diagnostic } from './diagnostics.js';
import type { PathSeg, SourceFile } from './source.js';
import { isPlainObject } from './util.js';

const TEXT_KEYS = new Set(['label', 'title', 'footer', 'text', 'intro', 'thanks', 'message']);
/** Maps whose keys are names (a field called `title` is not a text). */
const NAME_MAPS = new Set([
  'checks',
  'fields',
  'views',
  'transitions',
  'jobs',
  'permissions',
  'hooks',
  'forms',
  'signals',
  'set',
]);
const LANG = /^[a-z]{2}$/;

export interface TextEntry {
  path: PathSeg[];
  /** Language → text; a plain string is in the app's first language. */
  text: Record<string, string>;
  /** Written as a plain string, not a language map. */
  plain: boolean;
}

function isTextMap(v: unknown): v is Record<string, string> {
  return (
    isPlainObject(v) &&
    Object.keys(v).length > 0 &&
    Object.entries(v).every(([k, x]) => LANG.test(k) && typeof x === 'string')
  );
}

/**
 * Every translatable text of a parsed spec file, in document order. `base` is the language of
 * plain strings: the first of the app's `languages`, English without any (D-237).
 */
export function textEntries(data: unknown, base = 'en'): TextEntry[] {
  const out: TextEntry[] = [];
  const walk = (node: unknown, path: PathSeg[], names: boolean) => {
    const texts = !names && path.at(-1) === 'labels'; // every value is a text
    if (Array.isArray(node)) node.forEach((v, i) => walk(v, [...path, i], false));
    else if (isPlainObject(node))
      for (const [k, v] of Object.entries(node)) {
        // Notification titles and emails are templates in one language, not labels.
        if (k === 'notify' || (k === 'emails' && !names && !path.length)) continue;
        const isText = texts || (!names && TEXT_KEYS.has(k));
        if (isText && typeof v === 'string')
          out.push({ path: [...path, k], text: { [base]: v }, plain: true });
        else if (isText && isTextMap(v))
          out.push({ path: [...path, k], text: { ...v }, plain: false });
        else walk(v, [...path, k], NAME_MAPS.has(k));
      }
  };
  walk(data, [], false);
  return out;
}

/** IN001 warnings: texts that lack one of the app's declared languages. */
export function checkTranslations(files: readonly SourceFile[], languages: readonly string[]) {
  const out: Diagnostic[] = [];
  for (const src of files) {
    if (src.data === undefined) continue;
    for (const e of textEntries(src.data, languages[0])) {
      const missing = languages.filter((l) => !e.text[l]?.trim());
      if (!missing.length) continue;
      const { line, col } = src.at(e.path);
      const what = e.path
        .filter((p) => typeof p === 'string')
        .slice(-2)
        .join('.');
      out.push({
        file: src.path,
        line,
        col,
        code: 'IN001',
        message: `${what} has no ${missing.map((l) => `'${l}'`).join(', ')} text`,
      });
    }
  }
  return out;
}
