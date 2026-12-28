// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio page editor (Phase 7/07a): the blocks of a dashboard or page in `views/_app.yaml`,
 * read from the file text and written back as patch ops.
 */
import { LineCounter, isMap, isScalar, isSeq, parseDocument, type Node } from 'yaml';
import type { Marks, SignalDef, SpecModel } from '@specdesk/spec/browser';
import { label as i18nLabel, type Lang } from '../i18n.js';
import { filterRows, type FilterRow } from './page-filter-editor.js';
import { menuOf } from './menu-editor.js';
import {
  labelOps,
  labelText,
  plainText,
  servedText,
  type LabelText,
  type PatchOp,
} from './object-editor.js';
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
  'status',
  'attention',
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
    'signal',
    'key',
    'measure',
    'filter',
    'date',
    'period',
    'running',
    'before',
    'better',
    'marks',
    'span',
    'span_md',
    'card',
  ],
  chart: [
    'label',
    'object',
    'signal',
    'key',
    'chart',
    'group',
    'by',
    'stack',
    'beside',
    'steps',
    'x',
    'y',
    'measure',
    'filter',
    'limit',
    'running',
    'before',
    'marks',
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
  status: ['label', 'object', 'field', 'filter', 'span', 'span_md', 'card'],
  attention: ['label', 'from', 'limit', 'span', 'span_md', 'card'],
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
/** Settings typed in a form of their own, by the form's name (studio-coverage.test.ts). */
export const BLOCK_TEXT_FORMS: Record<string, string> = {
  text: 'markdown',
  src: 'asset',
  cover: 'asset',
  id: 'record',
};
const NUMBERS = new Set(['span', 'span_md', 'limit', 'columns', 'history']);
const BOOLEANS = new Set(['card', 'collapsible', 'collapsed', 'band', 'mine', 'form', 'running']);
/** Comma lists in the editor, YAML lists in the file. */
const LISTS = new Set(['fields', 'roles', 'steps']);

/** Settings that only some charts take (D-321); the others are for all. */
const GROUPED = ['group', 'by', 'stack', 'beside', 'measure', 'limit', 'running', 'before'];
const ONLY: Record<string, readonly string[]> = { funnel: ['steps'], scatter: ['x', 'y'] };

/** Whether a chart of this kind has the setting. */
export function chartTakes(chart: string | undefined, key: string): boolean {
  const own = ONLY[chart ?? ''];
  return own
    ? own.includes(key) || !(GROUPED.includes(key) || Object.values(ONLY).flat().includes(key))
    : !Object.values(ONLY).flat().includes(key);
}

/** Settings only a block of a signal has, and those it shares with a block of records (faz-33/04b). */
const LIVE = ['signal', 'key', 'marks'];
const SHARED = ['label', 'filter', 'span', 'span_md', 'card'];
/** Charts that show signals. */
export const LIVE_CHARTS = ['bar', 'hbar', 'line'];

/** Whether a block with these settings has the setting `key`. */
export function blockTakes(
  kind: BlockKind,
  settings: Record<string, string>,
  key: string,
  signal?: Pick<SignalDef, 'of' | 'type'>,
): boolean {
  if (kind !== 'kpi' && kind !== 'chart') return true;
  if (!settings['signal'])
    return !LIVE.includes(key) && (kind === 'kpi' || chartTakes(settings['chart'], key));
  const one = kind === 'kpi' || settings['chart'] === 'line';
  if (key === 'key') return one && !signal?.of;
  if (key === 'limit') return !one;
  if (key === 'filter') return !signal || signal.of !== undefined;
  if (key === 'marks') return !signal || signal.type === 'int' || signal.type === 'decimal';
  return key === 'signal' || SHARED.includes(key) || (kind === 'chart' && key === 'chart');
}

/** What a kpi or chart shows, in one choice: an object, or `signal:<name>`. */
export const sourceOf = (row: BlockRow): string =>
  row.settings['signal'] ? `signal:${row.settings['signal']}` : (row.settings['object'] ?? '');

/** Ops that let a kpi or chart show `to` (an object or `signal:<name>`), with what fits both. */
export function sourceSwitchOps(
  row: BlockRow,
  to: string,
  signals: readonly SignalDef[],
): PatchOp[] {
  if (to === sourceOf(row) || (row.kind !== 'kpi' && row.kind !== 'chart')) return [];
  const { kind, settings: s } = row;
  const at = (k: string) => `${row.path}.${kind}.${k}`;
  const of = (source: string) =>
    source.startsWith('signal:') ? signals.find((x) => `signal:${x.name}` === source)?.of : source;
  const signal = to.startsWith('signal:') ? to.slice(7) : '';
  const next: Record<string, string> = signal ? { signal } : { object: to };
  const add: Record<string, unknown> = { ...next };
  if (kind === 'chart')
    next['chart'] = signal && !LIVE_CHARTS.includes(s['chart'] ?? '') ? 'bar' : (s['chart'] ?? '');
  if (next['chart'] && next['chart'] !== s['chart']) add['chart'] = next['chart'];
  if (!signal && s['signal'])
    Object.assign(
      add,
      kind === 'kpi' ? { measure: 'count' } : { group: 'created_at', by: 'month' },
    );
  const def = signals.find((x) => x.name === signal);
  const lost = Object.keys(s).filter(
    (k) =>
      s[k] &&
      !(k in add) &&
      (!blockTakes(kind, next, k, def) ||
        (k === 'filter' && of(to) !== of(sourceOf(row))) ||
        // The words of a new block say nothing of a signal.
        (k === 'label' && signal && ['Count', 'Sayı'].includes(s[k]))),
  );
  return [
    ...lost.map((k) => ({ at: at(k), remove: true as const })),
    ...Object.entries(add).map(([k, set]) => ({ at: at(k), set })),
  ];
}

/** Ops for the limits of a signal's number. */
export const marksOps = (row: BlockRow, marks: Marks | undefined): PatchOp[] => {
  const at = `${row.path}.${row.kind}.marks`;
  return [marks ? { at, set: marks } : { at, remove: true }];
};

export interface BlockRow {
  index: number;
  /** '' when the block has no single known kind (VW007). */
  kind: BlockKind | '';
  /** Settings as text by key: the label and the text in the language; links as `label | to` lines. */
  settings: Record<string, string>;
  /** Keys whose value is a language map: edits set this language. */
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
  /** Sources of an attention block. */
  sources?: SourceRow[];
  /** Links of a links block. */
  links?: LinkRow[];
  /** Limits of a signal's number. */
  marks?: Marks;
}

/** One source of an `attention` block (faz-32/03). */
export interface SourceRow {
  path: string;
  object: string;
  kind: 'where' | 'report' | 'approvals';
  why: LabelText;
  where: string;
  report: string;
  tone: string;
  sort: string;
  show: string[];
}

/** One link of a links block or a page action (faz-21/05). */
export interface LinkRow {
  path: string;
  text: LabelText;
  to: string;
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
  /** Settings whose value is a language map (subtitle). */
  maps: string[];
  /** Links in the page's header. */
  actions: LinkRow[];
  /** One choice for the blocks below (faz-30/02b). */
  filters: FilterRow[];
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
  let actions: LinkRow[] = [];
  const header = page.get('header', true);
  if (isMap(header)) {
    const sub = header.get('subtitle', true);
    settings['subtitle'] = inLang(sub, lang);
    if (isMap(sub)) maps.push('subtitle');
    settings['band'] = text(header.get('band', true));
    settings['cover'] = text(header.get('cover', true));
    actions = linksOf(header.get('actions', true), `pages.${name}.header.actions`, lang);
    settings['actions'] = linkLines(actions);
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
    actions,
    filters: filterRows(page, lang, diagnostics, lc),
    blocks: rows,
  };
}

/** The links at `at` (a patch path). */
const linksOf = (node: unknown, at: string, lang: Lang): LinkRow[] =>
  (isSeq(node) ? node.items : []).map((l, i) => ({
    path: `${at}.${i}`,
    text: labelText(isMap(l) ? l.get('label', true) : undefined, lang),
    to: isMap(l) ? text(l.get('to', true)) : '',
  }));
const sourcesOf = (node: unknown, at: string, lang: Lang): SourceRow[] =>
  (isSeq(node) ? node.items : []).map((s, i) => {
    const get = (k: string) => (isMap(s) ? s.get(k, true) : undefined);
    const show = get('show');
    return {
      path: `${at}.${i}`,
      object: text(get('object')),
      kind: get('report') ? 'report' : get('approvals') ? 'approvals' : 'where',
      why: labelText(get('why'), lang),
      where: text(get('where')),
      report: text(get('report')),
      tone: text(get('tone')),
      sort: text(get('sort')),
      show: isSeq(show) ? show.items.map((x) => text(x)).filter(Boolean) : [],
    };
  });

/** A source that finds something in every object: what nobody touched today. */
const newSource = (object: string, lang: Lang) => ({
  object,
  where: 'updated_at[lt]=$today',
  why: lang === 'tr' ? 'Bugün dokunulmadı' : 'Not touched today',
});

export const addSourceOps = (row: BlockRow, object: string, lang: Lang): PatchOp[] => [
  { at: `${row.path}.attention.from.-`, set: newSource(object, lang) },
];

export function sourceOps(
  row: SourceRow,
  key: 'where' | 'report' | 'tone' | 'sort' | 'show',
  value: string,
): PatchOp[] {
  if (value === (key === 'show' ? row.show.join(', ') : row[key])) return [];
  const at = `${row.path}.${key}`;
  if (!value) return [{ at, remove: true }];
  return [{ at, set: key === 'show' ? value.split(', ') : value }];
}

/** Another kind of source for the same object, with the reason it had. */
export function sourceKindOps(
  row: SourceRow,
  kind: SourceRow['kind'],
  report: string | undefined,
  lang: Lang,
): PatchOp[] {
  if (kind === row.kind) return [];
  const fresh = newSource(row.object, lang);
  const gone = { where: ['where', 'sort', 'show'], report: ['report'], approvals: ['approvals'] };
  return [
    ...gone[row.kind]
      .filter((k) => k === row.kind || (k === 'sort' ? row.sort : row.show.length))
      .map((k) => ({ at: `${row.path}.${k}`, remove: true as const })),
    ...(kind === 'report' && row.tone ? [{ at: `${row.path}.tone`, remove: true as const }] : []),
    {
      at: `${row.path}.${kind}`,
      set: kind === 'where' ? fresh.where : kind === 'report' ? (report ?? '') : true,
    },
    // The first words of a new source say nothing of another kind.
    ...(kind !== 'where' && row.why.label === fresh.why
      ? [{ at: `${row.path}.why`, remove: true as const }]
      : []),
    ...(kind === 'where' && !row.why.label && !row.why.labelFallback
      ? [{ at: `${row.path}.why`, set: fresh.why }]
      : []),
  ];
}

const linkLines = (links: LinkRow[]): string =>
  links.map((l) => `${l.text.label || l.text.labelFallback} | ${l.to}`).join('\n');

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
      row.links = linksOf(body, `${path}.links`, lang);
      settings['links'] = linkLines(row.links);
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
        if (key === 'from') {
          row.sources = sourcesOf(v, `${path}.attention.from`, lang);
          settings[key] = row.sources.map((s) => s.object).join(', ');
          continue;
        }
        if (key === 'marks') {
          row.marks = isMap(v) ? (v.toJSON() as Marks) : {};
          settings[key] = Object.entries(row.marks)
            .map((m) => m.join(' '))
            .join(', ');
          continue;
        }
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
  if (!row.kind || row.kind === 'tabs' || row.kind === 'links')
    return 'fix the block in the YAML source first';
  void page;
  const v = key === 'text' ? value.replace(/\s+$/, '') : value.trim();
  if (v === (row.settings[key] ?? '').replace(/\s+$/, '')) return [];
  if (row.kind === 'text') {
    if (!v) return 'a text block needs text';
    return [{ at: `${row.path}${row.maps.includes('text') ? `.text.${lang}` : '.text'}`, set: v }];
  }
  const ops = settingOps(`${row.path}.${row.kind}.${key}`, key, v, row.maps.includes(key), lang);
  if (row.kind !== 'chart' || key !== 'chart' || typeof ops === 'string') return ops;
  // What the new kind of chart does not take would only be refused.
  const lost = Object.keys(row.settings).filter(
    (k) => row.settings[k] && !blockTakes('chart', { ...row.settings, chart: v }, k),
  );
  return [...ops, ...lost.map((k) => ({ at: `${row.path}.chart.${k}`, remove: true as const }))];
}

