// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `specdesk i18n export|import` (D-115): the app's texts as CSV (key, source, translation) so
 * translators work outside YAML; import writes through patchYaml, keeping lines and comments. Names
 * the app makes itself are among them (D-359): their labels are written on import.
 */
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { parseCsv } from '@specdesk/core';
import {
  formatDiagnostic,
  loadSpecDir,
  madeNames,
  textEntries,
  type TextEntry,
} from '@specdesk/spec';
import { parse } from 'yaml';
import type { CliResult } from './index.js';
import { patchYaml } from './mcp-write.js';

export const I18N_USAGE = [
  'usage: specdesk i18n export <dir> --lang <l> [--missing] [--out <file.csv>]',
  '       specdesk i18n import <dir> <file.csv> --lang <l> [--dry-run]',
  'CSV columns: key (file#path), source (default language), translation (<l>)',
].join('\n');

const usage = (msg: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `cli ${msg}\n${I18N_USAGE}`,
});

interface FileTexts {
  file: string;
  text: string;
  entries: TextEntry[];
}

/** The app's YAML spec files (relative paths) with their translatable texts. */
async function specTexts(
  dir: string,
  base: string,
  changed: Record<string, string> = {},
): Promise<FileTexts[]> {
  const rel: string[] = [];
  for (const name of ['app.yaml', 'app.yml']) if (existsSync(join(dir, name))) rel.push(name);
  for (const sub of ['objects', 'views'])
    if (existsSync(join(dir, sub)))
      rel.push(
        ...(await readdir(join(dir, sub)))
          .filter((n) => /\.ya?ml$/.test(n))
          .sort()
          .map((n) => `${sub}/${n}`),
      );
  return Promise.all(
    rel.map(async (file) => {
      const text = changed[join(dir, file)] ?? (await readFile(join(dir, file), 'utf8'));
      const data: unknown = parse(text);
      return { file, text, entries: [...textEntries(data, base), ...madeNames(data, base)] };
    }),
  );
}

const keyOf = (file: string, e: TextEntry) => `${file}#${e.path.join('.')}`;
const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const sourceOf = (e: TextEntry, lang: string) =>
  e.text[lang] ?? e.text['en'] ?? Object.values(e.text)[0] ?? '';

export async function i18nCommand(args: readonly string[]): Promise<CliResult> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        lang: { type: 'string' },
        missing: { type: 'boolean' },
        out: { type: 'string' },
        'dry-run': { type: 'boolean' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const { values: v, positionals: p } = parsed;
  const [cmd, dir, csvFile, ...extra] = p;
  if ((cmd !== 'export' && cmd !== 'import') || dir === undefined || extra.length)
    return usage('i18n needs export or import and an app directory');
  if (!v.lang || !/^[a-z]{2}$/.test(v.lang)) return usage('pass --lang <two-letter code>');
  const lang = v.lang;

  const loaded = await loadSpecDir(dir);
  if (!loaded.model) {
    const lines = loaded.diagnostics.slice(0, 20).map(formatDiagnostic);
    lines.push(`spec has ${loaded.diagnostics.length} error(s); run specdesk check`);
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  }
  const languages = loaded.model.app.languages ?? ['en'];
  const base = languages[0]!;
  if (lang === base) return usage(`'${lang}' is the default language; export another one`);
  const files = await specTexts(dir, base);

  if (cmd === 'export') {
    if (csvFile !== undefined) return usage('export takes no file; use --out <file.csv>');
    const rows = ['key,source,translation'];
    let n = 0;
    for (const f of files)
      for (const e of f.entries) {
        const tr = e.text[lang] ?? '';
        if (v.missing && tr.trim()) continue;
        rows.push([keyOf(f.file, e), sourceOf(e, base), tr].map(cell).join(','));
        n++;
      }
    const csv = `${rows.join('\n')}\n`;
    if (!v.out) return { code: 0, stdout: csv.trimEnd(), stderr: '' };
    await writeFile(v.out, csv);
    return { code: 0, stdout: `wrote ${v.out}: ${n} text(s), ${lang}`, stderr: '' };
  }

  // import
  if (csvFile === undefined) return usage('import needs the CSV file');
  const rows = parseCsv(await readFile(csvFile, 'utf8'));
  if (!Array.isArray(rows)) return { code: 1, stdout: `${csvFile} ${rows.message}`, stderr: '' };
  const [head, ...body] = rows;
  if (head?.cells.join(',') !== 'key,source,translation')
    return { code: 1, stdout: `${csvFile}:1 header must be key,source,translation`, stderr: '' };
  const byKey = new Map(files.flatMap((f) => f.entries.map((e) => [keyOf(f.file, e), { f, e }])));
  const ops = new Map<FileTexts, { at: string; set: unknown }[]>();
  const errors: string[] = [];
  let changed = 0;
  for (const r of body) {
    const [key = '', , tr = ''] = r.cells;
    const hit = byKey.get(key);
    if (!hit) {
      errors.push(`${csvFile}:${r.line} '${key}' is not a text of the app`);
      continue;
    }
    if (!tr.trim() || hit.e.text[lang] === tr) continue;
    const at = hit.e.path.join('.');
    const list = ops.get(hit.f) ?? [];
    // A plain string label becomes a language map: the string is the default language.
    const both = { [base]: sourceOf(hit.e, base), [lang]: tr };
    const value = hit.e.made?.value;
    list.push(
      value !== undefined
        ? { at: at.replace(/\.label$/, ''), set: { value, label: both } }
        : hit.e.plain || hit.e.made
          ? { at, set: both }
          : { at: `${at}.${lang}`, set: tr },
    );
    ops.set(hit.f, list);
    changed++;
  }
  if (errors.length) return { code: 1, stdout: errors.slice(0, 20).join('\n'), stderr: '' };
  const texts: Record<string, string> = {};
  for (const [f, list] of ops) {
    const out = patchYaml(f.text, list);
    if (typeof out !== 'string') return out;
    texts[join(dir, f.file)] = out;
  }
  const check = await loadSpecDir(dir, texts);
  if (!check.model) {
    const lines = check.diagnostics.slice(0, 20).map(formatDiagnostic);
    lines.push('nothing written: the translated spec does not check');
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  }
  if (!v['dry-run']) for (const [path, text] of Object.entries(texts)) await writeFile(path, text);
  const left = (await specTexts(dir, base, texts))
    .flatMap((f) => f.entries)
    .filter((e) => !e.text[lang]?.trim()).length;
  const verb = v['dry-run'] ? 'would write' : 'wrote';
  return {
    code: 0,
    stdout: `i18n ${lang}: ${verb} ${changed} text(s) in ${ops.size} file(s); ${left} still missing`,
    stderr: '',
  };
}
