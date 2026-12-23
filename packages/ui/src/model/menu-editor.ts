// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio menu editor (Phase 7/07b): the groups of `menu:` in views/_app.yaml, read from the
 * file text and written back as patch ops.
 */
import { LineCounter, isMap, isScalar, isSeq, parseDocument, type Node } from 'yaml';
import { label as i18nLabel, type Lang } from '../i18n.js';
import type { PatchOp } from './object-editor.js';
import type { StudioDiagnostic } from './studio.js';

export interface MenuGroupRow {
  index: number;
  /** Group label in the language; '' for a group without a heading. */
  label: string;
  labelMap: boolean;
  items: string[];
  /** Who sees the group; empty: everyone. */
  roles: string[];
  line: number;
  endLine: number;
  problems: StudioDiagnostic[];
}

const text = (n: unknown): string =>
  isScalar(n) && n.value !== null && n.value !== undefined ? String(n.value) : '';

/** Menu groups; undefined when the file has no menu (the app then lists every object). */
export function menuOf(
  source: string,
  lang: Lang = 'en',
  diagnostics: StudioDiagnostic[] = [],
): MenuGroupRow[] | undefined {
  const lc = new LineCounter();
  const doc = parseDocument(source, { lineCounter: lc });
  const menu = doc.get('menu', true);
  if (!isSeq(menu)) return undefined;
  return menu.items.map((g, index) => {
    const node = g as Node;
    const start = node.range?.[0] ?? 0;
    const end = node.range?.[1] ?? start;
    const line = lc.linePos(start).line;
    const endLine = Math.max(line, lc.linePos(Math.max(start, end - 1)).line);
    const lbl = isMap(g) ? g.get('group', true) : undefined;
    const items = isMap(g) ? g.get('items', true) : undefined;
    const roles = isMap(g) ? g.get('roles', true) : undefined;
    return {
      index,
      label: isMap(lbl) ? i18nLabel(lbl.toJSON() as Record<string, string>, lang) : text(lbl),
      labelMap: isMap(lbl),
      items: isSeq(items) ? items.items.map((i) => text(i)).filter(Boolean) : [],
      roles: isSeq(roles) ? roles.items.map((i) => text(i)).filter(Boolean) : [],
      line,
      endLine,
      problems: diagnostics.filter((d) => d.line >= line && d.line <= endLine),
    };
  });
}

/** What a menu can hold: objects, then `page:<name>`, then named views `<object>/<view>`. */
export const menuChoices = (
  objects: string[],
  pages: string[],
  views: { object: string; name: string; type: string }[] = [],
): string[] => [
  ...objects,
  ...pages.map((p) => `page:${p}`),
  ...views
    .filter((v) => v.name !== 'list' && v.type !== 'form' && v.type !== 'print')
    .map((v) => `${v.object}/${v.name}`),
];

/** Objects that neither the menu nor "go to" offers (`hidden:`). */
export function hiddenOf(source: string): string[] {
  const h = parseDocument(source).get('hidden', true);
  return isSeq(h) ? h.items.map((x) => text(x)).filter(Boolean) : [];
}

export function hiddenOps(cur: string[], object: string, hide: boolean): PatchOp[] {
  if (cur.includes(object) === hide) return [];
  const next = hide ? [...cur, object] : cur.filter((x) => x !== object);
  return [next.length ? { at: 'hidden', set: next } : { at: 'hidden', remove: true }];
}

const gat = (i: number, key?: string) => `menu.${i}${key ? `.${key}` : ''}`;