/** A gallery picture's text and link (faz-19/03b). */
export interface GalleryImage {
  src: string;
  alt: LabelText;
  to: string;
}

/** Ops that change the file, the text (in `lang`) or the link of picture `i`. */
export function pictureOps(
  row: BlockRow,
  i: number,
  next: { src?: string; alt?: string; to?: string },
  lang: Lang = 'en',
): PatchOp[] {
  const cur = row.images![i]!;
  const at = `${row.path}.gallery.images.${i}`;
  const to = next.to?.trim();
  const src = next.src?.trim();
  return [
    ...(src && src !== cur.src ? [{ at: `${at}.src`, set: src }] : []),
    ...(next.alt === undefined ? [] : labelOps(`${at}.alt`, cur.alt, next.alt, lang)),
    ...(to === undefined || to === cur.to
      ? []
      : [to ? { at: `${at}.to`, set: to } : { at: `${at}.to`, remove: true }]),
  ];
}

/** Adds a picture from the app's assets to a gallery, moves it or takes it away. */
export function pictureListOps(
  row: BlockRow,
  change: { add: string } | { move: number; by: number } | { remove: number },
): PatchOp[] {
  const at = `${row.path}.gallery.images`;
  const n = row.images?.length ?? 0;
  if ('add' in change) {
    const src = change.add.trim();
    if (!src) return [];
    return [n ? { at: `${at}.-`, set: { src } } : { at, set: [{ src }] }];
  }
  if ('move' in change) return [{ at: `${at}.${change.move}`, move: change.by }];
  return [{ at: n > 1 ? `${at}.${change.remove}` : at, remove: true }];
}

