// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio page editor (Phase 7/07a): the blocks of a dashboard or page in `views/_app.yaml`,
 * read from the file text and written back as patch ops.
 */
import { LineCounter, isMap, isScalar, isSeq, parseDocument, type Node } from 'yaml';
import { label as i18nLabel, type Lang } from '../i18n.js';
import { menuOf } from './menu-editor.js';
import { labelOps, labelText, type LabelText, type PatchOp } from './object-editor.js';
import type { StudioDiagnostic } from './studio.js';

export const BLOCK_KINDS = [
  'text',
  'kpi',
  'chart',
  'list',
  'links',
  'timeline',
  'activity',
  'progress',
  'compare',
  'image',
  'gallery',
  'record',
  'component',
  'section',
  'tabs',
] as const;
/** Kinds allowed inside a section or tab (VW014: no nesting). */
export const INNER_KINDS = BLOCK_KINDS.filter((k) => k !== 'section' && k !== 'tabs');
export type BlockKind = (typeof BLOCK_KINDS)[number];

/** Settings the editor shows per block kind, in order (`label` is the block title). */
export const BLOCK_SETTINGS: Record<BlockKind, readonly string[]> = {
  text: ['text'],
  kpi: [
    'label',
    'object',
    'measure',
    'filter',
    'date',
    'period',
    'better',
    'span',
    'span_md',
    'card',
  ],
  chart: [
    'label',
    'object',
    'chart',
    'group',
    'by',
    'measure',
    'filter',
    'span',
    'span_md',
    'card',
  ],
  list: ['label', 'object', 'view', 'filter', 'sort', 'limit', 'span', 'span_md', 'card'],
  links: ['links'],
  timeline: ['label', 'object', 'date', 'fields', 'filter', 'limit', 'span', 'span_md', 'card'],
  activity: ['label', 'object', 'limit', 'span', 'span_md', 'card'],
  progress: [
    'label',
    'object',
    'measure',
    'filter',
    'goal',
    'goal_filter',
    'span',
    'span_md',
    'card',
  ],
  compare: [
    'label',
    'object',
    'measure',
    'date',
    'period',
    'group',
    'better',
    'filter',
    'span',
    'span_md',
    'card',
  ],
  image: [
    'label',
    'src',
    'object',
    'field',
    'filter',
    'alt',
    'fit',
    'height',
    'to',
    'span',
    'span_md',
    'card',
  ],
  gallery: [
    'label',
    'images',
    'object',
    'field',
    'filter',
    'limit',
    'fit',
    'height',
    'span',
    'span_md',
    'card',
  ],
  record: [
    'label',
    'object',
    'id',
    'filter',
    'sort',
    'mine',
    'form',
    'fields',
    'history',
    'span',
    'span_md',
    'card',
  ],
  component: ['label', 'name', 'span', 'span_md', 'card'],
  section: ['label', 'description', 'columns', 'collapsible', 'collapsed', 'card'],
  tabs: [],
};
const NUMBERS = new Set(['span', 'span_md', 'limit', 'columns', 'history']);
const BOOLEANS = new Set(['card', 'collapsible', 'collapsed', 'band', 'mine', 'form']);
/** Comma lists in the editor, YAML lists in the file. */
const LISTS = new Set(['fields', 'roles']);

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
  /** Patch path of the block, e.g. `pages.home.blocks.3.section.blocks.0` (faz-12/02b). */
  path: string;
  /** Blocks in the same list (to refuse removing the last one). */
  siblings: number;
  /** Blocks of a section. */
  children?: BlockRow[];
  /** Tabs of a tabs block. */
  tabs?: TabRow[];
  /** Pictures of a gallery of assets. */
  images?: GalleryImage[];
}

export interface TabRow {
  index: number;
  path: string;
  label: string;
  labelMap: boolean;
  blocks: BlockRow[];
}

export interface PageInfo {
  name: string;
  type: string;
  label: string;
  labelMap: boolean;
  /** The label as written, to edit it in one language. */
  text: LabelText;
  /** Page settings as text: icon, columns, subtitle, band, cover, actions (`label | to` lines). */
  settings: Record<string, string>;
  /** Settings whose value is a language map (subtitle, actions.<n>). */
  maps: string[];
  blocks: BlockRow[];
}

/** Page settings the editor shows (faz-12/02b). */
export const PAGE_SETTINGS = [
  'icon',
  'roles',
  'columns',
  'subtitle',
  'band',
  'cover',
  'actions',
] as const;

