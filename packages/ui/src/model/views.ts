// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  can,
  farField,
  fillFar,
  currentParts,
  isReplaced,
  nearOrFar,
  type DateUnit,
  type Field,
  type IconName,
  type ListViewDef,
  type ObjectDef,
  type SpecModel,
  type ViewDef,
} from '@specdesk/spec/browser';
import { label, t, type Lang } from '../i18n.js';
import { widgetText } from './components.js';
import { withDefaults } from './filters.js';
import {
  formatValue,
  optionLabels,
  periodLabel,
  recordTitle,
  type FormatOptions,
} from './format.js';
import type { Mark } from './marks.js';
import { SourceError, type DataSource, type DocLike, type SavedFilter } from './source.js';
import { tonesOf, type StateBadge, type StateTone } from './workflow.js';

/** Events per page of a record's activity (form and text render). */

export interface ViewOptions {
  lang: Lang;
  /** See `FormatOptions`. */
  locale?: string;
  /** Roles of the signed-in user; undefined = everything allowed (tests, CLI). */
  roles?: string[];
  /** Current user id; decides `own` permissions in the form actions. */
  userId?: string;
  timeZone?: string;
  /** Clock for create-form defaults (`today`, `now`); default: the current time. */
  now?: Date;
}

export interface ViewTab {
  name: string;
  label: string;
  href: string;
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
}

export interface NavItem {
  object: string;
  label: string;
  href: string;
  /** The object's or page's `icon:`, or the one of the view type (D-203). */
  icon: IconName;
}

const VIEW_ICONS: Partial<Record<ViewDef['type'], IconName>> = {
  kanban: 'board',
  calendar: 'calendar',
  gantt: 'clock',
  report: 'chart',
  list: 'list',
  tree: 'layers',
};

/** The link that stands for `path` in a menu: the longest one it equals or lies under. */
export function currentHref(path: string, hrefs: readonly string[]): string | undefined {
  return hrefs
    .filter((h) => path === h || (h !== '/' && path.startsWith(`${h}/`)))
    .sort((a, b) => b.length - a.length)[0];
}

export interface Column {
  field: string;
  label: string;
  type: Field['type'];
  align: 'left' | 'right';
  /** Pixels, from a saved view (faz-16/03a). */
  width?: number;
  /** Of a report: decimals of a measure, a percentage, a date grouped by week, month, ... */
  scale?: number;
  share?: true;
  /** Its values are fractions, read in percent (D-414). */
  rate?: true;
  period?: true;
  /** Its numbers have a bar (D-298); columns of the same one share its length. */
  bar?: number;
}

export interface Cell {
  text: string;
  /** Raw value (for sorting, editing, select styling). */
  value: unknown;
  /** Target of a link value. */
  href?: string;
  /** Select cells: badge tone (D-074, D-203); none for plain categories. */
  tone?: StateTone;
  /** What a number means by the marks of its list (D-299). */
  mark?: Mark;
  /** One badge per value of a multiselect. */
  badges?: { text: string; tone: StateTone }[];
  /** Shown by an app component (field `widget`, faz-12/04b); `text` is its text form. */
  widget?: { name: string; record: DocLike | undefined };
}

export const LIST_SKIP = new Set(['longtext', 'attachment', 'table']);
export const MAX_DEFAULT_COLUMNS = 6;

/** @internal Shared with the other view models. */
export function objectDef(model: SpecModel, object: string): ObjectDef {
  const def = model.objects.find((o) => o.name === object);
  if (!def) throw new Error(`object '${object}' is not in the spec`);
  return def;
}

/** Objects the roles may read, in model order (D-043). */
export function navigation(model: SpecModel, o: ViewOptions): NavItem[] {
  return model.objects
    .filter((d) => can(d, o.roles, 'read'))
    .map((d) => ({
      object: d.name,
      label: label(d.label, o.lang),
      href: `/${d.name}`,
      icon: d.icon ?? 'file',
    }));
}

