// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records under each other (faz-22/04): one level at a time, and the hits of a search. */
import type { SpecModel, TreeViewDef } from '@specdesk/spec/browser';
import { searchOf } from './filters.js';
import type { DataSource } from './source.js';
import {
  findView,
  linkTargets,
  listColumns,
  listQuery,
  listView,
  loadTitles,
  objectDef,
  type ListViewModel,
  type ViewOptions,
} from './views.js';

/** Rows asked for at once of one level. */
export const TREE_PAGE = 100;

export interface TreeLevel extends ListViewModel {
  /** How many records stand under a row; absent without any. */
  children: Record<string, number>;
  /** Rows that stand under themselves; they need another record above them. */
  loops: string[];
}

export function treeDef(model: SpecModel, object: string, view: string): TreeViewDef {
  const v = findView(model, object, view);
  if (v?.type !== 'tree') throw new Error(`${object}.${view} is not a tree view`);
  return v;
}

/**
 * The records under `under`, or those at the top. A search has no levels: its hits stand in one
 * list, each with the record above it.
 */
export async function loadTreeLevel(
  source: DataSource,
  model: SpecModel,
  object: string,
  view: string,
  query: string,
  o: ViewOptions,
  { under, offset = 0 }: { under?: string; offset?: number } = {},
): Promise<TreeLevel> {
  const def = objectDef(model, object);
  const { parent } = treeDef(model, object, view);
  const flat = searchOf(query) !== '';
  const params = new URLSearchParams(query);
  params.set('limit', String(TREE_PAGE));
  if (offset) params.set('offset', String(offset));
  const q = listQuery(model, object, params.toString(), view);
  const page = flat ? await source.list(object, q) : await source.tree!(object, parent, q, under);
  const own = listColumns(model, object, view);
  const columns = flat && !own.includes(parent) ? [own[0]!, parent, ...own.slice(1)] : own;
  const titles = await loadTitles(
    source,
    model,
    linkTargets(
      def,
      page.rows,
      def.fields.filter((f) => columns.includes(f.name)),
    ),
  );
  const draft = { columns: columns.map((field) => ({ field })) };
  const vm = listView(model, object, query, page, o, titles, view, [], draft);
  return { ...vm, children: page.children ?? {}, loops: page.loops ?? [] };
}

export interface TreeNode {
  row: ListViewModel['rows'][number];
  /** Records under it. */
  count: number;
  /** Those shown. */
  open: TreeNode[];
}

/** The tree opened `depth` levels deep, for the text form; `more`: top records left out. */
export async function loadTree(
  source: DataSource,
  model: SpecModel,
  object: string,
  view: string,
  query: string,
  o: ViewOptions,
  depth = 3,
): Promise<{ top: TreeLevel; nodes: TreeNode[] }> {
  const nodesOf = (level: TreeLevel, left: number): Promise<TreeNode[]> =>
    Promise.all(
      level.rows.slice(0, 20).map(async (row): Promise<TreeNode> => {
        const count = level.children[row.id] ?? 0;
        if (!count || left <= 1) return { row, count, open: [] };
        const next = await loadTreeLevel(source, model, object, view, query, o, { under: row.id });
        return { row, count, open: await nodesOf(next, left - 1) };
      }),
    );
  const top = await loadTreeLevel(source, model, object, view, query, o);
  return { top, nodes: await nodesOf(top, depth) };
}
