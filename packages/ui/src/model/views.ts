// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  access,
  can,
  defaultValue,
  type Field,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec/browser';
import { label, t, type Lang } from '../i18n.js';
import { alignOf, formatValue, recordTitle, type FormatOptions } from './format.js';
import type { ApiIssue, DataSource, DocLike, ListPage } from './source.js';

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

export interface NavItem {
  object: string;
  label: string;
  href: string;
}

export interface Column {
  field: string;
  label: string;
  type: Field['type'];
  align: 'left' | 'right';
}

export interface Cell {
  text: string;
  /** Raw value (for sorting, editing, select styling). */
  value: unknown;
  /** Target of a link value. */
  href?: string;
}

export interface ListViewModel {
  kind: 'list';
  object: string;
  title: string;
  columns: Column[];
  rows: { id: string; href: string; cells: Cell[] }[];
  total: number;
  limit: number;
  offset: number;
  /** Sort keys as written in the query, e.g. `-order_date`. */
  sort: string[];
  /** Filter parameters as written, e.g. `status=draft`. */
  filters: string[];
  canCreate: boolean;
}

export interface FormField {
  name: string;
  label: string;
  type: Field['type'];
  required: boolean;
  /** Not editable here: readonly, computed or no write permission. */
  readonly: boolean;
  value: unknown;
  text: string;
  /** `CODE message` of the first issue at this field. */
  error?: string;
  options?: { value: string; label: string }[];
  link?: { object: string; href?: string };
  table?: {
    columns: Column[];
    /** `errors`: `field: CODE message` lines; `issues`: the same by child field. */
    rows: { cells: Cell[]; errors: string[]; issues: Record<string, string> }[];
  };
}

export interface FormViewModel {
  kind: 'form';
  object: string;
  mode: 'create' | 'edit';
  id?: string;
  title: string;
  version?: number;
  fields: FormField[];
  /** Issues not tied to a shown field: `target CODE message`. */
  errors: string[];
  canSave: boolean;
  canDelete: boolean;
}

const LIST_SKIP = new Set(['longtext', 'attachment', 'table']);
export const MAX_DEFAULT_COLUMNS = 6;

function objectDef(model: SpecModel, object: string): ObjectDef {
  const def = model.objects.find((o) => o.name === object);
  if (!def) throw new Error(`object '${object}' is not in the spec`);
  return def;
}

/** Objects the roles may read, in model order (D-043). */
export function navigation(model: SpecModel, o: ViewOptions): NavItem[] {
  return model.objects
    .filter((d) => can(d, o.roles, 'read'))
    .map((d) => ({ object: d.name, label: label(d.label, o.lang), href: `/${d.name}` }));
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

function fieldOf(def: ObjectDef, name: string, lang: Lang): Field {
  return def.fields.find((f) => f.name === name) ?? NAME_FIELD(lang);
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
        for (const m of await source.members()) {
          if (ids.has(m.id)) titles.set(`user:${m.id}`, m.full_name ?? m.email);
        }
        return;
      }
      const def = model.objects.find((o) => o.name === object);
      for (const d of await source.lookup(object, [...ids])) {
        titles.set(`${object}:${d.id}`, recordTitle(def, d));
      }
    }),
  );
  return titles;
}

function cell(f: Field, v: unknown, fmt: FormatOptions): Cell {
  const c: Cell = { text: formatValue(f, v, fmt), value: v };
  if (f.type === 'link' && typeof v === 'string' && f.to && f.to !== 'user') {
    c.href = `/${f.to}/${v}`;
  }
  return c;
}

function fmtOf(model: SpecModel, o: ViewOptions, titles: Map<string, string>): FormatOptions {
  return {
    lang: o.lang,
    titles,
    ...(model.app.currency ? { currency: model.app.currency } : {}),
    ...(o.timeZone ? { timeZone: o.timeZone } : {}),
  };
}

