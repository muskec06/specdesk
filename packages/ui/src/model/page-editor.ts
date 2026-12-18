// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio page editor (Phase 7/07a): the blocks of a dashboard or page in `views/_app.yaml`,
 * read from the file text and written back as patch ops.
 */
import { LineCounter, isMap, isScalar, isSeq, parseDocument, type Node } from 'yaml';
import { label as i18nLabel, type Lang } from '../i18n.js';
import type { PatchOp } from './object-editor.js';
import type { StudioDiagnostic } from './studio.js';

export const BLOCK_KINDS = ['text', 'kpi', 'chart', 'list', 'links'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

/** Settings the editor shows per block kind, in order (`label` is the block title). */
export const BLOCK_SETTINGS: Record<BlockKind, readonly string[]> = {
  text: ['text'],
  kpi: ['label', 'object', 'measure', 'filter', 'date', 'period', 'span'],
  chart: ['label', 'object', 'chart', 'group', 'by', 'measure', 'filter', 'span'],
  list: ['label', 'object', 'view', 'filter', 'limit', 'span'],
  links: ['links'],
};
const NUMBERS = new Set(['span', 'limit']);

export interface BlockRow {
  index: number;
  /** '' when the block has no single known kind (VW007). */
  kind: BlockKind | '';
  /** Settings as text by key: the label and the text in the language; links as `label | to` lines. */
  settings: Record<string, string>;
  /** Keys (and `links.<n>` labels) whose value is a language map: edits set this language. */
  maps: string[];
  line: number;
  endLine: number;
  problems: StudioDiagnostic[];
  /** A section or tabs block (faz-12/02): shown, moved and removed, edited in the source. */
  group?: { kind: 'section' | 'tabs'; label: string; count: number };
}

export interface PageInfo {
  name: string;
  type: string;
  label: string;
  labelMap: boolean;
  blocks: BlockRow[];
}

const text = (n: unknown): string =>
  isScalar(n) && n.value !== null && n.value !== undefined ? String(n.value) : '';
const inLang = (n: unknown, lang: Lang) =>
  isMap(n) ? i18nLabel(n.toJSON() as Record<string, string>, lang) : text(n);

/** Pages of `views/_app.yaml` by name. */
export function pageNames(source: string): string[] {
  const pages = parseDocument(source).get('pages', true);
  return isMap(pages) ? pages.items.map((p) => text(p.key)) : [];
}

/** One page with its blocks; undefined when it is not in the file. */
export function pageOf(
  source: string,
  name: string,
  lang: Lang = 'en',
  diagnostics: StudioDiagnostic[] = [],
): PageInfo | undefined {
  const lc = new LineCounter();
  const doc = parseDocument(source, { lineCounter: lc });
  const page = doc.getIn(['pages', name], true);
  if (!isMap(page)) return undefined;
  const blocks = page.get('blocks', true);
  const rows: BlockRow[] = [];
  if (isSeq(blocks))
    blocks.items.forEach((b, index) => {
      const node = b as Node;
      const start = node.range?.[0] ?? 0;
      const end = node.range?.[1] ?? start;
      const line = lc.linePos(start).line;
      const endLine = Math.max(line, lc.linePos(Math.max(start, end - 1)).line);
      const keys = isMap(b) ? b.items.map((p) => text(p.key)) : [];
      const kind =
        keys.length === 1 && (BLOCK_KINDS as readonly string[]).includes(keys[0]!)
          ? (keys[0] as BlockKind)
          : '';
      const settings: Record<string, string> = {};
      const maps: string[] = [];
      const body = kind && isMap(b) ? b.get(kind, true) : undefined;
      if (kind === 'text') {
        settings['text'] = inLang(body, lang);
        if (isMap(body)) maps.push('text');
      } else if (kind === 'links') {
        const items = isSeq(body) ? body.items : [];
        settings['links'] = items
          .map((l) =>
            isMap(l) ? `${inLang(l.get('label', true), lang)} | ${text(l.get('to', true))}` : '',
          )
          .join('\n');
        items.forEach((l, j) => {
          if (isMap(l) && isMap(l.get('label', true))) maps.push(`links.${j}`);
        });
      } else if (kind && isMap(body)) {
        for (const key of BLOCK_SETTINGS[kind]) {
          const v = body.get(key, true);
          settings[key] = inLang(v, lang);
          if (isMap(v)) maps.push(key);
        }
      }
      const row: BlockRow = {
        index,
        kind,
        settings,
        maps,
        line,
        endLine,
        problems: diagnostics.filter((d) => d.line >= line && d.line <= endLine),
      };
      const g = keys.length === 1 && isMap(b) ? b.get(keys[0]!, true) : undefined;
      if (keys[0] === 'section' && isMap(g)) {
        const inner = g.get('blocks', true);
        row.group = {
          kind: 'section',
          label: inLang(g.get('label', true), lang),
          count: isSeq(inner) ? inner.items.length : 0,
        };
      } else if (keys[0] === 'tabs' && isSeq(g)) {
        row.group = {
          kind: 'tabs',
          label: g.items
            .map((x) => (isMap(x) ? inLang(x.get('label', true), lang) : ''))
            .join(' | '),
          count: g.items.length,
        };
      }
      rows.push(row);
    });
  const lbl = page.get('label', true);
  return {
    name,
    type: text(page.get('type', true)),
    label: inLang(lbl, lang) || name,
    labelMap: isMap(lbl),
    blocks: rows,
  };
}

const bat = (page: string, i: number, rest = '') => `pages.${page}.blocks.${i}${rest}`;

/** Ops that set one setting of a block ('' removes it). */
export function blockOps(
  page: string,
  row: BlockRow,
  key: string,
  value: string,
  lang: Lang = 'en',
): PatchOp[] | string {
  if (!row.kind) return 'fix the block in the YAML source first';
  const v = key === 'text' || key === 'links' ? value.replace(/\s+$/, '') : value.trim();
  if (v === (row.settings[key] ?? '').replace(/\s+$/, '')) return [];
  if (row.kind === 'text') {
    if (!v) return 'a text block needs text';
    return [
      { at: bat(page, row.index, row.maps.includes('text') ? `.text.${lang}` : '.text'), set: v },
    ];
  }
  if (row.kind === 'links') return linkOps(page, row, v, lang);
  const at = bat(page, row.index, `.${row.kind}.${key}`);
  if (!v) return [{ at, remove: true }];
  if (NUMBERS.has(key)) {
    if (!/^\d+$/.test(v)) return `'${key}' must be a whole number`;
    return [{ at, set: Number(v) }];
  }
  return [{ at: row.maps.includes(key) ? `${at}.${lang}` : at, set: v }];
}

/** Links written as `label | to` lines: per changed line, appended and dropped items. */
function linkOps(page: string, row: BlockRow, value: string, lang: Lang): PatchOp[] | string {
  const parse = (s: string) =>
    s
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const i = l.lastIndexOf('|');
        return i < 0
          ? { label: l, to: '' }
          : { label: l.slice(0, i).trim(), to: l.slice(i + 1).trim() };
      });
  const next = parse(value);
  const cur = parse(row.settings['links'] ?? '');
  if (!next.length) return 'a links block needs a link';
  const bad = next.find((l) => !l.label || !l.to);
  if (bad) return `write each link as 'label | /route'`;
  const at = (j: number, rest = '') => bat(page, row.index, `.links.${j}${rest}`);
  const ops: PatchOp[] = [];
  next.forEach((l, j) => {
    const c = cur[j];
    if (!c) return ops.push({ at: bat(page, row.index, '.links.-'), set: l });
    // Labels of existing links are often language maps: set this language only.
    if (l.label !== c.label)
      ops.push({
        at: at(j, row.maps.includes(`links.${j}`) ? `.label.${lang}` : '.label'),
        set: l.label,
      });
    if (l.to !== c.to) ops.push({ at: at(j, '.to'), set: l.to });
  });
  for (let j = cur.length - 1; j >= next.length; j--) ops.push({ at: at(j), remove: true });
  return ops;
}