const text = (n: unknown): string =>
  isScalar(n) && n.value !== null && n.value !== undefined ? String(n.value) : '';
const inLang = (n: unknown, lang: Lang) =>
  isMap(n) ? i18nLabel(n.toJSON() as Record<string, string>, lang) : text(n);

/** Pages of `views/_app.yaml` by name. */
/** A `roles` list as `a, b`; '' when everyone. */
const rolesOf = (n: unknown): string =>
  isSeq(n)
    ? n.items
        .map((r) => text(r))
        .filter(Boolean)
        .join(', ')
    : '';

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
  const rows = rowsOf(page.get('blocks', true), `pages.${name}.blocks`, lang, diagnostics, lc);
  const settings: Record<string, string> = {
    icon: text(page.get('icon', true)),
    columns: text(page.get('columns', true)),
    roles: rolesOf(page.get('roles', true)),
  };
  const maps: string[] = [];
  const header = page.get('header', true);
  if (isMap(header)) {
    const sub = header.get('subtitle', true);
    settings['subtitle'] = inLang(sub, lang);
    if (isMap(sub)) maps.push('subtitle');
    settings['band'] = text(header.get('band', true));
    settings['cover'] = text(header.get('cover', true));
    const actions = header.get('actions', true);
    settings['actions'] = linkLines(actions, lang, 'actions', maps);
  }
  const lbl = page.get('label', true);
  return {
    name,
    type: text(page.get('type', true)),
    label: inLang(lbl, lang) || name,
    labelMap: isMap(lbl),
    text: labelText(lbl, lang),
    settings,
    maps,
    blocks: rows,
  };
}

/** `label | to` lines of a links list; language-map labels are noted in `maps`. */
function linkLines(node: unknown, lang: Lang, key: string, maps: string[]): string {
  const items = isSeq(node) ? node.items : [];
  items.forEach((l, j) => {
    if (isMap(l) && isMap(l.get('label', true))) maps.push(`${key}.${j}`);
  });
  return items
    .map((l) =>
      isMap(l) ? `${inLang(l.get('label', true), lang)} | ${text(l.get('to', true))}` : '',
    )
    .join('\n');
}

/** Rows of a blocks list at `base` (a patch path), sections and tabs with their own rows. */
function rowsOf(
  blocks: unknown,
  base: string,
  lang: Lang,
  diagnostics: StudioDiagnostic[],
  lc: LineCounter,
): BlockRow[] {
  const rows: BlockRow[] = [];
  if (!isSeq(blocks)) return rows;
  const count = blocks.items.length;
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
    const path = `${base}.${index}`;
    const row: BlockRow = {
      index,
      kind,
      settings,
      maps,
      line,
      endLine,
      problems: [],
      path,
      siblings: count,
    };
    if (kind === 'text') {
      settings['text'] = inLang(body, lang);
      if (isMap(body)) maps.push('text');
    } else if (kind === 'links') {
      settings['links'] = linkLines(body, lang, 'links', maps);
    } else if (kind === 'tabs') {
      row.tabs = (isSeq(body) ? body.items : []).map((tab, j) => {
        const lbl = isMap(tab) ? tab.get('label', true) : undefined;
        return {
          index: j,
          path: `${path}.tabs.${j}`,
          label: inLang(lbl, lang),
          labelMap: isMap(lbl),
          blocks: isMap(tab)
            ? rowsOf(tab.get('blocks', true), `${path}.tabs.${j}.blocks`, lang, diagnostics, lc)
            : [],
        };
      });
    } else if (kind && isMap(body)) {
      for (const key of BLOCK_SETTINGS[kind]) {
        const v = body.get(key, true);
        if (key === 'images' && isSeq(v))
          row.images = v.items.map((i) => ({
            src: isMap(i) ? text(i.get('src', true)) : '',
            alt: labelText(isMap(i) ? i.get('alt', true) : undefined, lang),
            to: isMap(i) ? text(i.get('to', true)) : '',
          }));
        // Gallery assets: one src per line; the rest is in `images`.
        settings[key] =
          key === 'images' && isSeq(v)
            ? v.items.map((i) => (isMap(i) ? text(i.get('src', true)) : '')).join('\n')
            : isSeq(v)
              ? v.items.map(text).join(', ')
              : inLang(v, lang);
        if (isMap(v)) maps.push(key);
      }
      if (kind === 'section')
        row.children = rowsOf(
          body.get('blocks', true),
          `${path}.section.blocks`,
          lang,
          diagnostics,
          lc,
        );
    }
    // Messages go to the innermost row that holds their line.
    const inner = [...(row.children ?? []), ...(row.tabs ?? []).flatMap((t) => t.blocks)];
    row.problems = diagnostics.filter(
      (d) =>
        d.line >= line &&
        d.line <= endLine &&
        !inner.some((r) => d.line >= r.line && d.line <= r.endLine),
    );
    rows.push(row);
  });
  return rows;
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
  if (!row.kind || row.kind === 'tabs') return 'fix the block in the YAML source first';
  void page;
  const v = key === 'text' || key === 'links' ? value.replace(/\s+$/, '') : value.trim();
  if (v === (row.settings[key] ?? '').replace(/\s+$/, '')) return [];
  if (row.kind === 'text') {
    if (!v) return 'a text block needs text';
    return [{ at: `${row.path}${row.maps.includes('text') ? `.text.${lang}` : '.text'}`, set: v }];
  }
  if (row.kind === 'links') {
    if (!v) return 'a links block needs a link';
    return linkOps(`${row.path}.links`, row.settings['links'] ?? '', v, row.maps, 'links', lang);
  }
  if (key === 'images')
    return imageOps(`${row.path}.${row.kind}.images`, row.settings[key] ?? '', v);
  return settingOps(`${row.path}.${row.kind}.${key}`, key, v, row.maps.includes(key), lang);
}