/** List screen data (D-042). */
export function listView(
  model: SpecModel,
  object: string,
  query: string,
  page: ListPage,
  o: ViewOptions,
  titles: Map<string, string> = new Map(),
): ListViewModel {
  const def = objectDef(model, object);
  const fmt = fmtOf(model, o, titles);
  const fields = defaultColumns(def).map((n) => fieldOf(def, n, o.lang));
  const params = new URLSearchParams(query.replace(/^\?/, ''));
  const filters: string[] = [];
  for (const [k, v] of params)
    if (!['sort', 'limit', 'offset'].includes(k)) filters.push(`${k}=${v}`);
  return {
    kind: 'list',
    object,
    title: label(def.label, o.lang),
    columns: fields.map((f) => ({
      field: f.name,
      label: label(f.label, o.lang),
      type: f.type,
      align: alignOf(f),
    })),
    rows: page.rows.map((d) => ({
      id: d.id,
      href: `/${object}/${d.id}`,
      cells: fields.map((f) => cell(f, d[f.name], fmt)),
    })),
    total: page.total,
    limit: page.limit,
    offset: page.offset,
    sort: (params.get('sort') ?? '').split(',').filter(Boolean),
    filters,
    canCreate: can(def, o.roles, 'create'),
  };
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
  } = {},
): FormViewModel {
  const def = objectDef(model, object);
  const fmt = fmtOf(model, o, extra.titles ?? new Map());
  const mine = (a: string): boolean =>
    a === 'all' || (a === 'own' && !!doc && doc['created_by'] === o.userId);
  const canWrite = doc ? mine(access(def, o.roles, 'update')) : can(def, o.roles, 'create');
  const issues = extra.issues ?? [];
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
        : defaultValue(f, now);

  const fields: FormField[] = def.fields
    .filter((f) => !f.hidden)
    .map((f) => {
      const value = valueOf(f);
      const ff: FormField = {
        name: f.name,
        label: label(f.label, o.lang),
        type: f.type,
        required: f.required,
        readonly: !canWrite || f.readonly || f.computed !== undefined,
        value,
        text: formatValue(f, value, fmt),
      };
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
            return {
              cells: cols.map((c) => cell(c, r[c.name], fmt)),
              errors: Object.entries(issues).map(([k, e]) => `${k}: ${e}`),
              issues,
            };
          }),
        };
      }
      return ff;
    });

  const vm: FormViewModel = {
    kind: 'form',
    object,
    mode: doc ? 'edit' : 'create',
    title: doc
      ? recordTitle(def, doc)
      : t('form.new', o.lang, { object: label(def.label, o.lang) }),
    fields,
    errors: issues.filter((i) => !used.has(i)).map((i) => `${i.target} ${i.code} ${i.message}`),
    canSave: canWrite,
    canDelete: !!doc && mine(access(def, o.roles, 'delete')),
  };
  if (doc) {
    vm.id = doc.id;
    vm.version = doc.version;
  }
  return vm;
}

/** Loads a list page and the titles of its links, then builds the view model. */
export async function loadListView(
  source: DataSource,
  model: SpecModel,
  object: string,
  query: string,
  o: ViewOptions,
): Promise<ListViewModel> {
  const def = objectDef(model, object);
  const page = await source.list(object, query);
  const cols = new Set(defaultColumns(def));
  const titles = await loadTitles(
    source,
    model,
    linkTargets(
      def,
      page.rows,
      def.fields.filter((f) => cols.has(f.name)),
    ),
  );
  return listView(model, object, query, page, o, titles);
}

/** Loads a record (or none, for create) with link titles, then builds the view model. */
export async function loadFormView(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string | undefined,
  o: ViewOptions,
): Promise<FormViewModel | undefined> {
  const data = await loadFormData(source, model, object, id);
  return data && formView(model, object, data.doc, o, { titles: data.titles });
}

/** A record (none for create) and the titles of its links; undefined when not found. */
export async function loadFormData(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string | undefined,
): Promise<{ doc: DocLike | undefined; titles: Map<string, string> } | undefined> {
  const def = objectDef(model, object);
  const doc = id === undefined ? undefined : await source.get(object, id);
  if (id !== undefined && !doc) return undefined;
  const titles = await loadTitles(source, model, linkTargets(def, doc ? [doc] : []));
  return { doc, titles };
}