/** Ops that make group `cur` look like `next` (only what changed). */
export function groupOps(
  cur: MenuGroupRow,
  next: { label?: string; items?: string[]; roles?: string[] },
  lang: Lang = 'en',
): PatchOp[] | string {
  const ops: PatchOp[] = [];
  if (next.label !== undefined && next.label.trim() !== cur.label) {
    const l = next.label.trim();
    if (!l) ops.push({ at: gat(cur.index, 'group'), remove: true });
    else ops.push({ at: gat(cur.index, cur.labelMap ? `group.${lang}` : 'group'), set: l });
  }
  if (next.items && next.items.join(',') !== cur.items.join(',')) {
    if (!next.items.length) return 'a group needs an item: remove the group instead';
    ops.push({ at: gat(cur.index, 'items'), set: next.items });
  }
  if (next.roles && next.roles.join(',') !== cur.roles.join(',')) {
    const at = gat(cur.index, 'roles');
    ops.push(next.roles.length ? { at, set: next.roles } : { at, remove: true });
  }
  return ops;
}

/** Ops that move `item` from group `from` to the end of group `to`. */
export function moveItemOps(
  menu: MenuGroupRow[],
  item: string,
  from: number,
  to: number,
): PatchOp[] | string {
  if (from === to) return [];
  const rest = menu[from]!.items.filter((i) => i !== item);
  if (!rest.length) return `'${item}' is the last item of its group: remove the group instead`;
  return [
    { at: gat(from, 'items'), set: rest },
    { at: gat(to, 'items'), set: [...menu[to]!.items, item] },
  ];
}

/** Ops for a new group holding `item`; the first group starts the menu. */
export function addGroupOps(
  menu: MenuGroupRow[] | undefined,
  label: string,
  item: string,
): PatchOp[] | string {
  if (!item) return 'pick a first item for the group';
  const l = label.trim();
  const group = { ...(l ? { group: l } : {}), items: [item] };
  if (!menu) return [{ at: 'menu', set: [group] }];
  const from = menu.findIndex((g) => g.items.includes(item));
  const ops: PatchOp[] = [];
  if (from >= 0) {
    const rest = menu[from]!.items.filter((i) => i !== item);
    if (!rest.length) return `'${item}' is the last item of its group: remove the group instead`;
    ops.push({ at: gat(from, 'items'), set: rest });
  }
  ops.push({ at: 'menu.-', set: group });
  return ops;
}

/** Ops that remove group `i`; removing the last one removes the menu (every object listed). */
export const removeGroupOps = (menu: MenuGroupRow[], i: number): PatchOp[] =>
  menu.length > 1 ? [{ at: gat(i), remove: true }] : [{ at: 'menu', remove: true }];

export const moveGroupOps = (i: number, by: number): PatchOp[] => [{ at: gat(i), move: by }];

/** Ops that put `item` on the menu (end of the last group, or a first group). */
export function putOnMenuOps(
  menu: MenuGroupRow[] | undefined,
  item: string,
  hidden: string[] = [],
): PatchOp[] {
  // A hidden object cannot be on the menu (VW011).
  const show = hiddenOps(hidden, item, false);
  if (menu?.some((g) => g.items.includes(item))) return [];
  if (!menu?.length) return [...show, { at: 'menu', set: [{ items: [item] }] }];
  return [...show, { at: gat(menu.length - 1, 'items.-'), set: item }];
}

/** Text form of the menu (D-044). */
export function renderMenu(
  menu: MenuGroupRow[] | undefined,
  choices: string[] = [],
  hidden: string[] = [],
): string {
  const out = hidden.length ? [`  hidden: ${hidden.join(', ')}`] : [];
  if (!menu) return ['menu: default (every object)', ...out].join('\n');
  const lines = ['menu:'];
  for (const g of menu) {
    lines.push(
      `  ${g.label ? `"${g.label}"` : '(no heading)'}${g.roles.length ? ` (${g.roles.join(', ')})` : ''}: ${g.items.join(', ')}`,
    );
    for (const p of g.problems) lines.push(`    ! ${p.line} ${p.code} ${p.message}`);
  }
  const placed = new Set(menu.flatMap((g) => g.items));
  const off = choices.filter((c) => !placed.has(c) && !hidden.includes(c));
  if (off.length) lines.push(`  not on the menu: ${off.join(', ')}`);
  return [...lines, ...out].join('\n');
}