/** Ops that change the label (in `lang`) or the target of a link. */
export function linkOps(
  row: LinkRow,
  next: { label?: string; to?: string },
  lang: Lang = 'en',
): PatchOp[] | string {
  if (next.label !== undefined && !next.label.trim() && !row.text.labelFallback)
    return 'a link needs a label';
  return [
    ...(next.label === undefined ? [] : labelOps(`${row.path}.label`, row.text, next.label, lang)),
    ...(!next.to?.trim() || next.to.trim() === row.to
      ? []
      : [{ at: `${row.path}.to`, set: next.to.trim() }]),
  ];
}

/** A link as it goes into the file. */
export interface NewLink {
  label: string | Record<string, string>;
  to: string;
}

/** Where a link can lead in the app, by group, and the label a new link starts with. */
export function linkTargets(
  model: Pick<SpecModel, 'objects' | 'pages' | 'views'>,
  lang: Lang,
): { group: 'page' | 'object' | 'view' | 'new'; to: string; label: string; link: NewLink }[] {
  const one = (
    group: 'page' | 'object' | 'view' | 'new',
    to: string,
    map: Record<string, string>,
  ) => ({
    group,
    to,
    label: i18nLabel(map, lang),
    link: { label: plainText(map) ?? to, to },
  });
  const objects = model.objects;
  return [
    ...(model.pages ?? []).map((p) => one('page', `/p/${p.name}`, servedText(p.label))),
    ...objects.map((o) => one('object', `/${o.name}`, servedText(o.label))),
    ...(model.views ?? [])
      .filter((v) => ['kanban', 'calendar', 'tree', 'gantt', 'report'].includes(v.type))
      .map((v) => one('view', `/${v.object}/views/${v.name}`, servedText(v.label))),
    ...objects.map((o) =>
      one(
        'new',
        `/${o.name}/new`,
        Object.fromEntries(
          Object.entries(servedText(o.label)).map(([k, v]) => [
            k,
            `${k === 'tr' ? 'Yeni' : 'New'} ${v}`,
          ]),
        ),
      ),
    ),
  ];
}

