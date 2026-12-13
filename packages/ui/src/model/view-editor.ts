// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio view editor (Phase 7/04a): the views of `views/<object>.yaml` read from the file text,
 * and the patch ops an edit of a list view becomes.
 */
import { LineCounter, isMap, isPair, isScalar, isSeq, parseDocument, type Node } from 'yaml';
import { label as i18nLabel, type Lang } from '../i18n.js';
import type { PatchOp } from './object-editor.js';
import type { StudioDiagnostic } from './studio.js';

export interface ViewRow {
  name: string;
  type: string;
  label: string;
  line: number;
  endLine: number;
  problems: StudioDiagnostic[];
}

export interface SortKey {
  field: string;
  desc: boolean;
}

export interface ListSettings {
  columns: string[];
  sort: SortKey[];
  filter: string;
  /** Page size as text; '' when the default applies. */
  pageSize: string;
}

const NAME_RE = /^[a-z][a-z0-9_]*$/;

const text = (n: unknown): string =>
  isScalar(n) && n.value !== null && n.value !== undefined ? String(n.value) : '';

/** Views of a views file with their lines; `error` when the text does not parse. */
export function objectViews(
  source: string,
  lang: Lang = 'en',
  diagnostics: StudioDiagnostic[] = [],
): { object: string; views: ViewRow[]; error?: string } {
  const lc = new LineCounter();
  const doc = parseDocument(source, { lineCounter: lc });
  if (doc.errors.length)
    return { object: '', views: [], error: doc.errors[0]!.message.split('\n')[0]! };
  const object = text(doc.get('object', true));
  const views = doc.get('views', true);
  if (!isMap(views)) return { object, views: [] };
  const rows: ViewRow[] = [];
  for (const pair of views.items) {
    if (!isPair(pair) || !isScalar(pair.key)) continue;
    const key = pair.key as Node;
    const value = pair.value as Node | null;
    const start = key.range?.[0] ?? 0;
    const end = value?.range?.[1] ?? key.range?.[1] ?? start;
    const line = lc.linePos(start).line;
    const endLine = Math.max(line, lc.linePos(Math.max(start, end - 1)).line);
    const lbl = isMap(value) ? value.get('label', true) : undefined;
    const name = String(key.toJSON());
    rows.push({
      name,
      type: isMap(value) ? text(value.get('type', true)) : '',
      label: isMap(lbl)
        ? i18nLabel(lbl.toJSON() as Record<string, string>, lang)
        : text(lbl) || name,
      line,
      endLine,
      problems: diagnostics.filter((d) => d.line >= line && d.line <= endLine),
    });
  }
  return { object, views: rows };
}

/** Settings of one list view (empty when the view is missing). */
export function listSettings(source: string, name: string): ListSettings {
  const doc = parseDocument(source);
  const v = doc.getIn(['views', name], true);
  if (!isMap(v)) return { columns: [], sort: [], filter: '', pageSize: '' };
  const cols = v.get('columns', true);
  const sort = text(v.get('sort', true));
  return {
    columns: isSeq(cols) ? cols.items.map((c) => text(c)).filter(Boolean) : [],
    sort: sort
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => ({ field: s.replace(/^-/, ''), desc: s.startsWith('-') })),
    filter: text(v.get('filter', true)),
    pageSize: text(v.get('page_size', true)),
  };
}

/** Screen route of a view, for the preview. */
export const viewRoute = (object: string, view: string): string =>
  view === 'list' ? `/${object}` : `/${object}/views/${view}`;

const at = (view: string, key: string) => `views.${view}.${key}`;

/** Ops that make the list view's settings `next` (only what changed). */
export function listOps(view: string, cur: ListSettings, next: Partial<ListSettings>): PatchOp[] {
  const ops: PatchOp[] = [];
  if (next.columns && next.columns.join(',') !== cur.columns.join(','))
    ops.push(
      next.columns.length
        ? { at: at(view, 'columns'), set: next.columns }
        : { at: at(view, 'columns'), remove: true },
    );
  if (next.sort) {
    const s = next.sort.map((k) => `${k.desc ? '-' : ''}${k.field}`).join(',');
    const was = cur.sort.map((k) => `${k.desc ? '-' : ''}${k.field}`).join(',');
    if (s !== was)
      ops.push(s ? { at: at(view, 'sort'), set: s } : { at: at(view, 'sort'), remove: true });
  }
  if (next.filter !== undefined && next.filter.trim() !== cur.filter)
    ops.push(
      next.filter.trim()
        ? { at: at(view, 'filter'), set: next.filter.trim() }
        : { at: at(view, 'filter'), remove: true },
    );
  if (next.pageSize !== undefined && next.pageSize.trim() !== cur.pageSize) {
    const n = next.pageSize.trim();
    ops.push(
      n
        ? { at: at(view, 'page_size'), set: /^\d+$/.test(n) ? Number(n) : n }
        : { at: at(view, 'page_size'), remove: true },
    );
  }
  return ops;
}

/** Ops for a new list view, or a one-line problem with the name. */
export function addListViewOps(
  views: ViewRow[],
  name: string,
  columns: string[],
): PatchOp[] | string {
  const n = name.trim();
  if (!NAME_RE.test(n)) return 'use lower-case letters, digits and _ (start with a letter)';
  if (views.some((v) => v.name === n)) return `'${n}' already exists`;
  return [{ at: `views.${n}`, set: { type: 'list', columns } }];
}

export const removeViewOps = (name: string): PatchOp[] => [{ at: `views.${name}`, remove: true }];

/** Text form of a views file in the editor (D-044). */
export function renderViews(
  object: string,
  views: ViewRow[],
  open?: { name: string; list: ListSettings },
): string {
  const lines = [`views of ${object}:`];
  for (const v of views) {
    lines.push(`  ${v.name}: ${v.type}${v.label !== v.name ? ` "${v.label}"` : ''}`);
    if (open?.name === v.name && v.type === 'list') {
      const l = open.list;
      if (l.columns.length) lines.push(`    columns: ${l.columns.join(', ')}`);
      if (l.sort.length)
        lines.push(
          `    sort: ${l.sort.map((k) => `${k.field}${k.desc ? ' desc' : ''}`).join(', ')}`,
        );
      if (l.filter) lines.push(`    filter: ${l.filter}`);
      if (l.pageSize) lines.push(`    page size: ${l.pageSize}`);
    }
    for (const p of v.problems) lines.push(`    ! ${p.line} ${p.code} ${p.message}`);
  }
  return lines.join('\n');
}