/** Navigation in menu groups (views/_app.yaml), unlisted readable objects last (D-052). */
export function navGroups(model: SpecModel, o: ViewOptions): NavGroup[] {
  const items = navigation(model, o).filter((i) => !model.hidden?.includes(i.object));
  if (!model.menu) return [{ items }];
  const by = new Map(items.map((i) => [i.object, i]));
  const used = new Set<string>();
  const groups: NavGroup[] = [];
  for (const g of model.menu) {
    const group: NavGroup = {
      items: g.items.flatMap((n) => {
        if (n.startsWith('page:')) {
          const page = model.pages?.find((p) => p.name === n.slice(5));
          // The page `home` is behind the first entry of every menu already.
          return page && page.name !== 'home'
            ? [
                {
                  object: n,
                  label: label(page.label, o.lang),
                  href: `/p/${page.name}`,
                  icon: page.icon ?? 'dashboard',
                },
              ]
            : [];
        }
        const [obj = '', view] = n.split('/');
        if (view !== undefined) {
          // `<object>/<view>` (faz-10/04): a named view, e.g. a report.
          const v = by.has(obj) ? findView(model, obj, view) : undefined;
          if (!v) return [];
          const href = view === 'list' ? `/${obj}` : `/${obj}/views/${view}`;
          const icon = VIEW_ICONS[v.type] ?? 'table';
          return [{ object: n, label: label(v.label, o.lang), href, icon }];
        }
        const it = by.get(n);
        if (it) used.add(n);
        return it ? [it] : [];
      }),
    };
    if (g.label) group.label = label(g.label, o.lang);
    groups.push(group);
  }
  // An unlisted object joins the first group of an object that links to it (a package's
  // contact beside the moves that use it); the others close the menu.
  const rest: NavItem[] = [];
  for (const it of items.filter((i) => !used.has(i.object))) {
    const home = model.menu.findIndex((g) =>
      g.items.some((n) => {
        const def = model.objects.find((x) => x.name === n.split('/')[0]);
        return def?.fields.some(
          (f) =>
            (f.type === 'link' && f.to === it.object) ||
            f.fields?.some((c) => c.type === 'link' && c.to === it.object),
        );
      }),
    );
    if (home >= 0) groups[home]!.items.push(it);
    else rest.push(it);
  }
  const out = groups.filter((g) => g.items.length);
  if (rest.length) out.push({ items: rest });
  return out;
}

/** Default list columns (D-043): a name column, then up to 6 scalar fields. */
export function defaultColumns(def: ObjectDef): string[] {
  const nameCol = def.naming ? 'record_name' : (def.title_field ?? 'record_name');
  const rest = def.fields
    .filter((f) => !f.hidden && !LIST_SKIP.has(f.type) && f.name !== nameCol)
    .slice(0, MAX_DEFAULT_COLUMNS)
    .map((f) => f.name);
  return [nameCol, ...rest];
}

const NAME_FIELD = (lang: Lang): Field => ({
  name: 'record_name',
  type: 'text',
  label: { en: 'Number', tr: 'Numara', [lang]: lang === 'tr' ? 'Numara' : 'Number' },
  required: true,
  readonly: true,
  hidden: false,
  unique: false,
  index: false,
});

const SYSTEM_FIELDS: Record<string, [Field['type'], string, string, string?]> = {
  id: ['text', 'ID', 'ID'],
  version: ['int', 'Version', 'Sürüm'],
  created_at: ['datetime', 'Created', 'Oluşturulma'],
  updated_at: ['datetime', 'Updated', 'Güncellenme'],
  created_by: ['link', 'Created by', 'Oluşturan', 'user'],
  updated_by: ['link', 'Updated by', 'Güncelleyen', 'user'],
  // Links to the object itself (D-250).
  amends: ['link', 'Corrects', 'Düzelttiği kayıt', ''],
  replaced_by: ['link', 'Replaced by', 'Yerine geçen kayıt', ''],
};

/** @internal Shared with the other view models. */
export function fieldOf(def: ObjectDef, name: string, lang: Lang): Field {
  const own = def.fields.find((f) => f.name === name);
  if (own) return own;
  const sys = SYSTEM_FIELDS[name];
  if (!sys) return NAME_FIELD(lang);
  const f: Field = { ...NAME_FIELD(lang), name, type: sys[0], label: { en: sys[1], tr: sys[2] } };
  if (sys[3] !== undefined) f.to = sys[3] || def.name;
  return f;
}

/** The same, also over links (`session.course.name`, D-285). */
export const fieldAt = (model: SpecModel, def: ObjectDef, name: string, lang: Lang): Field =>
  farField(model.objects, def, name)?.field ?? fieldOf(def, name, lang);

/** A configured view of an object by name (D-052). */
export function findView(model: SpecModel, object: string, name: string): ViewDef | undefined {
  return model.views?.find((v) => v.object === object && v.name === name);
}

/** List settings of a list view, or of the list pane of a master-detail view. */
export function listDef(
  model: SpecModel,
  object: string,
  name: string,
):
  | Partial<
      Pick<
        ListViewDef,
        | 'columns'
        | 'sort'
        | 'filter'
        | 'page_size'
        | 'group_by'
        | 'marks'
        | 'totals'
        | 'strip'
        | 'cards'
      >
    >
  | undefined {
  const v = findView(model, object, name);
  return v?.type === 'list' || v?.type === 'master_detail' || v?.type === 'tree' ? v : undefined;
}