/** A gallery picture's text and link (faz-19/03b). */
export interface GalleryImage {
  src: string;
  alt: LabelText;
  to: string;
}

/** Ops that change the text (in `lang`) or the link of picture `i`. */
export function pictureOps(
  row: BlockRow,
  i: number,
  next: { alt?: string; to?: string },
  lang: Lang = 'en',
): PatchOp[] {
  const cur = row.images![i]!;
  const at = `${row.path}.gallery.images.${i}`;
  const to = next.to?.trim();
  return [
    ...(next.alt === undefined ? [] : labelOps(`${at}.alt`, cur.alt, next.alt, lang)),
    ...(to === undefined || to === cur.to
      ? []
      : [to ? { at: `${at}.to`, set: to } : { at: `${at}.to`, remove: true }]),
  ];
}

/** Gallery assets, one src per line: entries keep their alt and to by position. */
function imageOps(at: string, current: string, value: string): PatchOp[] {
  const lines = (x: string) =>
    x
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  const was = lines(current);
  const next = lines(value);
  if (!next.length) return [{ at, remove: true }];
  if (!was.length) return [{ at, set: next.map((src) => ({ src })) }];
  const ops: PatchOp[] = [];
  next.forEach((src, i) => {
    if (i >= was.length) ops.push({ at: `${at}.${i}`, set: { src } });
    else if (src !== was[i]) ops.push({ at: `${at}.${i}.src`, set: src });
  });
  for (let j = was.length - 1; j >= next.length; j--) ops.push({ at: `${at}.${j}`, remove: true });
  return ops;
}

/** One setting: '' removes it, numbers and true/false are typed, maps set this language. */
function settingOps(
  at: string,
  key: string,
  v: string,
  map: boolean,
  lang: Lang,
): PatchOp[] | string {
  if (!v) return [{ at, remove: true }];
  if (NUMBERS.has(key)) {
    if (!/^\d+$/.test(v)) return `'${key}' must be a whole number`;
    return [{ at, set: Number(v) }];
  }
  if (LISTS.has(key))
    return [
      {
        at,
        set: v
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
      },
    ];
  if (key === 'goal' && /^\d+(\.\d+)?$/.test(v)) return [{ at, set: Number(v) }];
  if (BOOLEANS.has(key)) {
    if (v !== 'true' && v !== 'false') return `'${key}' is true or false`;
    return [{ at, set: v === 'true' }];
  }
  return [{ at: map ? `${at}.${lang}` : at, set: v }];
}