/** Adds a link to a links block. */
export const addLinkOps = (row: BlockRow, link: NewLink): PatchOp[] => [
  { at: `${row.path}.links.-`, set: link },
];

/** Adds an action to the page's header, which may not be there yet. */
export function addActionOps(info: PageInfo, link: NewLink): PatchOp[] {
  const header = `pages.${info.name}.header`;
  if (info.actions.length) return [{ at: `${header}.actions.-`, set: link }];
  return HEADER.some((k) => info.settings[k])
    ? [{ at: `${header}.actions`, set: [link] }]
    : [{ at: header, set: { actions: [link] } }];
}

/** Takes an action away; the last one with its list, and with a header left empty. */
export const removeActionOps = (info: PageInfo, i: number): PatchOp[] => {
  const header = `pages.${info.name}.header`;
  if (info.actions.length > 1) return [{ at: `${header}.actions.${i}`, remove: true }];
  const left = HEADER.some((k) => k !== 'actions' && info.settings[k]);
  return [{ at: left ? `${header}.actions` : header, remove: true }];
};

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

const HEADER = ['subtitle', 'band', 'cover', 'actions'] as const;

/** Ops for one page setting (faz-12/02b): columns and the header, its actions aside. */
export function pageOps(
  info: PageInfo,
  key: string,
  value: string,
  lang: Lang = 'en',
): PatchOp[] | string {
  if (key === 'label') return labelOps(`pages.${info.name}.label`, info.text, value, lang);
  const v = value.trim();
  if (v === (info.settings[key] ?? '')) return [];
  const page = `pages.${info.name}`;
  if (key === 'columns' || key === 'icon' || key === 'roles')
    return settingOps(`${page}.${key}`, key, v, false, lang);
  const hasHeader = HEADER.some((k) => info.settings[k]);
  const left = HEADER.filter((k) => k !== key && info.settings[k]);
  if (!v && !left.length) return [{ at: `${page}.header`, remove: true }];
  if (!hasHeader) {
    const one = settingOps('x', key, v, false, lang);
    if (typeof one === 'string') return one;
    return [{ at: `${page}.header`, set: { [key]: one[0]!.set } }];
  }
  return settingOps(`${page}.header.${key}`, key, v, info.maps.includes(key), lang);
}

