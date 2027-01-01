// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  can,
  currencyOf,
  currentOnly,
  transitionsFrom,
  type Field,
  type KanbanViewDef,
  type SpecModel,
} from '@specdesk/spec/browser';
import { label } from '../i18n.js';
import { withDefaults } from './filters.js';
import { tonesOf, type StateTone } from './workflow.js';
import { formatValue, measured, recordTitle } from './format.js';
import type { DataSource, DocLike, ListPage } from './source.js';
import {
  cell,
  fieldAt,
  findView,
  fmtOf,
  loadShown,
  objectCell,
  objectDef,
  type Cell,
  type ViewOptions,
} from './views.js';

/** Cards a board loads at most (the API maximum page). */
export const BOARD_LIMIT = 500;

export interface BoardCard {
  id: string;
  version: number;
  href: string;
  title: string;
  /** The view's `card` fields, formatted; attachments also carry their files. */
  fields: {
    field: string;
    label: string;
    type: Field['type'];
    text: string;
    /** A person: a link to a user. */
    user?: true;
    files?: unknown;
    cell?: Cell;
  }[];
  /** Index of the `color_by` option (categorical order) and its label. */
  color?: number;
  /** Meaning of the value, when its field has tones (D-203); used instead of `color`. */
  tone?: StateTone;
  colorLabel?: string;
  /** Workflow boards: target column → transition the user may run now (D-074). */
  moves?: Record<string, string>;
}

export interface BoardColumn {
  /** Option value of the group field ('' = no value). */
  value: string;
  label: string;
  tone?: StateTone;
  /** WIP limit of the column, if any. */
  limit?: number;
  /** The first money field of the cards, added up; none when not all cards are loaded. */
  sum?: string;
  /** The cards are in several currencies: the source has to add them up. */
  mixed?: true;
  cards: BoardCard[];
}

export interface BoardViewModel {
  kind: 'board';
  object: string;
  view: string;
  title: string;
  /** The select field the columns come from. */
  field: string;
  fieldLabel: string;
  /** Label of the money field the columns add up. */
  sumLabel?: string;
  /** Cards cannot move: the field is readonly/computed or no role may update. */
  readonly: boolean;
  /** The group field is the workflow field: a move runs a transition (D-074). */
  workflow: boolean;
  columns: BoardColumn[];
  total: number;
  /** Filter parameters of the user, as written. */
  filters: string[];
}

function boardDef(model: SpecModel, object: string, view: string): KanbanViewDef {
  const v = findView(model, object, view);
  if (v?.type !== 'kanban') throw new Error(`${object}.${view} is not a kanban view`);
  return v;
}

/** What a board asks the API for: its base filter, the user's filters, all cards in one page. */
export function boardQuery(model: SpecModel, object: string, query: string, view: string): string {
  const v = boardDef(model, object, view);
  const p = new URLSearchParams(withDefaults(query, { sort: 'record_name' }));
  p.delete('offset');
  p.set('limit', String(BOARD_LIMIT));
  return currentOnly(objectDef(model, object), [v.filter, p.toString()].filter(Boolean).join('&'));
}