/** List-type views of an object for the view tabs, the default list first. */
/** View types that open from the object page tabs. */
const TAB_TYPES = new Set<ViewDef['type']>([
  'list',
  'kanban',
  'calendar',
  'master_detail',
  'tree',
  'gantt',
  'report',
]);

export function listViews(model: SpecModel, object: string, lang: Lang): ViewTab[] {
  const tabs = (model.views ?? [])
    .filter((v) => v.object === object && TAB_TYPES.has(v.type) && v.name !== 'list')
    .map((v) => ({
      name: v.name,
      label: label(v.label, lang),
      href: `/${object}/views/${v.name}`,
    }));
  const main = findView(model, object, 'list');
  return [
    {
      name: 'list',
      label: main ? label(main.label, lang) : t('view.all', lang),
      href: `/${object}`,
    },
    ...tabs,
  ];
}

/** System columns a list may show besides the object's own fields (as core allows). */
const SYSTEM_COLUMNS = ['record_name', 'created_at', 'updated_at', 'created_by', 'updated_by'];

/** Every column a list of the object can show, labelled, for the column chooser. */
export function columnChoices(
  model: SpecModel,
  def: ObjectDef,
  view: string,
  lang: Lang,
): { field: string; label: string }[] {
  const names = [
    ...(def.naming ? ['record_name'] : []),
    ...def.fields.filter((f) => f.type !== 'table' && !f.hidden).map((f) => f.name),
    ...SYSTEM_COLUMNS.filter((n) => n !== 'record_name' || !def.naming),
    // Over links only what the app's builder put there: all of them would be too many.
    ...listColumns(model, def.name, view).filter((n) => n.includes('.')),
  ];
  return [...new Set(names)].map((n) => ({
    field: n,
    label: label(fieldAt(model, def, n, lang).label, lang),
  }));
}

/** Columns of a list: a saved view's (known ones only), the spec view's, or the defaults. */
export function listColumns(
  model: SpecModel,
  object: string,
  view = 'list',
  applied?: Pick<SavedFilter, 'columns'>,
): string[] {
  const def = objectDef(model, object);
  const own = applied?.columns
    ?.map((c) => c.field)
    .filter((n) => fieldAt(model, def, n, 'en').name === n);
  if (own?.length) return own;
  const v = findView(model, object, view);
  // The rows of a tree stand under their parent.
  const parent = v?.type === 'tree' ? v.parent : undefined;
  return listDef(model, object, view)?.columns ?? defaultColumns(def).filter((n) => n !== parent);
}

/** In the address: `table` or `cards` for a list that can be both (D-316). */
export const AS = '_as';

export function listQuery(model: SpecModel, object: string, query: string, view = 'list'): string {
  const v = listDef(model, object, view);
  const q = withDefaults(query, {
    ...(v?.sort ? { sort: v.sort } : {}),
    ...(v?.page_size ? { limit: v.page_size } : {}),
  });
  const p = new URLSearchParams(q);
  const as = p.has(AS);
  p.delete(AS);
  const all = [v?.filter, as ? p.toString() : q].filter(Boolean).join('&');
  return currentParts(objectDef(model, object), all);
}

/** Linked records to look up for titles: object → ids. */
export function linkTargets(
  def: ObjectDef,
  docs: DocLike[],
  fields: readonly Field[] = def.fields,
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (f: Field, v: unknown): void => {
    if (f.type !== 'link' || typeof v !== 'string' || !f.to) return;
    if (!out.has(f.to)) out.set(f.to, new Set());
    out.get(f.to)!.add(v);
  };
  for (const d of docs) {
    for (const f of fields) {
      if (f.type === 'table' && Array.isArray(d[f.name])) {
        for (const row of d[f.name] as Record<string, unknown>[]) {
          for (const c of f.fields ?? []) add(c, row[c.name]);
        }
      } else add(f, d[f.name]);
    }
  }
  return out;
}

/** Linked records as the reader sees them; none of an object their role does not read at all. */
async function readable(source: DataSource, object: string, ids: string[]): Promise<DocLike[]> {
  try {
    return await source.lookup(object, ids);
  } catch (e) {
    if (e instanceof SourceError && e.status === 403) return [];
    throw e;
  }
}

/** The records with what the paths name behind their links (D-285), as far as it may be read. */
export const withFar = (
  source: DataSource,
  model: SpecModel,
  def: ObjectDef,
  docs: readonly DocLike[],
  paths: readonly string[],
): Promise<DocLike[]> =>
  fillFar(model.objects, def, docs, paths, (object, ids) => readable(source, object, ids));

