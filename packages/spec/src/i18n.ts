// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Translatable texts of spec files (D-115): labels, titles, footers and page texts, and the names
 * the app makes itself where a label is left out (D-359). The checker warns about missing
 * declared languages; `specdesk i18n` exports and imports them.
 */
import type { Diagnostic } from './diagnostics.js';
import type { PathSeg, SourceFile } from './source.js';
import { humanize, isPlainObject } from './util.js';

const TEXT_KEYS = new Set([
  'label',
  'title',
  'subtitle',
  'footer',
  'text',
  'intro',
  'thanks',
  'message',
  'pattern_message',
  'subject',
  'why',
  'alt',
]);
/** Texts only beside another key: `group` of a menu, not the field a chart is grouped by. */
const TEXT_BESIDE: Record<string, string> = { group: 'items', section: 'fields', tab: 'fields' };
/** Maps whose keys are names (a field called `title` is not a text). */
const NAME_MAPS = new Set([
  'checks',
  'fields',
  'views',
  'transitions',
  'reminders',
  'emails',
  'jobs',
  'permissions',
  'hooks',
  'forms',
  'signals',
  'routes',
  'takes',
  'gives',
  'pages',
  'filters',
  'on',
  'set',
]);
const LANG = /^[a-z]{2}$/;

export interface TextEntry {
  path: PathSeg[];
  /** Language → text; a plain string is in the app's first language. */
  text: Record<string, string>;
  /** Written as a plain string, not a language map. */
  plain: boolean;
  /** Not in the file: the name the app makes of `value` (an option) or of the key itself. */
  made?: { value?: string };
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
    const texts = !names && ['labels', 'role_labels'].includes(String(path.at(-1))); // every value is a text
    if (Array.isArray(node)) node.forEach((v, i) => walk(v, [...path, i], false));
    else if (isPlainObject(node))
      for (const [k, v] of Object.entries(node)) {
        // Who signs a report: each item is a text.
        if (k === 'sign' && !names && Array.isArray(v)) {
          v.forEach((s: unknown, i) => {
            const at = [...path, k, i];
            if (typeof s === 'string') out.push({ path: at, text: { [base]: s }, plain: true });
            else if (isTextMap(s)) out.push({ path: at, text: { ...s }, plain: false });
          });
          continue;
        }
        const isText =
          texts ||
          (!names &&
            (TEXT_KEYS.has(k) ||
              (TEXT_BESIDE[k] !== undefined && Object.hasOwn(node, TEXT_BESIDE[k])) ||
              // Elsewhere a description is for who builds the app.
              (k === 'description' && path.at(-1) === 'section')));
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

/**
 * The names people read that the app makes itself, `purchase_order` -> "Purchase Order", because a
 * label was left out: each at the path its label would have. Hidden fields and forms, whose name
 * no screen shows, are not among them, nor is `list`, a word of the platform.
 */
export function madeNames(data: unknown, base = 'en'): TextEntry[] {
  const out: TextEntry[] = [];
  if (!isPlainObject(data)) return out;
  const map = (v: unknown) => (isPlainObject(v) ? v : {});
  const add = (path: PathSeg[], name: string, value?: string) =>
    out.push({
      path,
      text: { [base]: humanize(name) },
      plain: false,
      made: value === undefined ? {} : { value },
    });
  const named = (v: unknown, path: PathSeg[], name: string) => {
    if (map(v)['label'] === undefined) add([...path, 'label'], name);
  };
  const options = (v: unknown, path: PathSeg[]) => {
    const list = map(v)['options'];
    if (!Array.isArray(list)) return;
    list.forEach((o: unknown, i) => {
      const at = [...path, 'options', i];
      if (typeof o === 'string') {
        if (!isCode(o)) add([...at, 'label'], o, o);
      } else if (typeof map(o)['value'] === 'string') named(o, at, map(o)['value'] as string);
    });
  };
  const fields = (v: unknown, path: PathSeg[]) => {
    for (const [n, f] of Object.entries(map(v))) {
      if (map(f)['hidden'] === true) continue;
      named(f, [...path, n], n);
      options(f, [...path, n]);
      if (map(f)['type'] === 'table') fields(map(f)['fields'], [...path, n, 'fields']);
    }
  };
  const each = (key: string, skip: (v: unknown, name: string) => boolean = () => false) => {
    for (const [n, v] of Object.entries(map(data[key])))
      if (!skip(v, n)) {
        named(v, [key, n], n);
        options(v, [key, n]);
      }
  };
  if (typeof data['app'] === 'string') {
    named(data, [], data['app']);
    for (const r of Array.isArray(data['roles']) ? (data['roles'] as unknown[]) : [])
      if (typeof r === 'string' && map(data['role_labels'])[r] === undefined)
        add(['role_labels', r], r);
    for (const k of ['jobs', 'forms', 'signals']) each(k);
  } else if (isPlainObject(data['views']))
    each('views', (v, n) => n === 'list' || map(v)['type'] === 'form');
  else if (typeof data['object'] === 'string' || typeof data['extend'] === 'string') {
    if (typeof data['object'] === 'string') named(data, [], data['object']);
    fields(data['fields'], ['fields']);
    for (const [n, t] of Object.entries(map(map(data['workflow'])['transitions'])))
      named(t, ['workflow', 'transitions', n], n);
  }
  each('pages');
  return out;
}

/** The same in every language: `10`, `2.5`, `EUR`. */
const isCode = (option: string) =>
  !/\p{L}/u.test(option) || Intl.supportedValuesOf('currency').includes(option);

/** IN002: how many names no label puts in a further language, one line for each language. */
export function checkMadeNames(
  app: SourceFile,
  files: readonly SourceFile[],
  languages: readonly string[],
): Diagnostic[] {
  const root = app.path.replace(/[^\\/]*$/, '');
  const counts = files
    .map((f) => ({ file: f.path.replace(root, ''), n: madeNames(f.data).length }))
    .filter((c) => c.n)
    .sort((a, b) => b.n - a.n);
  const n = counts.reduce((sum, c) => sum + c.n, 0);
  if (!n) return [];
  const where = counts.slice(0, 3).map((c) => `${c.n} in ${c.file}`);
  if (counts.length > 3) where.push('...');
  return languages.slice(1).map((lang) => ({
    file: app.path,
    ...app.at(['languages']),
    code: 'IN002' as const,
    message: `${n} name${n === 1 ? ' has' : 's have'} no label, so none in '${lang}': ${where.join(', ')}`,
  }));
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