/** Board screen data: one column per option of `group_by`, in option order (D-057). */
export function boardView(
  model: SpecModel,
  object: string,
  view: string,
  query: string,
  page: ListPage,
  o: ViewOptions,
  titles: Map<string, string> = new Map(),
): BoardViewModel {
  const def = objectDef(model, object);
  const v = boardDef(model, object, view);
  const group = def.fields.find((f) => f.name === v.group_by)!;
  const fmt = fmtOf(model, o, titles);
  const colorField = v.color_by ? def.fields.find((f) => f.name === v.color_by) : undefined;
  // The color mark already says its field's value.
  const cardFields = (v.card ?? [])
    .filter((n) => n !== colorField?.name)
    .map((n) => fieldAt(model, def, n, o.lang));
  const workflow = def.workflow?.field === group.name;
  const now = o.now ?? new Date();
  const card = (d: DocLike): BoardCard => {
    const c: BoardCard = {
      id: d.id,
      version: d.version,
      href: `/${object}/${d.id}`,
      title: recordTitle(def, d),
      fields: cardFields.map((f) => ({
        field: f.name,
        label: label(f.label, o.lang),
        type: f.type,
        text: cell(f, d[f.name], fmt, d).text,
        ...(f.type === 'link' && f.to === 'user' ? { user: true as const } : {}),
        ...(f.type === 'multiselect' && d[f.name]
          ? { cell: objectCell(def, f, d[f.name], fmt) }
          : {}),
        ...(f.type === 'attachment' && d[f.name] ? { files: d[f.name] } : {}),
      })),
    };
    const ci = colorField?.options?.findIndex((x) => x.value === d[colorField.name]) ?? -1;
    if (ci >= 0) {
      const tone = tonesOf(def, colorField!.name)?.[colorField!.options![ci]!.value];
      if (tone) c.tone = tone;
      else c.color = ci;
      c.colorLabel = label(colorField!.options![ci]!.label, o.lang);
    }
    if (workflow) {
      c.moves = {};
      for (const { transition: t, blockers } of transitionsFrom(
        def,
        d,
        { ...o, assumeLinked: true },
        now,
      ))
        if (!blockers.length && !(t.to in c.moves)) c.moves[t.to] = t.name;
    }
    return c;
  };
  const columns: BoardColumn[] = (group.options ?? []).map((opt) => {
    const c: BoardColumn = { value: opt.value, label: label(opt.label, o.lang), cards: [] };
    const tone = tonesOf(def, group.name)?.[opt.value];
    if (tone) c.tone = tone;
    const limit = v.limits?.[opt.value];
    if (limit !== undefined) c.limit = limit;
    return c;
  });
  const byValue = new Map(columns.map((c) => [c.value, c]));
  // A price over links belongs to the other record: many cards may show the same one.
  const money = cardFields.find((f) => f.type === 'money' && !f.name.includes('.'));
  const sums = new Map<BoardColumn, number>();
  // Amounts in two currencies do not add up: such a column has no sum.
  const codes = new Map<BoardColumn, string>();
  const mixed = new Set<BoardColumn>();
  for (const d of page.rows) {
    const value = typeof d[group.name] === 'string' ? (d[group.name] as string) : '';
    let col = byValue.get(value);
    if (!col) {
      // Values outside the options (or empty) get their own column at the end.
      col = { value, label: value || '—', cards: [] };
      byValue.set(value, col);
      columns.push(col);
    }
    col.cards.push(card(d));
    if (money) {
      sums.set(col, (sums.get(col) ?? 0) + Number(d[money.name] ?? 0));
      const code = currencyOf(money, d, model.app.currency) ?? '';
      if ((codes.get(col) ?? code) !== code) mixed.add(col);
      codes.set(col, code);
    }
  }
  if (money && page.total <= page.rows.length)
    for (const [col, n] of sums)
      if (mixed.has(col)) col.mixed = true;
      else
        col.sum = formatValue(
          money,
          n.toFixed(4),
          fmt,
          col.cards.length ? page.rows.find((d) => d.id === col.cards[0]!.id) : undefined,
        );
  const filters: string[] = [];
  for (const [k, val] of new URLSearchParams(query.replace(/^\?/, '')))
    if (!['sort', 'limit', 'offset'].includes(k)) filters.push(`${k}=${val}`);
  return {
    kind: 'board',
    object,
    view,
    title: label(v.label, o.lang),
    field: group.name,
    fieldLabel: label(group.label, o.lang),
    ...(money ? { sumLabel: label(money.label, o.lang) } : {}),
    readonly: workflow
      ? !def.workflow!.transitions.some((t) => !o.roles || o.roles.some((r) => t.roles.includes(r)))
      : !!group.readonly || group.computed !== undefined || !can(def, o.roles, 'update'),
    workflow,
    columns,
    total: page.total,
    filters,
  };
}

/** Loads the cards of a board and the titles of their link fields. */
export async function loadBoardView(
  source: DataSource,
  model: SpecModel,
  object: string,
  view: string,
  query: string,
  o: ViewOptions,
): Promise<BoardViewModel> {
  const def = objectDef(model, object);
  const v = boardDef(model, object, view);
  const read = await source.list(object, boardQuery(model, object, query, view));
  const { rows, titles } = await loadShown(source, model, def, read.rows, v.card ?? []);
  const page = { ...read, rows };
  const vm = boardView(model, object, view, query, page, o, titles);
  const money = (v.card ?? [])
    .map((n) => def.fields.find((f) => f.name === n))
    .find((f) => f?.type === 'money');
  if (money && vm.columns.some((c) => c.mixed)) {
    const fmt = fmtOf(model, o, titles);
    const p = new URLSearchParams(boardQuery(model, object, query, view));
    for (const k of ['sort', 'limit']) p.delete(k);
    // Without a rate for one of them such columns stay without a sum.
    const rows = await source
      .aggregate(object, `${p.toString()}&sum=${money.name}&group=${v.group_by}`)
      .catch(() => []);
    for (const r of rows) {
      const col = vm.columns.find((c) => c.mixed && c.value === (r.key ?? ''));
      if (col) col.sum = formatValue(measured(money, fmt).field, r.values[0], fmt);
    }
  }
  return vm;
}

/**
 * Moves a card: on a workflow board the transition to that column (D-074), otherwise a
 * normal PATCH of the group field with the card's version.
 */
export async function moveCard(
  source: DataSource,
  vm: BoardViewModel,
  card: Pick<BoardCard, 'id' | 'version' | 'moves'>,
  to: string,
): Promise<DocLike> {
  if (vm.workflow) {
    const name = card.moves?.[to];
    if (!name) throw new Error(`no transition to ${to}`);
    return source.transition(vm.object, card.id, name, card.version);
  }
  return source.update(vm.object, card.id, { [vm.field]: to || null, version: card.version });
}
