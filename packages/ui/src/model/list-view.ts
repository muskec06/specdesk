// SPDX-License-Identifier: AGPL-3.0-or-later
/** The model of a list: columns, rows, groups, filters and what can be done with many records. */
import {
  access,
  allows,
  can,
  isLocked,
  isReplaced,
  parseGroupBy,
  type Field,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec/browser';
import { label, t, type Lang } from '../i18n.js';
import type { RecordCard } from './cards.js';
import { withDefaults } from './filters.js';
import { alignOf, formatValue, measured, type FormatOptions } from './format.js';
import { marksFor } from './marks.js';
import { sayIssue } from './say-error.js';
import {
  type DataSource,
  type DocLike,
  type ListPage,
  type SavedFilter,
  type ViewColumn,
} from './source.js';
import type { StripModel } from './status.js';
import {
  AS,
  cellOf,
  fieldAt,
  findView,
  fmtOf,
  groupText,
  listColumns,
  listDef,
  listQuery,
  loadShown,
  loadTitles,
  objectDef,
  type Cell,
  type Column,
  type ViewOptions,
} from './views.js';

export interface ListViewModel {
  kind: 'list';
  object: string;
  title: string;
  columns: Column[];
  /** `fixed`: this record cannot be changed by the person, or no longer (only with `edit`). */
  rows: {
    id: string;
    version: number;
    href: string;
    cells: Cell[];
    fixed?: true;
    card?: RecordCard;
  }[];
  /** Columns whose cells can be written into (`edit: true`, D-304). */
  edit?: string[];
  total: number;
  limit: number;
  offset: number;
  /** Sort keys as written in the query, e.g. `-order_date`. */
  sort: string[];
  /** Filter parameters as written, e.g. `status=draft`. */
  filters: string[];
  /** The words of `q=` (faz-16/01b). */
  search?: string;
  canCreate: boolean;
  /** Some selected rows may be deleted (row access is checked per row by the API). */
  canDelete: boolean;
  /** Fields a selection may set together (select, bool, link, date; D-056). */
  bulk: string[];
  /** Workflow transitions the user's roles may run (per row, the state decides; D-074). */
  transitions: { name: string; label: string }[];
  /** Saved filters of the user and the shared ones; `active` = the current query. */
  saved: (SavedFilter & { active: boolean })[];
  /** The saved view in use (faz-16/03a): the one matching the query, or the default. */
  applied?: {
    id: string;
    name: string;
    default: boolean;
    mine: boolean;
    dropped?: string[];
    /** Conditions the app no longer has, and the query without them. */
    gone?: string[];
    fits?: string;
  };
  density?: 'comfortable' | 'compact';
  /** Columns or density changed on screen and not saved (faz-16/03b). */
  draft?: boolean;
  /** Name of a configured list view other than the default `list`. */
  view?: string;
  /** Headings over the rows (faz-29/03c). */
  groups?: ListGroupModel[];
  /** Sums over all records, by column, or why there are none (D-305). */
  totals?: { cells: Record<string, string>; label: string; note?: string; problem?: string };
  /** Each record can be a card (D-316); `table`: the address asks for the table. */
  as?: 'cards' | 'table';
  /** The counts above it (faz-32/01). */
  strip?: StripModel;
}

export interface ListGroupModel {
  /** `Course: Fire`; `Course: (none)`. */
  label: string;
  /** All its records under these filters. */
  count: number;
  /** It began on the page before. */
  goesOn?: true;
  /** Index of its first row here. */
  from: number;
  /** Sums over all records of the group, by column. */
  totals?: Record<string, string>;
}

/** What fits into a cell to type in; long texts, files, tables and several picks have the form. */
const CELL_TYPES = new Set<Field['type']>([
  'text',
  'int',
  'decimal',
  'money',
  'bool',
  'date',
  'datetime',
  'select',
  'link',
]);

const BULK_TYPES = new Set<Field['type']>(['select', 'bool', 'link', 'date']);

/**
 * The saved view a list uses (faz-16/03a): with no query the user's default, else the
 * filter with the same query (the default, then the user's own, first).
 */
export function appliedView(saved: SavedFilter[], query: string): SavedFilter | undefined {
  const key = savedKey(query);
  if (!key) return saved.find((f) => f.default);
  const same = saved.filter((f) => savedKey(f.query) === key);
  return same.find((f) => f.default) ?? same.find((f) => f.mine) ?? same[0];
}

/** The query a list runs: the user's, or the default view's when the user gave none. */
export function effectiveQuery(saved: SavedFilter[], query: string): string {
  const q = query.replace(/^\?/, '');
  const f = appliedView(saved, q);
  if (savedKey(q)) {
    if (f?.fits === undefined) return q;
    const page = new URLSearchParams(q);
    for (const k of new Set(new URLSearchParams(savedKey(q)).keys())) page.delete(k);
    return [f.fits, page.toString()].filter(Boolean).join('&');
  }
  return f ? [f.fits ?? f.query, q].filter(Boolean).join('&') : q;
}

/** A list query reduced for comparing with saved filters: no paging, keys in order. */
export function savedKey(query: string): string {
  const p = new URLSearchParams(query.replace(/^\?/, ''));
  for (const k of ['offset', 'limit', AS]) p.delete(k);
  p.sort();
  return p.toString();
}

/** What a bulk action does to each selected row. */
export type BulkAction =
  | { kind: 'delete' }
  | { kind: 'set'; field: string; value: unknown }
  | { kind: 'transition'; name: string };

export interface BulkResult {
  done: number;
  /** The records it worked for. */
  ok: { id: string; name: string }[];
  /** `<record> CODE message` per failed row. */
  failed: string[];
}

export async function runBulk(
  source: DataSource,
  object: string,
  rows: { id: string; version: number; name: string }[],
  action: BulkAction,
  /** The reason of a failure, in words. */
  why: (e: unknown) => string,
): Promise<BulkResult> {
  const out: BulkResult = { done: 0, ok: [], failed: [] };
  for (const r of rows) {
    try {
      if (action.kind === 'delete') await source.remove(object, r.id, r.version);
      else if (action.kind === 'transition')
        await source.transition(object, r.id, action.name, r.version);
      else await source.update(object, r.id, { [action.field]: action.value, version: r.version });
      out.done++;
      out.ok.push({ id: r.id, name: r.name });
    } catch (e) {
      out.failed.push(`${r.name}: ${why(e)}`);
    }
  }
  return out;
}

/** What a list view asks the API for: its base filter, then the user's query with view defaults. */
/** Unsaved changes of the list's columns and density on screen (faz-16/03b). */
export interface ListDraft {
  columns?: ViewColumn[];
  density?: 'comfortable' | 'compact';
  /** Without the groups of the view: a few of its records elsewhere. */
  flat?: true;
}

/** List screen data (D-042). */
const listGroups = (
  model: SpecModel,
  def: ObjectDef,
  by: string,
  groups: NonNullable<ListPage['groups']>,
  fmt: FormatOptions,
  lang: Lang,
  sums: (t: ListPage['totals']) => Record<string, string> | undefined,
): ListGroupModel[] => {
  const g = parseGroupBy(by);
  const f = fieldAt(model, def, g.field, lang);
  let from = 0;
  return groups.map((x) => {
    const at = from;
    from += x.rows;
    const totals = sums(x.totals);
    return {
      label: `${label(f.label, lang)}: ${groupText(f, x.key, g.by, fmt, lang)}`,
      count: x.count,
      from: at,
      ...(x.at > 1 ? { goesOn: true as const } : {}),
      ...(totals ? { totals } : {}),
    };
  });
};

export function listView(
  model: SpecModel,
  object: string,
  query: string,
  page: ListPage,
  o: ViewOptions,
  titles: Map<string, string> = new Map(),
  view = 'list',
  saved: SavedFilter[] = [],
  draft: ListDraft = {},
): ListViewModel {
  const def = objectDef(model, object);
  const fmt = fmtOf(model, o, titles);
  const v = listDef(model, object, view);
  const applied = appliedView(saved, query);
  const shape = draft.columns ? { columns: draft.columns } : applied;
  const width = new Map(shape?.columns?.map((c) => [c.field, c.width]) ?? []);
  const fields = listColumns(model, object, view, shape).map((n) => fieldAt(model, def, n, o.lang));
  const density = draft.density ?? applied?.density;
  query = effectiveQuery(saved, query);
  const params = new URLSearchParams(
    withDefaults(query.replace(/^\?/, ''), v?.sort ? { sort: v.sort } : {}),
  );
  const filters: string[] = [];
  for (const [k, v] of params)
    if (!['sort', 'limit', 'offset', 'q', AS].includes(k)) filters.push(`${k}=${v}`);
  const search = params.get('q')?.trim();
  const writes = findView(model, object, view);
  const edit =
    writes?.type === 'list' && writes.edit && can(def, o.roles, 'update')
      ? fields
          .filter(
            (f) =>
              CELL_TYPES.has(f.type) &&
              def.fields.some((x) => x.name === f.name) &&
              !f.readonly &&
              f.computed === undefined &&
              f.name !== def.workflow?.field,
          )
          .map((f) => f.name)
      : [];
  const fixed = (d: DocLike): boolean =>
    isReplaced(d) ||
    isLocked(def, d) ||
    !!def.workflow?.final.includes(String(d[def.workflow.field])) ||
    !allows(def, access(def, o.roles, 'update'), d, {
      userId: o.userId,
      now: o.now,
      assumeLinked: true,
    });
  const rows = page.rows.map((d) => ({
    ...(edit.length && fixed(d) ? { fixed: true as const } : {}),
    id: d.id,
    version: d.version,
    href: `/${object}/${d.id}`,
    cells: fields.map((f) => cellOf(def, f, d[f.name], fmt, d)),
  }));
  const added = fields.filter((f) => v?.totals?.includes(f.name));
  const sums = (t: ListPage['totals']): Record<string, string> | undefined =>
    t && added.length
      ? Object.fromEntries(
          added.map((f) => [f.name, formatValue(measured(f, fmt).field, t[f.name] ?? null, fmt)]),
        )
      : undefined;
  const all = sums(page.totals);
  const note = added.map((f) => measured(f, fmt).note).find(Boolean);
  const marks = v?.marks;
  fields.forEach((f, i) => {
    const m = marks?.[f.name];
    if (!m) return;
    const numbers = rows.map(({ cells }) => {
      const x = cells[i]!.value;
      return x === null || x === undefined || x === '' ? null : Number(x);
    });
    marksFor(m, numbers).forEach((mark, k) => {
      if (mark) rows[k]!.cells[i]!.mark = mark;
    });
  });
  return {
    kind: 'list',
    object,
    title: label(def.label, o.lang),
    columns: fields.map((f) => ({
      field: f.name,
      label: label(f.label, o.lang),
      type: f.type,
      align: alignOf(f),
      ...(width.get(f.name) ? { width: width.get(f.name)! } : {}),
    })),
    rows,
    total: page.total,
    limit: page.limit,
    offset: page.offset,
    sort: (params.get('sort') ?? '').split(',').filter(Boolean),
    filters,
    ...(search ? { search } : {}),
    canCreate: can(def, o.roles, 'create'),
    canDelete: can(def, o.roles, 'delete'),
    bulk: can(def, o.roles, 'update')
      ? def.fields
          .filter(
            (f) => BULK_TYPES.has(f.type) && !f.hidden && !f.readonly && f.computed === undefined,
          )
          .map((f) => f.name)
      : [],
    transitions: (def.workflow?.transitions ?? [])
      .filter((tr) => !o.roles || o.roles.some((r) => tr.roles.includes(r)))
      .map((tr) => ({ name: tr.name, label: label(tr.label, o.lang) })),
    saved: saved.map((f) => ({ ...f, active: f.id === applied?.id })),
    ...(applied
      ? {
          applied: {
            id: applied.id,
            name: applied.name,
            default: applied.default === true,
            mine: applied.mine,
            ...(applied.dropped?.length ? { dropped: applied.dropped } : {}),
            ...(applied.gone?.length ? { gone: applied.gone } : {}),
            ...(applied.fits === undefined ? {} : { fits: applied.fits }),
          },
        }
      : {}),
    ...(edit.length ? { edit } : {}),
    ...(density ? { density } : {}),
    ...(draft.columns || draft.density ? { draft: true } : {}),
    ...(view === 'list' ? {} : { view }),
    ...(page.groups && v?.group_by
      ? { groups: listGroups(model, def, v.group_by, page.groups, fmt, o.lang, sums) }
      : {}),
    ...(added.length && (all || page.totals_problem)
      ? {
          totals: {
            cells: all ?? {},
            label:
              page.total > page.rows.length
                ? t('list.totalAll', o.lang, { n: page.total })
                : t('report.total', o.lang),
            ...(note && all ? { note } : {}),
            ...(page.totals_problem
              ? { problem: sayIssue(page.totals_problem, o.lang, model) }
              : {}),
          },
        }
      : {}),
  };
}

/** Loads a list page and the titles of its links, then builds the view model. */
export async function loadListView(
  source: DataSource,
  model: SpecModel,
  object: string,
  query: string,
  o: ViewOptions,
  view = 'list',
  draft: ListDraft = {},
): Promise<ListViewModel> {
  const def = objectDef(model, object);
  // Saved filters are an extra: a list still shows when they cannot be read. With no
  // query a default view may set it, so they come first then (faz-16/03a).
  const filters = source.filters(object).catch((): SavedFilter[] => []);
  const shape = listDef(model, object, view);
  const by = draft.flat ? undefined : shape?.group_by;
  const totals = shape?.totals?.join(',');
  const ask = (q: string) =>
    source.list(
      object,
      [listQuery(model, object, q, view), by && `_group=${by}`, totals && `_totals=${totals}`]
        .filter(Boolean)
        .join('&'),
    );
  // The counts are an extra too: a list shows without them, as from a copy without a network.
  const counted = async (q: string) =>
    shape?.strip && !draft.flat
      ? (await import('./status.js'))
          .loadStrip(source, model, object, shape.strip, o, {
            fixed: shape.filter,
            query: q,
            to: '?',
          })
          .catch(() => undefined)
      : undefined;
  const both = (q: string) => Promise.all([ask(q), counted(q)]);
  const [[page, strip], saved] = savedKey(query)
    ? await Promise.all([
        // Asked at once; a saved view the app has outgrown is asked again with what still fits.
        both(query).catch(async (e: unknown) => {
          const fits = effectiveQuery(await filters, query);
          if (savedKey(fits) === savedKey(query)) throw e;
          return both(fits);
        }),
        filters,
      ])
    : await filters.then(async (s) => [await both(effectiveQuery(s, query)), s] as const);
  const cols = listColumns(model, object, view, draft.columns ? draft : appliedView(saved, query));
  const own = draft.flat ? undefined : shape?.cards;
  const cards = own && (await import('./cards.js'));
  const { rows, titles } = await loadShown(source, model, def, page.rows, [
    ...cols,
    ...(own ? cards!.cardFields(own) : []),
  ]);
  const head = by === undefined ? undefined : fieldAt(model, def, parseGroupBy(by).field, o.lang);
  if (head?.type === 'link' && head.to) {
    const ids = new Set((page.groups ?? []).flatMap((g) => g.key ?? []));
    for (const [k, v] of await loadTitles(source, model, new Map([[head.to, ids]])))
      titles.set(k, v);
  }
  let vm = listView(model, object, query, { ...page, rows }, o, titles, view, saved, draft);
  if (own) {
    const as = new URLSearchParams(query).get(AS) === 'table' ? 'table' : 'cards';
    vm = { ...cards!.withCards(vm, model, own, rows, o, titles), as };
  }
  return strip?.parts.length ? { ...vm, strip } : vm;
}