/** Ops for one page setting (faz-12/02b): columns and the header. */
export function pageOps(
  info: PageInfo,
  key: string,
  value: string,
  lang: Lang = 'en',
): PatchOp[] | string {
  if (key === 'label') return labelOps(`pages.${info.name}.label`, info.text, value, lang);
  const v = key === 'actions' ? value.replace(/\s+$/, '') : value.trim();
  if (v === (info.settings[key] ?? '').replace(/\s+$/, '')) return [];
  const page = `pages.${info.name}`;
  if (key === 'columns' || key === 'icon' || key === 'roles')
    return settingOps(`${page}.${key}`, key, v, false, lang);
  const hasHeader = ['subtitle', 'band', 'cover', 'actions'].some((k) => info.settings[k]);
  const left = ['subtitle', 'band', 'cover', 'actions'].filter(
    (k) => k !== key && info.settings[k],
  );
  if (!v && !left.length) return [{ at: `${page}.header`, remove: true }];
  if (key === 'actions') {
    if (!v) return [{ at: `${page}.header.actions`, remove: true }];
    if (!hasHeader || !info.settings['actions']) {
      const items = parseLinks(v);
      if (typeof items === 'string') return items;
      return [
        {
          at: hasHeader ? `${page}.header.actions` : `${page}.header`,
          set: hasHeader ? items : { actions: items },
        },
      ];
    }
    return linkOps(
      `${page}.header.actions`,
      info.settings['actions'] ?? '',
      v,
      info.maps,
      'actions',
      lang,
    );
  }
  if (!hasHeader) {
    const one = settingOps('x', key, v, false, lang);
    if (typeof one === 'string') return one;
    return [{ at: `${page}.header`, set: { [key]: one[0]!.set } }];
  }
  return settingOps(`${page}.header.${key}`, key, v, info.maps.includes(key), lang);
}

function parseLinks(value: string): { label: string; to: string }[] | string {
  const next = value
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.lastIndexOf('|');
      return i < 0
        ? { label: l, to: '' }
        : { label: l.slice(0, i).trim(), to: l.slice(i + 1).trim() };
    });
  if (next.find((l) => !l.label || !l.to)) return `write each link as 'label | /route'`;
  return next;
}

/** Links written as `label | to` lines at `at`: per changed line, appended and dropped items. */
function linkOps(
  at: string,
  current: string,
  value: string,
  maps: string[],
  key: string,
  lang: Lang,
): PatchOp[] | string {
  const next = parseLinks(value);
  if (typeof next === 'string') return next;
  const cur = parseLinks(current);
  const was = typeof cur === 'string' ? [] : cur;
  const ops: PatchOp[] = [];
  next.forEach((l, j) => {
    const c = was[j];
    if (!c) return ops.push({ at: `${at}.-`, set: l });
    // Labels of existing links are often language maps: set this language only.
    if (l.label !== c.label)
      ops.push({
        at: `${at}.${j}${maps.includes(`${key}.${j}`) ? `.label.${lang}` : '.label'}`,
        set: l.label,
      });
    if (l.to !== c.to) ops.push({ at: `${at}.${j}.to`, set: l.to });
  });
  for (let j = was.length - 1; j >= next.length; j--) ops.push({ at: `${at}.${j}`, remove: true });
  return ops;
}

/** The first settings of a new block. */
export function newBlock(
  kind: BlockKind,
  object: string,
  lang: Lang = 'en',
  /** The object's attachment field, for image and gallery. */
  field = 'image',
): unknown {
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
    case 'timeline':
      return { timeline: { object, date: 'created_at', limit: 10 } };
    case 'activity':
      return { activity: { object, limit: 10 } };
    case 'progress':
      return { progress: { object, measure: 'count', goal: 10 } };
    case 'compare':
      return { compare: { object, date: 'created_at', period: 'month' } };
    case 'image':
      return { image: { object, field, fit: 'cover' } };
    case 'gallery':
      return { gallery: { object, field, limit: 8 } };
    case 'record':
      return { record: { object, mine: true } };
    case 'component':
      // `object` carries the component name here; props are written in the YAML source.
      return { component: { name: object } };
    case 'section':
      return {
        section: {
          label: title('New section', 'Yeni bölüm'),
          blocks: [newBlock('text', '', lang)],
        },
      };
    case 'tabs':
      return { tabs: [newTab(1, lang)] };
  }
}

const newTab = (n: number, lang: Lang) => ({
  label: lang === 'tr' ? `Sekme ${n}` : `Tab ${n}`,
  blocks: [newBlock('text', '', lang)],
});

