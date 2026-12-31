// SPDX-License-Identifier: AGPL-3.0-or-later
import type { CodeModel } from './codes.js';
import { fitsNow } from './patterns.js';
import { marksFor, type Mark } from './marks.js';
import { clockValue } from './clock.js';
import {
  amendBlocker,
  isLocked,
  isReplaced,
  copyValues,
  access,
  allows,
  type Access,
  can,
  computeRows,
  computeTop,
  rowWorkedOut,
  workedOut,
  defaultValue,
  hasComputed,
  transitionsFrom,
  type Field,
  type FormSection,
  type ListViewDef,
  type ObjectDef,
  type SpecModel,
  type Transition,
  type ViewDef,
  type IconName,
  localDate,
  brokenChecks,
  farField,
  fillFar,
  parseGroupBy,
  type DateUnit,
  nearOrFar,
  checkText,
  readsOf,
  type CheckRule,
} from '@specdesk/spec/browser';
import { label, t, t as tr, type Lang } from '../i18n.js';
import { matches, withDefaults } from './filters.js';
import type { RecordCard } from './cards.js';
import type { StripModel } from './status.js';
import { stateBadge, tonesOf, type StateBadge, type StateTone } from './workflow.js';
import {
  alignOf,
  formatValue,
  measured,
  optionLabels,
  periodLabel,
  recordTitle,
  type FormatOptions,
} from './format.js';
import { widgetText } from './components.js';
import {
  type ApiIssue,
  type CommentItem,
  type AssignmentItem,
  type DataSource,
  type ApprovalState,
  type DocLike,
  type NamedUser,
  type ListPage,
  type SavedFilter,
  type ViewColumn,
  SourceError,
} from './source.js';

import { activityModels, tamperedText, type ActivityModel } from './activity.js';
import { sayIssue } from './say-error.js';
import { roleLabel } from './role-label.js';

/** Events per page of a record's activity (form and text render). */
export const ACTIVITY_PAGE = 10;