/** The first settings of a new block. */
export function newBlock(kind: BlockKind, object: string, lang: Lang = 'en'): unknown {
  const title = (en: string, tr: string) => (lang === 'tr' ? tr : en);
  switch (kind) {
    case 'text':
      return { text: title('New text', 'Yeni metin') };
    case 'links':
      return { links: [{ label: title('Home', 'Ana sayfa'), to: '/' }] };
    case 'kpi':
      return { kpi: { object, measure: 'count', label: title('Count', 'Sayı') } };
    case 'chart':
      return { chart: { object, chart: 'line', group: 'created_at', by: 'month' } };
    case 'list':
      return { list: { object, limit: 5 } };
  }
}

export function addBlockOps(
  page: string,
  kind: BlockKind,
  object: string,
  lang: Lang = 'en',
): PatchOp[] | string {
  if (kind !== 'text' && kind !== 'links' && !object) return `pick an object for the ${kind}`;
  return [{ at: `pages.${page}.blocks.-`, set: newBlock(kind, object, lang) }];
}

export const removeBlockOps = (page: string, info: PageInfo, i: number): PatchOp[] | string =>
  info.blocks.length > 1 ? [{ at: bat(page, i), remove: true }] : 'a page needs a block';

export const moveBlockOps = (page: string, i: number, by: number): PatchOp[] => [
  { at: bat(page, i), move: by },
];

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
  return [{ at: `pages.${n}`, set: { type, blocks: [newBlock('text', '', lang)] } }];
}

/** Text form of a page in the editor (D-044). */
export function renderPage(info: PageInfo): string {
  const lines = [`page ${info.name}: ${info.type} "${info.label}"`];
  for (const b of info.blocks) {
    const s = b.settings;
    let what: string;
    if (b.kind === 'text') what = JSON.stringify(s['text']!.split('\n')[0]);
    else if (b.kind === 'links') what = s['links']!.split('\n').join(' · ');
    else if (b.kind)
      what = BLOCK_SETTINGS[b.kind]
        .filter((k) => s[k])
        .map((k) => `${k}=${s[k]}`)
        .join(' ');
    else if (b.group)
      what =
        b.group.kind === 'section'
          ? `"${b.group.label}" (${b.group.count} blocks; edit in source)`
          : `${b.group.label} (${b.group.count} tabs; edit in source)`;
    else what = '?';
    lines.push(`  ${b.index + 1}. ${b.kind || b.group?.kind || 'unknown'} ${what}`);
    for (const p of b.problems) lines.push(`    ! ${p.line} ${p.code} ${p.message}`);
  }
  return lines.join('\n');
}