/** Fetches titles for linked records: `object:id` → title. */
export async function loadTitles(
  source: DataSource,
  model: SpecModel,
  targets: Map<string, Set<string>>,
): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  await Promise.all(
    [...targets].map(async ([object, ids]) => {
      if (object === 'user') {
        for (const m of await source.members(true)) {
          if (ids.has(m.id)) titles.set(`user:${m.id}`, m.full_name ?? m.email);
        }
        return;
      }
      const def = model.objects.find((o) => o.name === object);
      for (const d of await readable(source, object, [...ids])) {
        titles.set(`${object}:${d.id}`, recordTitle(def, d));
      }
    }),
  );
  return titles;
}

/** @internal What the named fields need besides the records: values over links, and titles. */
export async function loadShown(
  source: DataSource,
  model: SpecModel,
  def: ObjectDef,
  docs: readonly DocLike[],
  names: readonly string[],
): Promise<{ rows: DocLike[]; titles: Map<string, string> }> {
  const rows = await withFar(source, model, def, docs, names);
  const fields = names.flatMap((n) => nearOrFar(model.objects, def, n) ?? []);
  return { rows, titles: await loadTitles(source, model, linkTargets(def, rows, fields)) };
}

/** @internal Shared with the other view models. */
/** @internal A cell of an object's field; select cells carry the tone of their value (D-203). */
export function objectCell(
  def: ObjectDef,
  f: Field,
  v: unknown,
  fmt: FormatOptions,
  record?: DocLike,
): Cell {
  const c = cell(f, v, fmt, record);
  const w = widgetText(def, f, v, record, fmt);
  if (w !== undefined) {
    c.text = w;
    c.widget = { name: f.widget!, record };
  }
  if (f.type === 'multiselect' && Array.isArray(v) && w === undefined) {
    const tones = tonesOf(def, f);
    const texts = optionLabels(f, v, fmt.lang);
    c.badges = v.map((x: string, i) => ({ text: texts[i]!, tone: tones?.[x] ?? 'neutral' }));
  }
  if (f.type === 'select' && typeof v === 'string') {
    const tone = tonesOf(def, f)?.[v];
    if (tone) c.tone = tone;
  }
  return c;
}

export const replacedBadge = (lang: Lang): StateBadge => ({
  value: 'replaced',
  label: t('amend.replaced', lang),
  tone: 'neutral',
});
const replacedCell = (lang: Lang): Omit<Cell, 'value'> => ({
  text: t('amend.replaced', lang),
  tone: 'neutral',
});

/** @internal The same in a list. */
export const cellOf = (
  def: ObjectDef,
  f: Field,
  value: unknown,
  fmt: FormatOptions,
  d: DocLike,
): Cell =>
  // Its state no longer counts: a corrected record took its place (D-250).
  f.name === def.workflow?.field && isReplaced(d)
    ? { ...replacedCell(fmt.lang), value }
    : objectCell(def, f, value, fmt, d);

export function cell(f: Field, v: unknown, fmt: FormatOptions, record?: object): Cell {
  const c: Cell = { text: formatValue(f, v, fmt, record), value: v };
  if (f.type === 'link' && typeof v === 'string' && f.to && f.to !== 'user') {
    c.href = `/${f.to}/${v}`;
  }
  return c;
}

/** @internal Shared with the other view models. */
export function fmtOf(
  model: SpecModel,
  o: ViewOptions,
  titles: Map<string, string>,
): FormatOptions {
  const zone = o.timeZone ?? model.app.timezone;
  return {
    lang: o.lang,
    ...(o.locale ? { locale: o.locale } : {}),
    titles,
    ...(model.app.currency ? { currency: model.app.currency } : {}),
    ...(zone ? { timeZone: zone } : {}),
    href: (to, id) => hrefFor(model, o.roles, to, id),
  };
}

/**
 * The address of a record, of a list with its filter (`machine?hall=north`) or of a page
 * (`page:home`); undefined where these roles cannot open it (D-339).
 */
export function hrefFor(
  model: SpecModel,
  roles: string[] | undefined,
  to: string,
  id?: string,
): string | undefined {
  const [name = '', query] = to.split(/\?(.*)/s);
  const search = query ? `?${query}` : '';
  if (name.startsWith('page:')) {
    const page = name.slice('page:'.length);
    return model.pages?.some((p) => p.name === page) ? `/p/${page}${search}` : undefined;
  }
  const def = model.objects.find((d) => d.name === name);
  if (!def || !can(def, roles, 'read')) return undefined;
  return `/${name}${id === undefined ? '' : `/${encodeURIComponent(id)}`}${search}`;
}

/** The value of a group in words. */
export function groupText(
  f: Field,
  key: string | null,
  by: DateUnit | undefined,
  fmt: FormatOptions,
  lang: Lang,
): string {
  if (key === null) return t('dash.none', lang);
  if (by) return periodLabel(key, by, lang);
  return formatValue(f, f.type === 'bool' ? key === 'true' : key, fmt) || key;
}