/** The first settings of a new block. */
export function newBlock(
  kind: BlockKind,
  object: string,
  lang: Lang = 'en',
  /** The object's attachment field, for image and gallery; the select field of a status block. */
  field = kind === 'status' ? '' : 'image',
): unknown {
  const title = (en: string, tr: string) => (lang === 'tr' ? tr : en);
  const signal = object.startsWith('signal:') ? object.slice(7) : '';
  // Which one it shows is asked in the block.
  if (signal) return { [kind]: { signal, ...(kind === 'chart' ? { chart: 'bar' } : {}) } };
  switch (kind) {
    case 'text':
      return { text: title('New text', 'Yeni metin') };
    case 'links':
      // The first link; `object` is its target here, the studio passes a label (addBlockOps).
      return { links: [{ label: object, to: object }] };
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
    case 'status':
      return { status: { object, ...(field ? { field } : {}) } };
    case 'attention':
      return { attention: { from: [newSource(object, lang)] } };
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
  /** The first link of a links block. */
  link?: NewLink,
): PatchOp[] | string {
  if (kind === 'component' && !object) return 'pick a component';
  if (kind === 'links')
    return link ? [{ at: `${container}.-`, set: { links: [link] } }] : 'pick where the link leads';
  if (!['text', 'section', 'tabs'].includes(kind) && !object)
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
  for (const f of info.filters) {
    const on = f.on.map((x) => x.join('.')).join(' ');
    lines.push(`  filter ${f.name} ${on}${f.default ? ` default=${f.default}` : ''}`);
    for (const p of f.problems) lines.push(`    ! ${p.line} ${p.code} ${p.message}`);
  }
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