export interface ViewOptions {
  lang: Lang;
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
  applied?: { id: string; name: string; default: boolean; mine: boolean; dropped?: string[] };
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
  if (savedKey(q)) return q;
  const d = saved.find((f) => f.default);
  return d ? [d.query, q].filter(Boolean).join('&') : q;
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

/**
 * Runs a bulk action one row at a time through the normal record API, so every row gets
 * its own permission, validation and version check; failures do not stop the rest.
 */
/** The code the API gives each kind of blocker. */
const BLOCKED = {
  state: 'DV015',
  role: 'PE001',
  if: 'DV016',
  require: 'DV017',
  approval: 'DV027',
  not_by: 'DV031',
} as const;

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

export interface FormField {
  name: string;
  label: string;
  type: Field['type'];
  required: boolean;
  /** Not editable here: readonly, computed or no write permission. */
  readonly: boolean;
  /** A computed field (D-066): shown, never sent. */
  computed?: boolean;
  /** App component that shows the value (faz-12/04b); `text` is its text form. */
  widget?: string;
  /**
   * A default that is worked out (D-382), where it can be typed over: what it gives now, and
   * whether the field says something else.
   */
  worked?: { text: string; typed: boolean };
  value: unknown;
  text: string;
  /** Drawn under the value (D-312). */
  drawn?: CodeModel;
  /** `CODE message` of the first issue at this field. */
  error?: string;
  options?: { value: string; label: string }[];
  badges?: Cell['badges'];
  /** Meaning of a select's value (D-203). */
  tone?: StateTone;
  link?: { object: string; href?: string };
  table?: {
    columns: Column[];
    /** `errors`: `field: CODE message` lines; `issues`: the same by child field. */
    rows: {
      cells: Cell[];
      errors: string[];
      issues: Record<string, string>;
      /** As `worked` of a field, by child field. */
      worked?: Record<string, NonNullable<FormField['worked']>>;
    }[];
  };
}

/** A form section or tab with the names of its shown fields, in order. */
export interface FormSectionModel {
  kind: FormSection['kind'];
  label?: string;
  columns: FormSection['columns'];
  fields: string[];
}

/** Where a copy comes from. `left`: labels of fields that had a value and start empty. */
export interface CopyOrigin {
  title: string;
  href: string;
  left: string[];
}

export interface FormViewModel {
  kind: 'form';
  /** Layout of `fields` (one unlabeled section when the object has no form view). */
  sections: FormSectionModel[];
  object: string;
  mode: 'create' | 'edit';
  id?: string;
  title: string;
  /** Its number, when the title is something else. */
  number?: string;
  version?: number;
  fields: FormField[];
  /** Issues not tied to a shown field: `target CODE message`. */
  errors: string[];
  canSave: boolean;
  /** The workflow is over: values are shown to read until the user asks to edit (D-225). */
  reading?: true;
  /** Names of up to four fields shown under the title: the list's columns with a value. */
  summary?: string[];
  canDelete: boolean;
  /** Screen of a new record with this one's values (edit mode, may create; faz-21/01). */
  copyHref?: string;
  /** The record may come back on a rhythm (edit mode, may create; faz-23/03). */
  canRepeat?: true;
  /** The alerts of its live values (D-345; edit mode, for the text form). */
  silence?: { told: boolean; silenced?: string };
  /** Its live values, for the text. */
  signals?: { label: string; text: string; old?: string }[];
  /** The user may replace the record with a corrected one (edit mode, D-250). */
  canAmend?: true;
  /** The record this one corrects, and the one that took its place. */
  corrects?: { name: string; href: string };
  replacedBy?: { name: string; href: string };
  /** Its state lets nobody change it (D-253). */
  locked?: boolean;
  /** Create mode: the record the values come from, and the fields it does not hand on. */
  copyOf?: CopyOrigin;
  /** Workflow transitions from the record's current state (edit mode, D-073). */
  transitions?: TransitionModel[];
  /** Transitions that need several people, whoever may run them (D-254). */
  approvals?: ApprovalModel[];
  /** The record's workflow state as a badge (edit mode, D-074). */
  state?: StateBadge;
  /** Records linking to this one (form view `related`, edit mode; filled by loadFormView). */
  related?: RelatedListModel[];
  /** Comments, oldest first (edit mode, faz-15/01b; filled by loadFormView). */
  comments?: CommentModel[];
  /** Assignments, open first (edit mode, faz-15/02b; filled by loadFormView). */
  assignments?: AssignmentModel[];
  /** Latest activity, newest first (edit mode, faz-15/03b; filled by loadFormView). */
  activity?: ActivityModel[];
  /** The record's code, as the form view asks for it (edit mode, D-312). */
  drawn?: CodeModel;
  /** The history does not fit: it was changed in the database itself (faz-32/08). */
  tampered?: string;
  /** Older activity exists. */
  activityMore?: boolean;
}

/** An assignment as screens show it. */
export interface AssignmentModel {
  id: string;
  user: string;
  email: string;
  /** Due date as shown, or undefined. */
  due?: string;
  /** Raw due date, YYYY-MM-DD. */
  dueDate: string | null;
  overdue: boolean;
  done: boolean;
  mine: boolean;
}

/** The options of a view in the app's time zone (D-240), unless they name another. */
export function inZone(model: SpecModel, o: ViewOptions): ViewOptions {
  const zone = o.timeZone ?? model.app.timezone;
  return zone ? { ...o, timeZone: zone } : o;
}

/** Today's date (YYYY-MM-DD) in the time zone, by the view's clock. */
export const todayIn = (o: ViewOptions): string => localDate(o.now ?? new Date(), o.timeZone);

/** Assignments as screens show them: name, local due date, overdue when open and past due. */
export function assignmentModels(items: AssignmentItem[], o: ViewOptions): AssignmentModel[] {
  const fmt: FormatOptions = { lang: o.lang, ...(o.timeZone ? { timeZone: o.timeZone } : {}) };
  const due: Field = { name: 'due', type: 'date', label: {}, required: false } as Field;
  const today = todayIn(o);
  return items.map((a) => ({
    id: a.id,
    user: a.user.name ?? a.user.email,
    email: a.user.email,
    ...(a.due_date ? { due: formatValue(due, a.due_date, fmt) } : {}),
    dueDate: a.due_date,
    overdue: !a.done_at && a.due_date !== null && a.due_date < today,
    done: a.done_at !== null,
    mine: a.mine,
  }));
}

/** A comment as screens show it. */
export interface CommentModel {
  id: string;
  author: string;
  at: string;
  body: string;
  edited: boolean;
  mine: boolean;
}

/** Comments of a record as screens show them: author name, local time. */
export function commentModels(items: CommentItem[], o: ViewOptions): CommentModel[] {
  const fmt: FormatOptions = { lang: o.lang, ...(o.timeZone ? { timeZone: o.timeZone } : {}) };
  const at: Field = { name: 'at', type: 'datetime', label: {}, required: false } as Field;
  return items.map((c) => ({
    id: c.id,
    author: c.author ? (c.author.name ?? c.author.email) : t('comments.removedUser', o.lang),
    at: formatValue(at, c.created_at, fmt),
    body: c.body,
    edited: c.edited_at !== null,
    mine: c.mine,
  }));
}

/** A transition button: runs when allowed; otherwise `reason` says why not. */
export interface TransitionModel {
  name: string;
  label: string;
  to: string;
  /** The state it leads to, in words. */
  toLabel: string;
  allowed: boolean;
  reason?: string;
  /** Fields the transition sets (the form asks before running it). */
  sets: string[];
  /** Run for somebody the user stands in for (faz-24/03c): their id. */
  behalf?: string;
  /** Print view to send once it ran (faz-25/05). */
  send?: string;
}

/** A transition that needs several people, and who approved so far (D-254). */
export interface ApprovalModel {
  name: string;
  label: string;
  have: number;
  need: number;
  text: string;
}

/** A list of the records of another object that link to the form's record. */
export interface RelatedListModel {
  object: string;
  linkField: string;
  title: string;
  columns: Column[];
  rows: ListViewModel['rows'];
  total: number;
  /** The full list, filtered to this record. */
  href: string;
  /** Create with the link pre-filled; absent without create permission. */
  newHref?: string;
}

/** Rows a related list shows on a form. */
export const RELATED_LIMIT = 5;

const LIST_SKIP = new Set(['longtext', 'attachment', 'table']);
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

/**
 * What a longer form says under its title: the columns the app picked for its list, without the
 * title and the state, which stand above. A short form shows them all at once anyway.
 */
function summaryOf(model: SpecModel, def: ObjectDef, vm: FormViewModel): string[] {
  if (vm.sections.filter((s) => s.fields.length).length < 2 && vm.fields.length <= 8) return [];
  const list = findView(model, def.name, 'list');
  const columns = list?.type === 'list' && list.columns ? list.columns : defaultColumns(def);
  return columns
    .filter((n) => {
      const f = vm.fields.find((x) => x.name === n);
      return (
        f?.text && n !== def.title_field && n !== def.workflow?.field && !LIST_SKIP.has(f.type)
      );
    })
    .slice(0, 4);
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
function listDef(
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

/** What a list view asks the API for: its base filter, then the user's query with view defaults. */
/** Unsaved changes of the list's columns and density on screen (faz-16/03b). */
export interface ListDraft {
  columns?: ViewColumn[];
  density?: 'comfortable' | 'compact';
  /** Without the groups of the view: a few of its records elsewhere. */
  flat?: true;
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
  if (!p.has(AS)) return [v?.filter, q].filter(Boolean).join('&');
  p.delete(AS);
  return [v?.filter, p.toString()].filter(Boolean).join('&');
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

const replacedBadge = (lang: Lang): StateBadge => ({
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

const formDefOf = (model: SpecModel, object: string) => {
  const v = findView(model, object, 'form');
  return v?.type === 'form' ? v : undefined;
};

/** The fields behind links that the layout of the form names (faz-29/03c). */
export const farOfForm = (model: SpecModel, object: string): string[] =>
  (formDefOf(model, object)?.layout ?? []).flatMap((s) => s.fields.filter((n) => n.includes('.')));

export interface FormFar {
  /** The links as they were followed, and the values under their paths. */
  doc: Record<string, unknown>;
  titles: Map<string, string>;
}

/** Reads them for a form whose links have the values in `doc`. */
export async function loadFormFar(
  source: DataSource,
  model: SpecModel,
  object: string,
  doc: Record<string, unknown>,
): Promise<FormFar> {
  const names = farOfForm(model, object);
  const from = { id: '', record_name: '', version: 0, ...doc };
  const { rows, titles } = await loadShown(source, model, objectDef(model, object), [from], names);
  return { doc: rows[0]!, titles };
}

/** Form screen data; `doc` undefined = create mode; `values` = unsaved edits. */
export function formView(
  model: SpecModel,
  object: string,
  doc: DocLike | undefined,
  o: ViewOptions,
  extra: {
    values?: Record<string, unknown>;
    issues?: ApiIssue[];
    titles?: Map<string, string>;
    /** Create mode: starting values instead of defaults (e.g. a link from a related list). */
    prefill?: Record<string, unknown>;
    copyOf?: CopyOrigin;
    /** Fields to type in also when the workflow is over. */
    edit?: boolean;
    /** Approvals given so far, by transition (D-254). */
    approvals?: Map<string, GivenApprovals>;
    barred?: Map<string, string>;
    /** People the user may run a transition for, by its name (faz-24/03c). */
    behalf?: Map<string, NamedUser[]>;
    /** What the layout names behind links (`loadFormFar`). */
    far?: FormFar;
  } = {},
): FormViewModel {
  const def = objectDef(model, object);
  const fmt = fmtOf(model, o, extra.titles ?? new Map());
  const mine = (a: Access): boolean =>
    !!doc && allows(def, a, doc, { userId: o.userId, now: o.now, assumeLinked: true });
  const replaced = !!doc && isReplaced(doc);
  const locked = !!doc && !replaced && isLocked(def, doc);
  const canWrite = doc
    ? !replaced && !locked && mine(access(def, o.roles, 'update'))
    : can(def, o.roles, 'create');
  let issues = [...(extra.issues ?? [])];
  const used = new Set<ApiIssue>();
  const issueAt = (target: string): string | undefined => {
    const i = issues.find((x) => x.target === target);
    if (!i) return undefined;
    used.add(i);
    return `${i.code} ${i.message}`;
  };
  const now = o.now ?? new Date();
  const valueOf = (f: Field): unknown =>
    extra.values && f.name in extra.values
      ? extra.values[f.name]
      : doc
        ? doc[f.name]
        : extra.prefill && f.name in extra.prefill
          ? extra.prefill[f.name]
          : def.workflow?.field === f.name
            ? def.workflow.initial // what the server stores on insert (faz-9/08b)
            : f.rollup
              ? 0 // nothing links to a new record yet (D-279)
              : defaultValue(f, now, def.timezone);

  // Live computed values (D-066) while creating or editing: the server stores the same.
  const editing = !doc || (extra.values !== undefined && Object.keys(extra.values).length > 0);
  const reading =
    canWrite &&
    !editing &&
    !extra.edit &&
    !!def.workflow?.final.includes(String(doc[def.workflow.field]));
  let live: Record<string, unknown> | undefined;
  if (editing && hasComputed(def)) {
    live = Object.fromEntries(def.fields.map((f) => [f.name, valueOf(f)]));
    const record = { ...doc, ...live };
    for (const { name, type } of def.fields) {
      const v = live[name];
      if (type === 'table' && Array.isArray(v))
        live[name] = computeRows(
          def,
          name,
          (v as Record<string, unknown>[]).map((r) => ({ ...r })),
          now,
          record,
          { rows: doc?.[name] as Record<string, unknown>[], was: doc },
        );
    }
    const typed = new Set(
      Object.entries(extra.values ?? {}).flatMap(([k, v]) => (v === null || v === '' ? [] : [k])),
    );
    Object.assign(live, computeTop(def, { ...doc, ...live }, now, doc && { doc, typed }));
  }

  // What its amounts are in: the currency as chosen now.
  const cur = def.fields.find((f) => f.name === def.currency?.field);
  const priced = cur && { [cur.name]: live ? live[cur.name] : (valueOf(cur) ?? null) };

  // The rules between fields as soon as somebody typed a value they read; the server asks as well.
  if (def.checks && editing) {
    const typedIn = Object.keys(extra.values ?? {});
    const whole = Object.fromEntries(def.fields.map((f) => [f.name, valueOf(f)]));
    const asked = { ...doc, ...whole, ...live };
    const broken = brokenChecks(def, asked, undefined, now);
    const said = (c: CheckRule) => checkText(c, model.app.languages?.[0]);
    // One the server refused is over once it holds.
    issues = issues.filter((i) => i.code !== 'DV029' || broken.some((c) => said(c) === i.message));
    for (const c of brokenChecks(def, asked, doc, now)) {
      const target = `${object}.${c.field}`;
      const touched = readsOf(c.must).some(
        (n) => typedIn.includes(n) || (doc && def.fields.find((f) => f.name === n)?.computed),
      );
      if (touched && !issues.some((i) => i.target === target))
        issues.push({ target, code: 'DV029', message: said(c) });
    }
  }

  // A text that can no longer fit its pattern, while it is typed; half of one is no mistake yet.
  const fits = fitsNow();
  if (editing && fits) {
    const ask = (f: Field, value: unknown, target: string) => {
      if (f.pattern === undefined || typeof value !== 'string' || value === '') return;
      const state = fits(f.pattern, value);
      if (state === 'yes') issues = issues.filter((i) => i.code !== 'DV030' || i.target !== target);
      else if (state === 'no' && !issues.some((i) => i.target === target))
        issues = [
          ...issues,
          { target, code: 'DV030', message: checkText({ message: f.pattern_message ?? {} }) },
        ];
    };
    for (const f of def.fields) {
      const typed = extra.values?.[f.name];
      if (typed === undefined) continue;
      ask(f, typed, `${object}.${f.name}`);
      if (f.fields && Array.isArray(typed))
        (typed as Record<string, unknown>[]).forEach((r, i) => {
          for (const c of f.fields!) ask(c, r[c.name], `${object}.${f.name}[${i}].${c.name}`);
        });
    }
  }

  const fields: FormField[] = def.fields
    .filter((f) => !f.hidden)
    .map((f) => {
      const value = live ? live[f.name] : valueOf(f);
      const ff: FormField = {
        name: f.name,
        label: label(f.label, o.lang),
        type: f.type,
        required: f.required && f.worked === undefined,
        readonly: !canWrite || reading || f.readonly || f.computed !== undefined,
        value,
        text: widgetText(def, f, value, doc, fmt) ?? formatValue(f, value, fmt, priced),
      };
      if (f.widget) ff.widget = f.widget;
      if (f.code && typeof value === 'string' && value) ff.drawn = { kind: f.code, text: value };
      const { badges, tone } = objectCell(def, f, value, fmt);
      if (badges) ff.badges = badges;
      if (tone) ff.tone = tone;
      if (f.computed !== undefined || f.rollup || f.live) ff.computed = true;
      if (f.worked !== undefined && !ff.readonly) {
        const w = workedOut(def, f.name, { ...doc, ...live }, now)!;
        ff.worked = { text: formatValue(f, w.value, fmt, priced), typed: !w.same };
      }
      const err = issueAt(`${object}.${f.name}`);
      if (err) ff.error = err;
      if (f.options)
        ff.options = f.options.map((x) => ({ value: x.value, label: label(x.label, o.lang) }));
      if (f.type === 'link' && f.to) {
        ff.link = { object: f.to };
        if (typeof value === 'string' && f.to !== 'user') ff.link.href = `/${f.to}/${value}`;
      }
      if (f.type === 'table') {
        const cols = (f.fields ?? []).filter((c) => !c.hidden);
        const rows = Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
        ff.table = {
          columns: cols.map((c) => ({
            field: c.name,
            label: label(c.label, o.lang),
            type: c.type,
            align: alignOf(c),
          })),
          rows: rows.map((r, i) => {
            const issues: Record<string, string> = {};
            for (const c of cols) {
              const e = issueAt(`${object}.${f.name}[${i}].${c.name}`);
              if (e) issues[c.name] = e;
            }
            const worked = ff.readonly
              ? []
              : [...rowWorkedOut(def, f.name, r, now, { ...doc, ...live })].map(([k, w]) => {
                  const text = formatValue(
                    f.fields!.find((c) => c.name === k)!,
                    w.value,
                    fmt,
                    priced,
                  );
                  return [k, { text, typed: !w.same }] as const;
                });
            return {
              ...(worked.length ? { worked: Object.fromEntries(worked) } : {}),
              cells: cols.map((c) => cell(c, r[c.name], fmt, priced)),
              errors: Object.entries(issues).map(([k, e]) => `${k}: ${e}`),
              issues,
            };
          }),
        };
      }
      return ff;
    });

  // Form view (D-052): rules on the current values, then sections in layout order.
  const formDef = formDefOf(model, object);
  const vals: Record<string, unknown> = Object.fromEntries(fields.map((f) => [f.name, f.value]));
  const hidden = new Set<string>();
  const who = { userId: o.userId, now: o.now };
  for (const [name, r] of Object.entries(formDef?.rules ?? {})) {
    const f = fields.find((x) => x.name === name);
    if (!f) continue;
    if (r.show_if && !matches(r.show_if, vals, def, who)) hidden.add(name);
    if (r.require_if && matches(r.require_if, vals, def, who)) f.required = true;
  }
  const shown = fields.filter((f) => !hidden.has(f.name));
  // Values behind links are only shown; those of a link that changed since are not its own.
  for (const name of farOfForm(model, object)) {
    const f = fieldAt(model, def, name, o.lang);
    const first = name.split('.')[0]!;
    const same = extra.far && extra.far.doc[first] === fields.find((x) => x.name === first)?.value;
    const value = same ? extra.far!.doc[name] : undefined;
    const c = cell(f, value, fmtOf(model, o, extra.far?.titles ?? new Map()), extra.far?.doc);
    if (hidden.has(first)) continue;
    shown.push({
      name,
      label: label(f.label, o.lang),
      type: f.type,
      required: false,
      readonly: true,
      computed: true,
      value,
      text: c.text,
      ...(f.code && typeof value === 'string' && value
        ? { drawn: { kind: f.code, text: value } }
        : {}),
      ...(c.badges ? { badges: c.badges } : {}),
      ...(c.tone ? { tone: c.tone } : {}),
      ...(f.type === 'link' && f.to && typeof value === 'string'
        ? { link: { object: f.to, ...(f.to === 'user' ? {} : { href: `/${f.to}/${value}` }) } }
        : {}),
    });
  }
  let sections: FormSectionModel[] = [
    { kind: 'section', columns: 2, fields: shown.map((f) => f.name) },
  ];
  if (formDef?.layout) {
    const used = new Set<string>();
    const has = (n: string) => shown.some((f) => f.name === n);
    sections = formDef.layout.map((sec) => {
      const out: FormSectionModel = {
        kind: sec.kind,
        columns: sec.columns,
        fields: sec.fields.filter((n) => (used.add(n), has(n))),
      };
      if (sec.label) out.label = label(sec.label, o.lang);
      return out;
    });
    const rest = shown.filter((f) => !used.has(f.name)).map((f) => f.name);
    if (rest.length)
      sections.push({ kind: 'section', columns: 2, label: t('form.other', o.lang), fields: rest });
  }
  const ordered = sections.flatMap((sec) =>
    sec.fields.map((n) => shown.find((f) => f.name === n)!),
  );

  const vm: FormViewModel = {
    kind: 'form',
    sections,
    object,
    mode: doc ? 'edit' : 'create',
    title: doc
      ? recordTitle(def, doc)
      : t('form.new', o.lang, { object: label(def.label, o.lang) }),
    fields: ordered,
    errors: issues.filter((i) => !used.has(i)).map((i) => `${i.target} ${i.code} ${i.message}`),
    canSave: canWrite,
    canDelete: !replaced && !locked && mine(access(def, o.roles, 'delete')),
  };
  if (doc) {
    vm.id = doc.id;
    vm.version = doc.version;
    if (def.naming && ![doc.id, vm.title].includes(doc.record_name)) vm.number = doc.record_name;
    if (reading) vm.reading = true;
    if (formDef?.code)
      vm.drawn =
        formDef.code === 'qr'
          ? { kind: 'qr', text: `/${object}/${doc.id}`, path: true }
          : { kind: 'code128', text: doc.record_name };
    const summary = summaryOf(model, def, vm);
    if (summary.length > 1) vm.summary = summary;
    if (can(def, o.roles, 'create')) vm.copyHref = copyHref(object, doc.id);
    if (def.repeat && !replaced && can(def, o.roles, 'create')) vm.canRepeat = true;
    const other = (key: string) => {
      const to = def.workflow?.amend ? doc[key] : undefined;
      const name = typeof to === 'string' ? extra.titles?.get(`record:${to}`) : undefined;
      return name === undefined ? undefined : { name, href: `/${object}/${String(to)}` };
    };
    const [corrects, replacedBy] = [other('amends'), other('replaced_by')];
    if (corrects) vm.corrects = corrects;
    if (replacedBy) vm.replacedBy = replacedBy;
    if (locked) vm.locked = true;
    if (can(def, o.roles, 'create') && !amendBlocker(def, doc, { roles: o.roles }))
      vm.canAmend = true;
    if (def.workflow) {
      const badge = replaced
        ? replacedBadge(o.lang)
        : stateBadge(def, doc[def.workflow.field], o.lang);
      if (badge) vm.state = badge;
      const actor = { userId: o.userId, roles: o.roles };
      // Transitions of other roles are left out: nothing the user does here makes them run.
      const own = transitionsFrom(def, doc, actor, now).filter(
        (x) => !x.blockers.some((b) => b.kind === 'role'),
      );
      // It only runs, and writes its fields, with the last approval.
      const sets = (t: Transition) => {
        const state = extra.approvals?.get(t.name);
        if (state && state.need - state.have > 1) return [];
        return Object.keys(t.set ?? {}).map((n) =>
          label(def.fields.find((f) => f.name === n)?.label ?? { en: n }, o.lang),
        );
      };
      const states = def.fields.find((f) => f.name === def.workflow!.field)?.options;
      const stateLabel = (s: string) =>
        label(states?.find((x) => x.value === s)?.label ?? { en: s }, o.lang);
      vm.transitions = own.map(({ transition: t, blockers }) => {
        const m: TransitionModel = {
          name: t.name,
          label: label(t.label, o.lang),
          to: t.to,
          toLabel: stateLabel(t.to),
          allowed: blockers.length === 0,
          sets: sets(t),
          ...(t.send ? { send: t.send } : {}),
        };
        if (blockers.length)
          m.reason = blockers
            .map((b) =>
              sayIssue(
                { target: object, code: BLOCKED[b.kind], message: b.message },
                o.lang,
                model,
              ),
            )
            .join(' ');
        // Who ran what is in the history, which only the server reads.
        const barred = extra.barred?.get(t.name);
        if (barred && m.allowed) {
          m.allowed = false;
          m.reason = sayIssue({ target: object, code: 'DV031', message: barred }, o.lang, model);
        }
        const state = extra.approvals?.get(t.name);
        if (state && m.allowed && state.blocked) {
          m.allowed = false;
          m.reason = state.mine
            ? tr('approval.mine', o.lang)
            : tr('approval.waits', o.lang, {
                roles: state.missing.map((r) => roleLabel(r, model.app, o.lang)).join(', '),
              });
        }
        return m;
      });
      const from = transitionsFrom(def, doc, {}, now).map((x) => x.transition);
      for (const t of from) {
        const state = extra.approvals?.get(t.name);
        if (state)
          (vm.approvals ??= []).push({
            name: t.name,
            label: label(t.label, o.lang),
            have: state.have,
            need: state.need,
            text: approvalText(state, o, fmt, model),
          });
        for (const p of extra.behalf?.get(t.name) ?? [])
          vm.transitions.push({
            name: t.name,
            label: tr('approval.forButton', o.lang, {
              name: label(t.label, o.lang),
              person: p.name ?? p.email,
            }),
            to: t.to,
            toLabel: stateLabel(t.to),
            allowed: true,
            sets: sets(t),
            behalf: p.id,
            ...(t.send ? { send: t.send } : {}),
          });
      }
    }
  } else if (extra.copyOf) vm.copyOf = extra.copyOf;
  return vm;
}

/** `blocked`: the user cannot help it on, having approved or standing for no role still needed. */
type GivenApprovals = ApprovalState & { blocked: boolean };

/** Who approved, and who is still needed: "1 of 2 · Ada (24 Dec) · waits for: director". */
function approvalText(
  s: ApprovalState,
  o: ViewOptions,
  fmt: ReturnType<typeof fmtOf>,
  model: SpecModel,
): string {
  const at: Field = { name: 'at', type: 'datetime', label: {}, required: false } as Field;
  return [
    tr('approval.count', o.lang, { have: String(s.have), need: String(s.need) }),
    ...s.given.map(
      (g) =>
        `${g.user.name ?? g.user.email}${g.for ? ` ${tr('approval.for', o.lang, { person: g.for.name ?? g.for.email })}` : ''} (${formatValue(at, g.at, fmt)})`,
    ),
    ...(s.missing.length
      ? [
          tr('approval.waits', o.lang, {
            roles: s.missing.map((r) => roleLabel(r, model.app, o.lang)).join(', '),
          }),
        ]
      : []),
  ].join(' · ');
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
    ? await Promise.all([both(query), filters])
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

/** Loads a record (or none, for create) with link titles, then builds the view model. */
export async function loadFormView(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string | undefined,
  o: ViewOptions,
  start: FormStart = {},
): Promise<FormViewModel | undefined> {
  const data = await loadFormData(source, model, object, id, start, o.lang);
  if (!data) return undefined;
  const far = farOfForm(model, object).length
    ? await loadFormFar(source, model, object, data.doc ?? data.prefill ?? {})
    : undefined;
  const vm = formView(model, object, data.doc, o, { ...data, ...(far ? { far } : {}) });
  if (data.doc) vm.related = await loadRelated(source, model, object, data.doc.id, o);
  if (data.doc && source.comments && objectDef(model, object).comments !== false)
    vm.comments = commentModels(await source.comments(object, data.doc.id), inZone(model, o));
  if (data.doc && source.assignments)
    vm.assignments = assignmentModels(
      await source.assignments(object, data.doc.id),
      inZone(model, o),
    );
  if (data.doc && source.timeline) {
    const page = await source.timeline(object, data.doc.id, { limit: ACTIVITY_PAGE });
    vm.activity = await activityModels(source, model, object, page.data, o);
    if (page.next) vm.activityMore = true;
    if (page.tampered) vm.tampered = tamperedText(model, page.tampered, o);
  }
  return vm;
}

/** Create-mode values from URL parameters: only editable fields of the object. */
export function prefillOf(def: ObjectDef, search: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of new URLSearchParams(search.replace(/^\?/, ''))) {
    const f = def.fields.find((x) => x.name === k);
    if (f && !f.hidden && !f.readonly && f.computed === undefined && f.type !== 'table')
      out[k] = f.type === 'datetime' ? clockValue(v, def.timezone) : v;
  }
  return out;
}

/** Create mode: starting values, or a record to copy (their own values win). */
export interface FormStart {
  prefill?: Record<string, unknown>;
  /** Id of the record to copy, from `?_copy=<id>` (faz-21/01). */
  copy?: string | undefined;
}

export const copyHref = (object: string, id: string): string => `/${object}/new?_copy=${id}`;

/** What the URL of a create form asks for. */
export function formStart(def: ObjectDef, search: string): FormStart {
  const copy = new URLSearchParams(search.replace(/^\?/, '')).get('_copy') ?? undefined;
  return { prefill: prefillOf(def, search), copy };
}

/** The related lists of a record's form view (D-058), each with its first rows. */
export async function loadRelated(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string,
  o: ViewOptions,
): Promise<RelatedListModel[]> {
  const fv = findView(model, object, 'form');
  const lists = fv?.type === 'form' ? (fv.related ?? []) : [];
  // `match` lists the records that share a link with this one (D-194).
  const doc = lists.some((r) => r.match !== undefined) ? await source.get(object, id) : undefined;
  const out: RelatedListModel[] = [];
  for (const r of lists) {
    const def = objectDef(model, r.object);
    if (!can(def, o.roles, 'read')) continue;
    const key = r.match === undefined ? id : doc?.[r.match];
    if (typeof key !== 'string') continue;
    const by = `${r.link_field}=${encodeURIComponent(key)}`;
    const others = r.match !== undefined && r.object === object ? `id[ne]=${id}` : '';
    const q = [by, others, r.sort ? `sort=${r.sort}` : '', `limit=${RELATED_LIMIT}`]
      .filter(Boolean)
      .join('&');
    const page = await source.list(r.object, q);
    const names = r.columns ?? defaultColumns(def).filter((n) => n !== r.link_field);
    const fields = names.map((n) => fieldAt(model, def, n, o.lang));
    const { rows, titles } = await loadShown(source, model, def, page.rows, names);
    const fmt = fmtOf(model, o, titles);
    const rel: RelatedListModel = {
      object: r.object,
      linkField: r.link_field,
      title: label(def.label, o.lang),
      columns: fields.map((f) => ({
        field: f.name,
        label: label(f.label, o.lang),
        type: f.type,
        align: alignOf(f),
      })),
      rows: rows.map((d) => ({
        id: d.id,
        version: d.version,
        href: `/${r.object}/${d.id}`,
        cells: fields.map((f) => objectCell(def, f, d[f.name], fmt, d)),
      })),
      total: page.total,
      href: `/${r.object}?${by}`,
    };
    if (can(def, o.roles, 'create')) rel.newHref = `/${r.object}/new?${by}`;
    out.push(rel);
  }
  return out;
}

/** What a form shows before anyone types: a record, or the starting values of a new one. */
export interface FormData {
  doc: DocLike | undefined;
  titles: Map<string, string>;
  prefill?: Record<string, unknown>;
  copyOf?: CopyOrigin;
  approvals?: Map<string, GivenApprovals>;
  /** Transitions a second person has to run (D-318), with the reason. */
  barred?: Map<string, string>;
  behalf?: Map<string, NamedUser[]>;
}

/** Whether the workflow goes on from the record's state. */
const goesOn = (def: ObjectDef, doc: DocLike): boolean => {
  const wf = def.workflow;
  const state = String(wf && doc[wf.field]);
  return !!wf?.transitions.some((t) => t.from.includes(state));
};

/** A record (none for create) and the titles of its links; undefined when not found. */
export async function loadFormData(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string | undefined,
  start: FormStart = {},
  lang: Lang = 'en',
): Promise<FormData | undefined> {
  const def = objectDef(model, object);
  const doc = id === undefined ? undefined : await source.get(object, id);
  if (id !== undefined && !doc) return undefined;
  let prefill = start.prefill ?? {};
  let copyOf: CopyOrigin | undefined;
  if (id === undefined && start.copy) {
    const from = await source.get(object, start.copy);
    if (!from) return undefined;
    const { values, left } = copyValues(def, from);
    prefill = { ...values, ...prefill };
    copyOf = {
      title: recordTitle(def, from),
      href: `/${object}/${from.id}`,
      left: [...new Set(left.map((f) => label(f.label, lang)))],
    };
  }
  const titles = await loadTitles(
    source,
    model,
    linkTargets(def, doc ? [doc] : [{ id: '', record_name: '', version: 0, ...prefill }]),
  );
  // The records before and after a correction, by their own names (their titles are the same).
  const pair = def.workflow?.amend
    ? [doc?.['amends'], doc?.['replaced_by']].filter((x) => typeof x === 'string')
    : [];
  if (pair.length)
    for (const d of await source.lookup(object, pair))
      titles.set(`record:${d.id}`, def.naming ? d.record_name : recordTitle(def, d));
  // An extra: the record still shows when they cannot be read (offline).
  const steps =
    doc && source.transitions && goesOn(def, doc)
      ? await source.transitions(object, doc.id).catch(() => [])
      : [];
  const approvals = new Map(
    steps.flatMap((x) =>
      x.approvals
        ? [
            [
              x.name,
              { ...x.approvals, blocked: x.blockers.some((b) => b.code === 'DV027') },
            ] as const,
          ]
        : [],
    ),
  );
  const barred = new Map(
    steps.flatMap((x) => {
      const b = x.blockers.find((b) => b.code === 'DV031');
      return b ? [[x.name, b.message] as const] : [];
    }),
  );
  const behalf = new Map(steps.flatMap((x) => (x.for ? [[x.name, x.for] as const] : [])));
  return {
    doc,
    titles,
    ...(doc ? {} : { prefill }),
    ...(copyOf ? { copyOf } : {}),
    ...(approvals.size ? { approvals } : {}),
    ...(barred.size ? { barred } : {}),
    ...(behalf.size ? { behalf } : {}),
  };
}