export function addBlockOps(
  page: string,
  kind: BlockKind,
  object: string,
  lang: Lang = 'en',
  /** Blocks list to add to (a section's or tab's); default: the page's. */
  container = `pages.${page}.blocks`,
  /** The object's attachment field, for image and gallery. */
  field?: string,
): PatchOp[] | string {
  if (kind === 'component' && !object) return 'pick a component';
  if (!['text', 'links', 'section', 'tabs'].includes(kind) && !object)
    return `pick an object for the ${kind}`;
  if (container !== `pages.${page}.blocks` && (kind === 'section' || kind === 'tabs'))
    return 'sections and tabs go at the top of the page';
  return [{ at: `${container}.-`, set: newBlock(kind, object, lang, field) }];
}

/** Remove a block anywhere; the last block of a list stays. */
export const removeRowOps = (row: BlockRow): PatchOp[] | string =>
  row.siblings > 1 ? [{ at: row.path, remove: true }] : 'a page, section or tab needs a block';

export const moveRowOps = (row: BlockRow, by: number): PatchOp[] => [{ at: row.path, move: by }];

/** Tabs of a tabs block (faz-12/02b). */
export function tabOps(
  row: BlockRow,
  action: 'add' | 'remove' | 'up' | 'down' | 'rename',
  index = 0,
  value = '',
  lang: Lang = 'en',
): PatchOp[] | string {
  const tabs = row.tabs ?? [];
  const at = `${row.path}.tabs`;
  switch (action) {
    case 'add':
      return [{ at: `${at}.-`, set: newTab(tabs.length + 1, lang) }];
    case 'remove':
      return tabs.length > 1 ? [{ at: `${at}.${index}`, remove: true }] : 'tabs need a tab';
    case 'up':
    case 'down':
      return [{ at: `${at}.${index}`, move: action === 'up' ? -1 : 1 }];
    case 'rename': {
      const v = value.trim();
      const tab = tabs[index];
      if (!tab || v === tab.label) return [];
      if (!v) return 'a tab needs a label';
      return [{ at: `${at}.${index}.label${tab.labelMap ? `.${lang}` : ''}`, set: v }];
    }
  }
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

/** Ops that delete a page and take it off the menu; a group left empty goes too. */
export function removePageOps(source: string, name: string): PatchOp[] {
  const item = `page:${name}`;
  const menu = menuOf(source) ?? [];
  const left = menu
    .map((g, i) => ({ i, items: g.items.filter((x) => x !== item), had: g.items.length }))
    .filter((g) => g.items.length !== g.had);
  const gone = left.filter((g) => !g.items.length);
  const pages = pageNames(source);
  return [
    { at: pages.length > 1 ? `pages.${name}` : 'pages', remove: true },
    ...left.filter((g) => g.items.length).map((g) => ({ at: `menu.${g.i}.items`, set: g.items })),
    ...(gone.length === menu.length && menu.length
      ? [{ at: 'menu', remove: true }]
      : gone.reverse().map((g) => ({ at: `menu.${g.i}`, remove: true }))),
  ];
}

/** Text form of a page in the editor (D-044); sections and tabs indent their blocks. */
export function renderPage(info: PageInfo): string {
  const set = PAGE_SETTINGS.filter((k) => info.settings[k]).map((k) =>
    k === 'actions'
      ? `actions=${info.settings[k]!.split('\n').join(' · ')}`
      : `${k}=${info.settings[k]}`,
  );
  const lines = [
    `page ${info.name}: ${info.type} "${info.label}"${set.length ? ` ${set.join(' ')}` : ''}`,
  ];
  const row = (b: BlockRow, pad: string) => {
    const s = b.settings;
    let what: string;
    if (b.kind === 'text') what = JSON.stringify(s['text']!.split('\n')[0]);
    else if (b.kind === 'links') what = s['links']!.split('\n').join(' · ');
    else if (b.kind === 'tabs') what = `(${b.tabs?.length ?? 0})`;
    else if (b.kind)
      what = BLOCK_SETTINGS[b.kind]
        .filter((k) => s[k])
        .map((k) => `${k}=${s[k]!.split('\n').join(' · ')}`)
        .join(' ');
    else what = '?';
    lines.push(`${pad}${b.index + 1}. ${b.kind || 'unknown'} ${what}`.trimEnd());
    for (const p of b.problems) lines.push(`${pad}  ! ${p.line} ${p.code} ${p.message}`);
    for (const c of b.children ?? []) row(c, `${pad}   `);
    for (const t of b.tabs ?? []) {
      lines.push(`${pad}   tab ${t.index + 1} "${t.label}"`);
      for (const c of t.blocks) row(c, `${pad}     `);
    }
  };
  for (const b of info.blocks) row(b, '  ');
  return lines.join('\n');
}
