// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio view editor (Phase 7/04a): the views of `views/<object>.yaml` read from the file text,
 * and the patch ops an edit of a list view becomes.
 */
import type { Marks } from '@specdesk/spec/browser';
import { LineCounter, isMap, isPair, isScalar, isSeq, parseDocument, type Node } from 'yaml';
import { label as i18nLabel, type Lang } from '../i18n.js';
import {
  labelOps,
  labelText,
  plainText,
  textMap,
  type FieldRow,
  type LabelText,
  type PatchOp,
  labelFor,
  nameFrom,
} from './object-editor.js';
import type { StudioDiagnostic } from './studio.js';

export interface ViewRow {
  name: string;
  type: string;
  label: string;
  /** The label as written, to edit it in one language. */
  text: LabelText;
  /** Who gets to see it; empty: everyone. */
  roles: string[];
  line: number;
  endLine: number;
  problems: StudioDiagnostic[];
}

export interface SortKey {
  field: string;
  desc: boolean;
}

/** `-a,b` as keys, and back. */
export const sortKeys = (text: string): SortKey[] =>
  text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => ({ field: s.replace(/^-/, ''), desc: s.startsWith('-') }));
export const sortText = (keys: SortKey[]): string =>
  keys.map((k) => `${k.desc ? '-' : ''}${k.field}`).join(',');

/** The cards of a list as its form shows them; '' where nothing is named (D-316). */
export interface CardSettings {
  title: string;
  status: string;
  number: string;
  /** The bar: `value` of `of`, a field or a number. */
  value: string;
  of: string;
  picture: string;
  show: string[];
}

export interface ListSettings {
  columns: string[];
  sort: SortKey[];
  filter: string;
  /** Page size as text; '' when the default applies. */
  pageSize: string;
  /** `status`, `-starts_at:month`; '' = in no groups. */
  groupBy: string;
  /** What the numbers of a column mean (D-299). */
  marks: Record<string, Marks>;
  /** None: a table only. */
  cards?: CardSettings;
  /** The select field counted above the list (faz-32/01); '' for none. */
  strip: string;
  /** Its cells can be written into (D-304). */
  edit: boolean;
  /** Number columns with their sum below (D-305). */
  totals: string[];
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
    const roles = isMap(value) ? value.get('roles', true) : undefined;
    const name = String(key.toJSON());
    rows.push({
      name,
      type: isMap(value) ? text(value.get('type', true)) : '',
      label: isMap(lbl)
        ? i18nLabel(lbl.toJSON() as Record<string, string>, lang)
        : text(lbl) || name,
      text: labelText(lbl, lang),
      roles: isSeq(roles) ? roles.items.map((r) => text(r)).filter(Boolean) : [],
      line,
      endLine,
      problems: diagnostics.filter((d) => d.line >= line && d.line <= endLine),
    });
  }
  return { object, views: rows };
}

function cardSettings(n: unknown): { cards?: CardSettings } {
  if (!isMap(n)) return {};
  const fill = n.get('fill', true);
  const show = n.get('show', true);
  const at = (k: string) => text(n.get(k, true));
  return {
    cards: {
      ...{ title: at('title'), status: at('status'), number: at('number') },
      value: isMap(fill) ? text(fill.get('value', true)) : '',
      of: isMap(fill) ? text(fill.get('of', true)) : '',
      picture: at('picture'),
      show: isSeq(show) ? show.items.map((c) => text(c)).filter(Boolean) : [],
    },
  };
}

/** Ops that make the cards `next`; undefined leaves the table alone. */
export function cardOps(
  view: string,
  cur: CardSettings | undefined,
  next: CardSettings | undefined,
): PatchOp[] {
  if (JSON.stringify(cur) === JSON.stringify(next)) return [];
  if (!next) return [{ at: at(view, 'cards'), remove: true }];
  const number = next.of.trim() !== '' && !Number.isNaN(Number(next.of));
  return [
    {
      at: at(view, 'cards'),
      set: {
        ...(next.title ? { title: next.title } : {}),
        ...(next.status ? { status: next.status } : {}),
        ...(next.number ? { number: next.number } : {}),
        ...(next.value
          ? { fill: { value: next.value, of: number ? Number(next.of) : next.of } }
          : {}),
        ...(next.picture ? { picture: next.picture } : {}),
        ...(next.show.length ? { show: next.show } : {}),
      },
    },
  ];
}

/** Settings of one list view (empty when the view is missing). */
export function listSettings(source: string, name: string): ListSettings {
  const doc = parseDocument(source);
  const v = doc.getIn(['views', name], true);
  if (!isMap(v))
    return {
      columns: [],
      sort: [],
      filter: '',
      pageSize: '',
      groupBy: '',
      marks: {},
      strip: '',
      edit: false,
      totals: [],
    };
  const marks = v.get('marks', true);
  const cols = v.get('columns', true);
  const totals = v.get('totals', true);
  const sort = text(v.get('sort', true));
  return {
    columns: isSeq(cols) ? cols.items.map((c) => text(c)).filter(Boolean) : [],
    sort: sortKeys(sort),
    filter: text(v.get('filter', true)),
    pageSize: text(v.get('page_size', true)),
    groupBy: text(v.get('group_by', true)),
    marks: isMap(marks) ? (marks.toJSON() as Record<string, Marks>) : {},
    strip: text(v.get('strip', true)),
    ...cardSettings(v.get('cards', true)),
    edit: text(v.get('edit', true)) === 'true',
    totals: isSeq(totals) ? totals.items.map((c) => text(c)).filter(Boolean) : [],
  };
}

/**
 * Screen route of a view, for the preview: the `list` view is the object's list, the `form`
 * view its first record; other form views have no screen of their own (undefined).
 */
export function viewRoute(object: string, view: string, type = 'list'): string | undefined {
  if (view === 'list' && type === 'list') return `/${object}`;
  if (type === 'print') return `/${object}/@1/print/${view}`;
  if (type === 'form') return view === 'form' ? `/${object}/@1` : undefined;
  return `/${object}/views/${view}`;
}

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
  // The marks of a column go with it.
  const { columns } = next;
  const marks =
    next.marks ??
    (columns?.length
      ? Object.fromEntries(Object.entries(cur.marks).filter(([f]) => columns.includes(f)))
      : cur.marks);
  if (JSON.stringify(marks) !== JSON.stringify(cur.marks))
    ops.push(
      Object.keys(marks).length
        ? { at: at(view, 'marks'), set: marks }
        : { at: at(view, 'marks'), remove: true },
    );
  // So does its sum.
  const totals =
    next.totals ?? (columns?.length ? cur.totals.filter((f) => columns.includes(f)) : cur.totals);
  if (totals.join() !== cur.totals.join())
    ops.push(
      totals.length
        ? { at: at(view, 'totals'), set: totals }
        : { at: at(view, 'totals'), remove: true },
    );
  if (next.edit !== undefined && next.edit !== cur.edit)
    ops.push(
      next.edit ? { at: at(view, 'edit'), set: true } : { at: at(view, 'edit'), remove: true },
    );
  if (next.sort) {
    const s = sortText(next.sort);
    const was = sortText(cur.sort);
    if (s !== was)
      ops.push(s ? { at: at(view, 'sort'), set: s } : { at: at(view, 'sort'), remove: true });
  }
  ops.push(...keyOps(view, 'group_by', cur.groupBy, next.groupBy));
  ops.push(...keyOps(view, 'strip', cur.strip, next.strip));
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

/** View types in the order the studio offers them. */
export const VIEW_KINDS = [
  'list',
  'form',
  'kanban',
  'calendar',
  'master_detail',
  'tree',
  'gantt',
  'report',
  'print',
] as const;
export type ViewKind = (typeof VIEW_KINDS)[number];

const SCALAR = (r: FieldRow) => r.type !== 'table' && r.type !== 'attachment';

/** Ops for a new view that works as it is, or a one-line problem (faz-19/03b). */
export function newViewOps(
  views: ViewRow[],
  /** As people read it; without one the view is named after its type. */
  title: string,
  type: ViewKind,
  rows: FieldRow[],
  lang: Lang = 'en',
  /** The object: a tree needs a link to it. */
  object?: string,
): PatchOp[] | string {
  const taken = (x: string) => views.some((v) => v.name === x);
  let n = nameFrom(title);
  if (!title.trim()) for (let i = 1; !n || taken(n); i++) n = i > 1 ? `${type}_${i}` : type;
  if (!NAME_RE.test(n)) return `'${title.trim()}' has to start with a letter`;
  if (taken(n)) return `'${n}' already exists`;
  const set = newView(type, rows, object);
  if (typeof set === 'string') return set;
  const label = labelFor(title, lang);
  return [{ at: `views.${n}`, set: { ...set, ...(label ? { label } : {}) } }];
}

/** The links of an object to itself: what can be the parent in a tree (faz-22/04). */
export const selfLinks = (rows: FieldRow[], object: string | undefined): string[] =>
  rows.filter((r) => r.type === 'link' && r.settings.to === object).map((r) => r.name);

function newView(
  type: ViewKind,
  rows: FieldRow[],
  object: string | undefined,
): Record<string, unknown> | string {
  const scalars = rows.filter(SCALAR).map((r) => r.name);
  const first = (...types: string[]) => rows.find((r) => types.includes(r.type))?.name;
  switch (type) {
    case 'list':
      return { type, ...(scalars.length ? { columns: scalars.slice(0, 4) } : {}) };
    case 'master_detail':
      return { type, ...(scalars.length ? { columns: scalars.slice(0, 3) } : {}) };
    case 'tree': {
      const parent = selfLinks(rows, object)[0];
      if (!parent) return 'a tree needs a link field to the same object, such as "Part of"';
      const columns = scalars.filter((x) => x !== parent).slice(0, 4);
      return { type, parent, ...(columns.length ? { columns } : {}) };
    }
    case 'form':
      return { type };
    case 'kanban': {
      const group = first('select');
      if (!group) return 'a board needs a select field on the object: its options are the columns';
      const card = scalars.filter((x) => x !== group).slice(0, 3);
      return { type, group_by: group, ...(card.length ? { card } : {}) };
    }
    case 'gantt': {
      const [start, end] = rows.filter((r) => /^date/.test(r.type)).map((r) => r.name);
      const color = first('select');
      return end
        ? { type, start, end, ...(color ? { color_by: color } : {}) }
        : 'a time line needs two date or datetime fields on the object: a start and an end';
    }
    case 'calendar': {
      const date = first('date', 'datetime');
      return date
        ? { type, date_field: date }
        : 'a calendar needs a date or datetime field on the object';
    }
    case 'report': {
      const group = first('select', 'link');
      return { type, ...(group ? { group_by: [group] } : {}), measures: ['count'], totals: true };
    }
    case 'print': {
      const tables = rows.filter((r) => r.type === 'table' && r.children.length);
      return {
        type,
        ...(scalars.length ? { header: scalars.slice(0, 3) } : {}),
        ...(scalars.length > 3 ? { sections: [{ fields: scalars.slice(3) }] } : {}),
        ...(tables.length
          ? {
              tables: Object.fromEntries(
                tables.map((x) => [x.name, x.children.filter(SCALAR).map((c) => c.name)]),
              ),
            }
          : {}),
      };
    }
  }
}

/** Text of the first views file of an object: its list, as the app shows it without one. */
export function newViewsFile(object: string, rows: FieldRow[], name = 'list'): string {
  const columns = rows.filter(SCALAR).slice(0, 4);
  const list = columns.length ? `, columns: [${columns.map((r) => r.name).join(', ')}]` : '';
  return `object: ${object}\nviews:\n  ${name}: { type: list${list} }\n`;
}

/** Ops that set a view's label in one language. */
export const viewLabelOps = (view: ViewRow, value: string, lang: Lang = 'en'): PatchOp[] =>
  labelOps(`views.${view.name}.label`, view.text, value, lang);

export const viewRolesOps = (view: ViewRow, roles: string[]): PatchOp[] => {
  const at = `views.${view.name}.roles`;
  return [roles.length ? { at, set: roles } : { at, remove: true }];
};

export const removeViewOps = (name: string): PatchOp[] => [{ at: `views.${name}`, remove: true }];

export interface FormSection {
  kind: 'section' | 'tab';
  /** Label in the language ('' when none). */
  label: string;
  /** The label is a language map, so an edit sets only this language. */
  labelMap: boolean;
  /** Columns as text; '' when the default (2) applies. */
  columns: string;
  fields: string[];
}

/** Sections and tabs of a form view; undefined when the view has no layout. */
export function formLayout(
  source: string,
  view: string,
  lang: Lang = 'en',
): FormSection[] | undefined {
  const doc = parseDocument(source);
  const layout = doc.getIn(['views', view, 'layout'], true);
  if (!isSeq(layout)) return undefined;
  return layout.items.map((item) => {
    const m = isMap(item) ? item : undefined;
    const kind = m?.has('tab') ? 'tab' : 'section';
    const lbl = m?.get(kind, true);
    const fields = m?.get('fields', true);
    return {
      kind,
      label: isMap(lbl) ? i18nLabel(lbl.toJSON() as Record<string, string>, lang) : text(lbl),
      labelMap: isMap(lbl),
      columns: text(m?.get('columns', true)),
      fields: isSeq(fields) ? fields.items.map((f) => text(f)).filter(Boolean) : [],
    };
  });
}

const sec = (view: string, i: number, key?: string) =>
  `views.${view}.layout.${i}${key ? `.${key}` : ''}`;

/** Ops that make section `i` look like `next` (only what changed). */
export function sectionOps(
  view: string,
  i: number,
  cur: FormSection,
  next: Partial<FormSection>,
  lang: Lang = 'en',
): PatchOp[] | string {
  const ops: PatchOp[] = [];
  const kind = next.kind ?? cur.kind;
  if (kind !== cur.kind) {
    if (cur.label || cur.labelMap) ops.push({ at: sec(view, i, cur.kind), rename: kind });
    else {
      // No label key to rename: the new key carries the new label.
      ops.push({ at: sec(view, i, kind), set: next.label?.trim() || 'Tab' });
      next = { ...next };
      delete next.label;
    }
  }
  if (next.label !== undefined && next.label.trim() !== cur.label) {
    const l = next.label.trim();
    if (cur.labelMap && l) ops.push({ at: sec(view, i, `${kind}.${lang}`), set: l });
    else if (l) ops.push({ at: sec(view, i, kind), set: l });
    else if (kind === 'tab') return 'a tab needs a label';
    else if (cur.label || cur.labelMap) ops.push({ at: sec(view, i, kind), remove: true });
  }
  if (next.columns !== undefined && next.columns !== cur.columns)
    ops.push(
      next.columns
        ? { at: sec(view, i, 'columns'), set: Number(next.columns) }
        : { at: sec(view, i, 'columns'), remove: true },
    );
  if (next.fields && next.fields.join(',') !== cur.fields.join(',')) {
    if (!next.fields.length) return 'a section needs a field: remove the section instead';
    ops.push({ at: sec(view, i, 'fields'), set: next.fields });
  }
  return ops;
}

/** Ops that move `field` from section `from` to the end of section `to`. */
export function moveFieldOps(
  view: string,
  layout: FormSection[],
  field: string,
  from: number,
  to: number,
): PatchOp[] | string {
  if (from === to) return [];
  const rest = layout[from]!.fields.filter((f) => f !== field);
  if (!rest.length)
    return `'${field}' is the last field of its section: remove the section instead`;
  return [
    { at: sec(view, from, 'fields'), set: rest },
    { at: sec(view, to, 'fields'), set: [...layout[to]!.fields, field] },
  ];
}

/** Ops for a new section (or tab) holding `field`, taken from its section when placed. */
export function addSectionOps(
  view: string,
  layout: FormSection[],
  kind: 'section' | 'tab',
  label: string,
  field: string,
): PatchOp[] | string {
  const l = label.trim();
  if (!field) return 'pick a field for the new section';
  if (kind === 'tab' && !l) return 'a tab needs a label';
  const from = layout.findIndex((s) => s.fields.includes(field));
  const ops: PatchOp[] = [];
  if (from >= 0) {
    const rest = layout[from]!.fields.filter((f) => f !== field);
    if (!rest.length)
      return `'${field}' is the last field of its section: remove the section instead`;
    ops.push({ at: sec(view, from, 'fields'), set: rest });
  }
  ops.push({
    at: `views.${view}.layout.-`,
    set: { ...(l || kind === 'tab' ? { [kind]: l } : {}), fields: [field] },
  });
  return ops;
}

/** Ops that remove section `i`; the last one removes the layout (all fields, default order). */
export const removeSectionOps = (view: string, layout: FormSection[], i: number): PatchOp[] =>
  layout.length > 1
    ? [{ at: sec(view, i), remove: true }]
    : [{ at: `views.${view}.layout`, remove: true }];

export const moveSectionOps = (view: string, i: number, by: number): PatchOp[] => [
  { at: sec(view, i), move: by },
];

/** Ops for a first layout: one section with every field in file order. */
export const newLayoutOps = (view: string, fields: string[]): PatchOp[] => [
  { at: `views.${view}.layout`, set: [{ fields }] },
];

/** When a form field shows and must be filled (faz-19/03a). */
export interface FormRule {
  field: string;
  showIf: string;
  requireIf: string;
}

export function formRules(source: string, view: string): FormRule[] {
  const rules = parseDocument(source).getIn(['views', view, 'rules'], true);
  if (!isMap(rules)) return [];
  return rules.items.map((p) => {
    const v = isMap(p.value) ? p.value : undefined;
    return {
      field: text(p.key),
      showIf: text(v?.get('show_if', true)),
      requireIf: text(v?.get('require_if', true)),
    };
  });
}

/** Ops that change the rule of `field` (or add it); a rule with no condition goes away. */
export function ruleOps(
  view: string,
  rules: FormRule[],
  field: string,
  next: { showIf?: string; requireIf?: string },
): PatchOp[] | string {
  if (!field) return 'pick a field for the rule';
  const at = `views.${view}.rules`;
  const cur = rules.find((r) => r.field === field);
  const show = (next.showIf ?? cur?.showIf ?? '').trim();
  const need = (next.requireIf ?? cur?.requireIf ?? '').trim();
  if (!show && !need) {
    if (!cur) return 'write when the rule applies, like status=approved';
    return [{ at: rules.length > 1 ? `${at}.${field}` : at, remove: true }];
  }
  if (!cur)
    return [
      {
        at: `${at}.${field}`,
        set: { ...(show ? { show_if: show } : {}), ...(need ? { require_if: need } : {}) },
      },
    ];
  return (
    [
      ['show_if', show, cur.showIf],
      ['require_if', need, cur.requireIf],
    ] as const
  )
    .filter(([, v, was]) => v !== was)
    .map(([k, v]) => {
      const key = `${at}.${field}.${k}`;
      return v ? { at: key, set: v } : { at: key, remove: true };
    });
}

/** Which records a related list shows: those that link here, or that link where this one does. */
export interface RelatedLink {
  object: string;
  linkField: string;
  /** Link field of this object with the same target (D-194); '' when the list links here. */
  match: string;
}
export interface RelatedRow extends RelatedLink {
  columns: string[];
  sort: string;
}

export function relatedLists(source: string, view: string): RelatedRow[] {
  const rel = parseDocument(source).getIn(['views', view, 'related'], true);
  if (!isSeq(rel)) return [];
  return rel.items.map((item) => {
    const get = (k: string) => (isMap(item) ? item.get(k, true) : undefined);
    const cols = get('columns');
    return {
      object: text(get('object')),
      linkField: text(get('link_field')),
      match: text(get('match')),
      columns: isSeq(cols) ? cols.items.map((c) => text(c)).filter(Boolean) : [],
      sort: text(get('sort')),
    };
  });
}

/** Every related list `object` can have and does not: links here first, then the same target. */
export function relatedChoices(
  object: string,
  links: { name: string; to: string }[],
  objects: { name: string; fields: { name: string; type: string; to?: string }[] }[],
  taken: RelatedLink[],
): RelatedLink[] {
  const here: RelatedLink[] = [];
  const same: RelatedLink[] = [];
  for (const o of objects)
    for (const f of o.fields) {
      if (f.type !== 'link') continue;
      if (f.to === object) here.push({ object: o.name, linkField: f.name, match: '' });
      // Everything links to users: such lists say little.
      if (f.to === 'user') continue;
      for (const l of links)
        if (l.to === f.to) same.push({ object: o.name, linkField: f.name, match: l.name });
    }
  return [...here, ...same].filter(
    (c) =>
      !taken.some(
        (x) => x.object === c.object && x.linkField === c.linkField && x.match === c.match,
      ),
  );
}

export const addRelatedOps = (view: string, lists: RelatedRow[], c: RelatedLink): PatchOp[] => {
  const set = { object: c.object, link_field: c.linkField, ...(c.match ? { match: c.match } : {}) };
  return [
    lists.length
      ? { at: `views.${view}.related.-`, set }
      : { at: `views.${view}.related`, set: [set] },
  ];
};

/** Ops that change the columns or the sort of related list `i`. */
export function relatedOps(
  view: string,
  i: number,
  cur: RelatedRow,
  next: { columns?: string[]; sort?: string },
): PatchOp[] {
  const at = `views.${view}.related.${i}`;
  const ops: PatchOp[] = [];
  if (next.columns && next.columns.join(',') !== cur.columns.join(','))
    ops.push(
      next.columns.length
        ? { at: `${at}.columns`, set: next.columns }
        : { at: `${at}.columns`, remove: true },
    );
  const sort = next.sort?.trim();
  if (sort !== undefined && sort !== cur.sort)
    ops.push(sort ? { at: `${at}.sort`, set: sort } : { at: `${at}.sort`, remove: true });
  return ops;
}

export const removeRelatedOps = (view: string, lists: RelatedRow[], i: number): PatchOp[] => [
  { at: `views.${view}.related${lists.length > 1 ? `.${i}` : ''}`, remove: true },
];

export const moveRelatedOps = (view: string, i: number, by: number): PatchOp[] => [
  { at: `views.${view}.related.${i}`, move: by },
];

/** Op that sets or removes one plain key of a view, when it changed. */
function keyOps(view: string, key: string, cur: string, next: string | undefined): PatchOp[] {
  const v = next?.trim();
  if (v === undefined || v === cur) return [];
  return [v ? { at: at(view, key), set: v } : { at: at(view, key), remove: true }];
}
function namesOps(view: string, key: string, cur: string[], next: string[] | undefined): PatchOp[] {
  if (!next || next.join(',') === cur.join(',')) return [];
  return [next.length ? { at: at(view, key), set: next } : { at: at(view, key), remove: true }];
}
const names = (n: unknown): string[] =>
  isSeq(n) ? n.items.map((c) => text(c)).filter(Boolean) : [];

export interface KanbanSettings {
  groupBy: string;
  /** Select field that colors the cards; '' = none. */
  colorBy: string;
  card: string[];
  filter: string;
  /** Most cards of a column, by option. */
  limits: Record<string, number>;
}

export function kanbanSettings(source: string, view: string): KanbanSettings {
  const v = parseDocument(source).getIn(['views', view], true);
  const get = (k: string) => (isMap(v) ? v.get(k, true) : undefined);
  const limits = get('limits');
  return {
    groupBy: text(get('group_by')),
    colorBy: text(get('color_by')),
    card: names(get('card')),
    filter: text(get('filter')),
    limits: isMap(limits) ? (limits.toJSON() as Record<string, number>) : {},
  };
}

export function kanbanOps(
  view: string,
  cur: KanbanSettings,
  next: Partial<Omit<KanbanSettings, 'limits'>> & { limit?: { option: string; text: string } },
): PatchOp[] | string {
  const ops = [
    ...(next.groupBy ? keyOps(view, 'group_by', cur.groupBy, next.groupBy) : []),
    ...keyOps(view, 'color_by', cur.colorBy, next.colorBy),
    ...namesOps(view, 'card', cur.card, next.card),
    ...keyOps(view, 'filter', cur.filter, next.filter),
  ];
  // Limits are per option of the old group field.
  if (ops.some((o) => o.at === at(view, 'group_by')) && Object.keys(cur.limits).length)
    ops.push({ at: at(view, 'limits'), remove: true });
  if (next.limit) {
    const { option } = next.limit;
    const v = next.limit.text.trim();
    if (v === String(cur.limits[option] ?? '')) return ops;
    if (v && !/^[1-9]\d*$/.test(v)) return 'a limit is a whole number above 0';
    const limits = Object.fromEntries(
      Object.entries({ ...cur.limits, [option]: Number(v) }).filter(([, n]) => n),
    );
    ops.push(
      Object.keys(limits).length
        ? { at: at(view, 'limits'), set: limits }
        : { at: at(view, 'limits'), remove: true },
    );
  }
  return ops;
}

export interface CalendarSettings {
  date: string;
  end: string;
  colorBy: string;
  /** Of a time line only. */
  groupBy?: string;
  /** Of a calendar only: what an entry says. */
  show?: string[];
  filter: string;
}

/** The settings of a time line (faz-22/05) are a calendar's under other keys. */
export function ganttSettings(source: string, view: string): CalendarSettings {
  const v = parseDocument(source).getIn(['views', view], true);
  const get = (k: string) => (isMap(v) ? text(v.get(k, true)) : '');
  return {
    date: get('start'),
    end: get('end'),
    groupBy: get('group_by'),
    colorBy: get('color_by'),
    filter: get('filter'),
  };
}

export const ganttOps = (
  view: string,
  cur: CalendarSettings,
  next: Partial<CalendarSettings>,
): PatchOp[] => [
  ...(next.date ? keyOps(view, 'start', cur.date, next.date) : []),
  ...(next.end ? keyOps(view, 'end', cur.end, next.end) : []),
  ...keyOps(view, 'group_by', cur.groupBy ?? '', next.groupBy),
  ...keyOps(view, 'color_by', cur.colorBy, next.colorBy),
  ...keyOps(view, 'filter', cur.filter, next.filter),
];

export function calendarSettings(source: string, view: string): CalendarSettings {
  const v = parseDocument(source).getIn(['views', view], true);
  const get = (k: string) => (isMap(v) ? text(v.get(k, true)) : '');
  return {
    date: get('date_field'),
    end: get('end_field'),
    colorBy: get('color_by'),
    show: isMap(v) ? names(v.get('show', true)) : [],
    filter: get('filter'),
  };
}

export const calendarOps = (
  view: string,
  cur: CalendarSettings,
  next: Partial<CalendarSettings>,
): PatchOp[] => [
  ...(next.date ? keyOps(view, 'date_field', cur.date, next.date) : []),
  ...keyOps(view, 'end_field', cur.end, next.end),
  ...keyOps(view, 'color_by', cur.colorBy, next.colorBy),
  ...namesOps(view, 'show', cur.show ?? [], next.show),
  ...keyOps(view, 'filter', cur.filter, next.filter),
];

export interface PrintSection {
  label: LabelText;
  fields: string[];
}
export type PrintSize =
  | { kind: 'page' }
  | { kind: 'paper'; width: number; height: number }
  | {
      kind: 'sheet';
      columns: number;
      rows: number;
      margin: [number, number];
      gap: [number, number];
    };
/** A common size of each, to begin with. */
export const NEW_SIZE: Record<PrintSize['kind'], PrintSize> = {
  page: { kind: 'page' },
  paper: { kind: 'paper', width: 62, height: 29 },
  sheet: { kind: 'sheet', columns: 3, rows: 8, margin: [12.9, 7.2], gap: [0, 2.5] },
};

function printSize(v: unknown): PrintSize {
  const get = (path: string[]) => (isMap(v) ? v.getIn(path) : undefined);
  const num = (path: string[]) => Number(get(path) ?? 0);
  const two = (key: string): [number, number] => {
    const x = get(['sheet', key]);
    if (isSeq(x)) return [Number(x.get(0) ?? 0), Number(x.get(1) ?? 0)];
    return [Number(x ?? 0), Number(x ?? 0)];
  };
  if (get(['sheet']))
    return {
      kind: 'sheet',
      columns: num(['sheet', 'columns']),
      rows: num(['sheet', 'rows']),
      margin: two('margin'),
      gap: two('gap'),
    };
  if (get(['paper']))
    return { kind: 'paper', width: num(['paper', 'width']), height: num(['paper', 'height']) };
  return { kind: 'page' };
}

export function printSizeOps(view: string, cur: PrintSize, next: PrintSize): PatchOp[] {
  if (JSON.stringify(cur) === JSON.stringify(next)) return [];
  const { kind, ...rest } = next;
  const short = Object.fromEntries(
    Object.entries(rest).flatMap(([k, x]): [string, unknown][] =>
      !Array.isArray(x) ? [[k, x]] : x[0] === x[1] ? (x[0] ? [[k, x[0]]] : []) : [[k, x]],
    ),
  );
  return [
    ...(cur.kind !== 'page' && cur.kind !== kind ? [{ at: at(view, cur.kind), remove: true }] : []),
    ...(kind === 'page' ? [] : [{ at: at(view, kind), set: short }]),
  ] as PatchOp[];
}

export interface PrintSettings {
  title: LabelText;
  header: string[];
  sections: PrintSection[];
  /** Columns by table field. */
  tables: Record<string, string[]>;
  totals: string[];
  footer: LabelText;
  /** States with DRAFT across the page (D-318). */
  draft: string[];
  /** Records that have it too (D-336). */
  draftWhere: string;
  /** Labels instead of pages (D-319), in millimetres. */
  size: PrintSize;
  /** Emailing it (faz-25/05b); no address: it is not sent. */
  send: { to: string[]; subject: LabelText; text: LabelText };
}

export function printSettings(source: string, view: string, lang: Lang = 'en'): PrintSettings {
  const v = parseDocument(source).getIn(['views', view], true);
  const get = (k: string) => (isMap(v) ? v.get(k, true) : undefined);
  const sections = get('sections');
  const tables = get('tables');
  const send = get('send');
  const of = (m: unknown, k: string) => (isMap(m) ? (m.get(k, true) as Node) : undefined);
  const to = of(send, 'to');
  return {
    title: labelText(get('title'), lang),
    header: names(get('header')),
    sections: isSeq(sections)
      ? sections.items.map((s) => ({
          label: labelText(isMap(s) ? s.get('label', true) : undefined, lang),
          fields: isMap(s) ? names(s.get('fields', true)) : [],
        }))
      : [],
    tables: isMap(tables)
      ? Object.fromEntries(tables.items.map((p) => [text(p.key), names(p.value)]))
      : {},
    totals: names(get('totals')),
    footer: labelText(get('footer'), lang),
    draft: names(isMap(get('draft')) ? of(get('draft'), 'states') : get('draft')),
    draftWhere: text(of(get('draft'), 'where')),
    size: printSize(v),
    send: {
      to: isSeq(to) ? names(to) : text(to) ? [text(to)] : [],
      subject: labelText(of(send, 'subject'), lang),
      text: labelText(of(send, 'text'), lang),
    },
  };
}

/** Ops that say where a print goes by email; without an address it is not sent any more. */
export function printSendOps(
  view: string,
  cur: PrintSettings['send'],
  next: { to?: string; subject?: string; text?: string },
  lang: Lang = 'en',
): PatchOp[] {
  if (next.to !== undefined) {
    if (next.to === cur.to.join(', ')) return [];
    if (!next.to) return [{ at: at(view, 'send'), remove: true }];
    return [
      cur.to.length
        ? { at: at(view, 'send.to'), set: next.to }
        : { at: at(view, 'send'), set: { to: next.to } },
    ];
  }
  return (['subject', 'text'] as const).flatMap((k) =>
    next[k] === undefined ? [] : labelOps(at(view, `send.${k}`), cur[k], next[k], lang),
  );
}

/** The code of the record a form or print view draws (D-312); '' for none. */
export const viewCode = (source: string, view: string): string =>
  text(parseDocument(source).getIn(['views', view, 'code'], true));
export const viewCodeOps = (view: string, code: string): PatchOp[] => [
  code ? { at: at(view, 'code'), set: code } : { at: at(view, 'code'), remove: true },
];

export function printOps(
  view: string,
  cur: PrintSettings,
  next: {
    title?: string;
    footer?: string;
    header?: string[];
    totals?: string[];
    draft?: string[];
    draftWhere?: string;
  },
  lang: Lang = 'en',
): PatchOp[] {
  const states = next.draft ?? cur.draft;
  const where = next.draftWhere ?? cur.draftWhere;
  const same = where === cur.draftWhere && JSON.stringify(states) === JSON.stringify(cur.draft);
  // The short form as long as there is no condition.
  const draft = where ? { ...(states.length ? { states } : {}), where } : states;
  return [
    ...(['title', 'footer'] as const).flatMap((k) =>
      next[k] === undefined ? [] : labelOps(at(view, k), cur[k], next[k], lang),
    ),
    ...(['header', 'totals'] as const).flatMap((k) => namesOps(view, k, cur[k], next[k])),
    ...(same
      ? []
      : where || states.length
        ? [{ at: at(view, 'draft'), set: draft }]
        : [{ at: at(view, 'draft'), remove: true }]),
  ];
}

/** Ops that change section `i` of a print view. */
export function printSectionOps(
  view: string,
  i: number,
  cur: PrintSection,
  next: { label?: string; fields?: string[] },
  lang: Lang = 'en',
): PatchOp[] | string {
  if (next.fields && !next.fields.length)
    return 'a section needs a field: remove the section instead';
  const key = `sections.${i}`;
  return [
    ...(next.label === undefined
      ? []
      : labelOps(at(view, `${key}.label`), cur.label, next.label, lang)),
    ...namesOps(view, `${key}.fields`, cur.fields, next.fields),
  ];
}

export const addPrintSectionOps = (view: string, cur: PrintSettings, field: string): PatchOp[] => {
  const set = { fields: [field] };
  return [
    cur.sections.length
      ? { at: at(view, 'sections.-'), set }
      : { at: at(view, 'sections'), set: [set] },
  ];
};
export const removePrintSectionOps = (view: string, cur: PrintSettings, i: number): PatchOp[] => [
  { at: at(view, cur.sections.length > 1 ? `sections.${i}` : 'sections'), remove: true },
];
export const movePrintSectionOps = (view: string, i: number, by: number): PatchOp[] => [
  { at: at(view, `sections.${i}`), move: by },
];

/** Ops that set the printed columns of a child table; none leaves the table out. */
export function printTableOps(
  view: string,
  cur: PrintSettings,
  table: string,
  columns: string[],
): PatchOp[] {
  const last = Object.keys(cur.tables).every((x) => x === table);
  if (!columns.length && last)
    return cur.tables[table] ? [{ at: at(view, 'tables'), remove: true }] : [];
  return namesOps(view, `tables.${table}`, cur.tables[table] ?? [], columns);
}

export interface ReportGroupSetting {
  field: string;
  /** Date unit; '' for none. */
  by: string;
}

export interface ReportMeasureSetting {
  /** `count` or `sum|avg|min|max:<field>`. */
  measure: string;
  /** Plain text label or one per language; undefined: the default label. */
  label?: string | Record<string, string>;
  /** Adds up from 1 January; beside it the same days a year before (D-297). */
  running?: true;
  before?: 'year';
  marks?: Marks;
  watch?: WatchSetting;
}

/** Who is told of a limit, as it is in the file (D-310). */
export interface WatchSetting {
  to?: string | string[];
  for?: string;
  back?: number;
}

/** A measure in its parts, `fn` '' for none. */
export interface Measure {
  fn: string;
  field?: string | undefined;
  where?: string | undefined;
  of?: string | undefined;
  minus?: string | undefined;
}

/** The text of a measure; parts its function does not take are left out. */
export function measureText(m: Measure): string {
  // Words part the measure, so a condition holds no blanks.
  const part = (word: string, q: string | undefined, takes: boolean) =>
    q && takes ? ` ${word} ${q.replace(/\s/g, '%20')}` : '';
  const field = m.field && !['', 'count', 'share'].includes(m.fn) ? `:${m.field}` : '';
  return `${m.fn}${field}${part('where', m.where, m.fn !== '')}${part('of', m.of, m.fn === 'share')}${part('minus', m.minus, m.fn === 'count' || m.fn === 'sum')}`;
}

export interface ReportSettings {
  groupBy: ReportGroupSetting[];
  measures: ReportMeasureSetting[];
  /** The group field that goes across; '' for none. */
  columns: string;
  sort: string;
  filter: string;
  totals: boolean;
  /** On paper: the words below the table, and who signs (D-360). */
  footer: LabelText;
  sign: LabelText[];
  /** Chart type; '' for none. */
  chart: string;
  /** States of a funnel; none: all but the bad ends. */
  steps: string[];
  /** Number fields of a scatter chart. */
  x: string;
  y: string;
}

/** Types a report or chart groups by, and those a measure adds up. */
export const GROUP_TYPES = ['text', 'select', 'bool', 'link', 'int', 'date', 'datetime'];
export const NUMBER_TYPES = ['int', 'decimal', 'money'];

/** Units a date is grouped by. */
export const GROUP_UNITS = ['day', 'week', 'month', 'quarter', 'year', 'weekday', 'hour'];

/** What `columns` calls a group: its field, with the unit when two groups read one date. */
export const groupRef = (all: readonly ReportGroupSetting[], g: ReportGroupSetting): string =>
  g.by && all.filter((x) => x.field === g.field).length > 1 ? `${g.field}:${g.by}` : g.field;

/** Group fields of a report at most (VW008). */
export const REPORT_GROUPS_MAX = 3;

export function reportSettings(source: string, view: string, lang: Lang = 'en'): ReportSettings {
  const v = parseDocument(source).getIn(['views', view], true);
  const out: ReportSettings = {
    groupBy: [],
    measures: [],
    columns: '',
    sort: '',
    filter: '',
    totals: false,
    footer: labelText(undefined, lang),
    sign: [],
    chart: '',
    steps: [],
    x: '',
    y: '',
  };
  if (!isMap(v)) return out;
  const g = v.get('group_by', true);
  const groups = isSeq(g) ? g.items.map((x) => text(x)) : [text(g)];
  out.groupBy = groups.filter(Boolean).map((x) => {
    const [field = '', by = ''] = x.split(':');
    return { field, by };
  });
  const m = v.get('measures', true);
  out.measures = isSeq(m)
    ? m.items.flatMap((x): ReportMeasureSetting[] => {
        if (isScalar(x)) return text(x) ? [{ measure: text(x) }] : [];
        if (!isMap(x)) return [];
        const lbl = x.get('label', true);
        const label = isMap(lbl) ? (lbl.toJSON() as Record<string, string>) : text(lbl);
        return [
          {
            measure: text(x.get('measure', true)),
            ...(label ? { label } : {}),
            ...(text(x.get('running', true)) === 'true' ? { running: true as const } : {}),
            ...(x.get('before') ? { before: 'year' as const } : {}),
            ...(isMap(x.get('marks', true))
              ? { marks: (x.get('marks', true) as Node).toJSON() as Marks }
              : {}),
            ...(isMap(x.get('watch', true))
              ? { watch: (x.get('watch', true) as Node).toJSON() as WatchSetting }
              : {}),
          },
        ];
      })
    : [];
  if (!out.measures.length) out.measures = [{ measure: 'count' }];
  const across = text(v.get('columns', true));
  const over = out.groupBy.find((x) => across === x.field || across === `${x.field}:${x.by}`);
  out.columns = over ? groupRef(out.groupBy, over) : across;
  out.sort = text(v.get('sort', true));
  out.filter = text(v.get('filter', true));
  out.totals = text(v.get('totals', true)) === 'true';
  out.footer = labelText(v.get('footer', true), lang);
  const sign = v.get('sign', true);
  if (isSeq(sign)) out.sign = sign.items.map((s) => labelText(s, lang));
  out.chart = text(v.get('chart', true));
  const steps = v.get('steps', true);
  if (isSeq(steps)) out.steps = steps.items.map((s) => text(s)).filter(Boolean);
  out.x = text(v.get('x', true));
  out.y = text(v.get('y', true));
  return out;
}

/** A measure's label set for one language (a plain label becomes that language's text). */
export function measureLabel(
  m: ReportMeasureSetting,
  value: string,
  lang: Lang,
): ReportMeasureSetting {
  const v = value.trim();
  const label = plainText({ ...textMap(m.label), [lang]: v });
  const next = { ...m };
  delete next.label;
  return { ...next, ...(label ? { label } : {}) };
}

const groupText = (g: ReportGroupSetting) => (g.by ? `${g.field}:${g.by}` : g.field);
const measureValue = (m: ReportMeasureSetting) =>
  m.label === undefined && !m.running && !m.before && !m.marks && !m.watch ? m.measure : { ...m };

/** Ops that make the report view's settings `next` (only what changed). */
export function reportOps(
  view: string,
  cur: ReportSettings,
  next: Partial<ReportSettings>,
): PatchOp[] {
  const ops: PatchOp[] = [];
  const set = (key: string, value: unknown, empty: boolean) =>
    ops.push(empty ? { at: at(view, key), remove: true } : { at: at(view, key), set: value });
  if (next.groupBy) {
    const g = next.groupBy.filter((x) => x.field).map(groupText);
    if (g.join(',') !== cur.groupBy.map(groupText).join(',')) set('group_by', g, !g.length);
    // The group across is gone, or alone.
    if (
      cur.columns &&
      next.columns === undefined &&
      (g.length < 2 || !next.groupBy.some((x) => groupRef(next.groupBy!, x) === cur.columns))
    )
      set('columns', '', true);
  }
  if (next.measures) {
    const m = next.measures.filter((x) => x.measure).map(measureValue);
    if (JSON.stringify(m) !== JSON.stringify(cur.measures.map(measureValue)))
      set('measures', m, !m.length);
  }
  // What another chart has no use for goes with it.
  if (next.chart !== undefined && next.chart !== cur.chart) {
    if (cur.steps.length && next.chart !== 'funnel') set('steps', '', true);
    if (next.chart !== 'scatter') for (const k of ['x', 'y'] as const) if (cur[k]) set(k, '', true);
  }
  if (next.steps && next.steps.join() !== cur.steps.join())
    set('steps', next.steps, !next.steps.length);
  for (const key of ['columns', 'sort', 'filter', 'chart', 'x', 'y'] as const) {
    const n = next[key]?.trim();
    if (n !== undefined && n !== cur[key]) set(key, n, !n);
  }
  if (next.totals !== undefined && next.totals !== cur.totals) set('totals', true, !next.totals);
  return ops;
}

/** Ops for the words below a report on paper. */
export const reportFooterOps = (
  view: string,
  cur: ReportSettings,
  value: string,
  lang: Lang = 'en',
): PatchOp[] => labelOps(at(view, 'footer'), cur.footer, value, lang);

/** Ops for who signs a report in place `i`; the place after the last one is new, '' takes it out. */
export function reportSignOps(
  view: string,
  cur: ReportSettings,
  i: number,
  value: string,
  lang: Lang = 'en',
): PatchOp[] {
  const v = value.trim();
  const old = cur.sign[i];
  if (!old)
    return !v
      ? []
      : cur.sign.length
        ? [{ at: at(view, 'sign.-'), set: v }]
        : [{ at: at(view, 'sign'), set: [v] }];
  if (v) return labelOps(at(view, `sign.${i}`), old, v, lang);
  // An empty field that shows another language's word was not touched.
  if (!old.label) return [];
  return [{ at: at(view, cur.sign.length > 1 ? `sign.${i}` : 'sign'), remove: true }];
}
/** Lines to sign on at most (views.ts of the spec). */
export const SIGN_MAX = 4;

/** The link a tree view goes by. */
export const treeParent = (source: string, view: string): string =>
  text(parseDocument(source).getIn(['views', view, 'parent'], true));

/** The open view's settings in the text form. */
export interface OpenView {
  name: string;
  /** Of a tree. */
  parent?: string;
  list?: ListSettings;
  form?: FormSection[];
  rules?: FormRule[];
  related?: RelatedRow[];
  kanban?: KanbanSettings;
  calendar?: CalendarSettings;
  print?: PrintSettings;
  report?: ReportSettings;
}

/** Settings of view `name` by its type, for the text form. */
export function openView(source: string, name: string, type: string, lang: Lang = 'en'): OpenView {
  if (type === 'list' || type === 'master_detail')
    return { name, list: listSettings(source, name) };
  if (type === 'tree')
    return { name, list: listSettings(source, name), parent: treeParent(source, name) };
  if (type === 'form')
    return {
      name,
      form: formLayout(source, name, lang) ?? [],
      rules: formRules(source, name),
      related: relatedLists(source, name),
    };
  if (type === 'gantt') return { name, calendar: ganttSettings(source, name) };
  if (type === 'calendar') return { name, calendar: calendarSettings(source, name) };
  if (type === 'print') return { name, print: printSettings(source, name, lang) };
  if (type === 'kanban') return { name, kanban: kanbanSettings(source, name) };
  if (type === 'report') return { name, report: reportSettings(source, name) };
  return { name };
}

/** Text form of a views file in the editor (D-044). */
export function renderViews(
  object: string,
  views: ViewRow[],
  opened: OpenView | OpenView[] = [],
): string {
  const all = Array.isArray(opened) ? opened : [opened];
  const lines = [`views of ${object}:`];
  for (const v of views) {
    const open = all.find((o) => o.name === v.name);
    lines.push(`  ${v.name}: ${v.type}${v.label !== v.name ? ` "${v.label}"` : ''}`);
    if (open?.list) {
      const l = open.list;
      if (open.parent) lines.push(`    parent: ${open.parent}`);
      if (l.columns.length) lines.push(`    columns: ${l.columns.join(', ')}`);
      if (l.sort.length)
        lines.push(
          `    sort: ${l.sort.map((k) => `${k.field}${k.desc ? ' desc' : ''}`).join(', ')}`,
        );
      if (l.filter) lines.push(`    filter: ${l.filter}`);
      if (l.pageSize) lines.push(`    page size: ${l.pageSize}`);
      if (l.totals.length) lines.push(`    totals: ${l.totals.join(', ')}`);
      if (l.strip) lines.push(`    counts above: ${l.strip}`);
      if (l.cards)
        lines.push(
          `    cards: ${[l.cards.title, l.cards.status, l.cards.number, l.cards.value && `${l.cards.value} of ${l.cards.of}`, l.cards.picture, ...l.cards.show].filter(Boolean).join(', ') || 'title and status'}`,
        );
      if (l.edit) lines.push('    cells to edit');
    }
    if (open?.form) {
      if (!open.form.length) lines.push('    layout: default (all fields)');
      for (const s of open.form) {
        const cols = s.columns || '2';
        const name = s.label ? ` "${s.label}"` : '';
        lines.push(`    ${s.kind}${name} (${cols} col): ${s.fields.join(', ')}`);
      }
    }
    for (const x of open?.rules ?? [])
      lines.push(
        `    rule ${x.field}:${x.showIf ? ` show if ${x.showIf}` : ''}${x.requireIf ? ` require if ${x.requireIf}` : ''}`,
      );
    for (const x of open?.related ?? [])
      lines.push(
        `    related ${x.object} by ${x.linkField}${x.match ? ` = ${x.match}` : ''}${
          x.columns.length ? `: ${x.columns.join(', ')}` : ''
        }${x.sort ? ` sort ${x.sort}` : ''}`,
      );
    if (open?.kanban) {
      const k = open.kanban;
      lines.push(`    group by: ${k.groupBy}`);
      if (k.colorBy) lines.push(`    color by: ${k.colorBy}`);
      if (k.card.length) lines.push(`    card: ${k.card.join(', ')}`);
      const limits = Object.entries(k.limits);
      if (limits.length)
        lines.push(`    limits: ${limits.map(([o, n]) => `${o} ${n}`).join(', ')}`);
      if (k.filter) lines.push(`    filter: ${k.filter}`);
    }
    if (open?.calendar) {
      const c = open.calendar;
      lines.push(`    dates: ${c.date}${c.end ? ` to ${c.end}` : ''}`);
      if (c.groupBy) lines.push(`    group by: ${c.groupBy}`);
      if (c.colorBy) lines.push(`    color by: ${c.colorBy}`);
      if (c.filter) lines.push(`    filter: ${c.filter}`);
    }
    if (open?.print) {
      const p = open.print;
      if (p.title.labelFallback) lines.push(`    title: ${p.title.labelFallback}`);
      if (p.header.length) lines.push(`    header: ${p.header.join(', ')}`);
      for (const s of p.sections)
        lines.push(
          `    section${s.label.labelFallback ? ` "${s.label.labelFallback}"` : ''}: ${s.fields.join(', ')}`,
        );
      for (const [x, cols] of Object.entries(p.tables))
        lines.push(`    table ${x}: ${cols.join(', ')}`);
      if (p.totals.length) lines.push(`    totals: ${p.totals.join(', ')}`);
      if (p.footer.labelFallback) lines.push(`    footer: ${p.footer.labelFallback}`);
      if (p.size.kind === 'paper') lines.push(`    label: ${p.size.width} x ${p.size.height} mm`);
      if (p.size.kind === 'sheet')
        lines.push(
          `    labels: ${p.size.columns} x ${p.size.rows} on a sheet, margin ${p.size.margin.join(' / ')}, gap ${p.size.gap.join(' / ')} mm`,
        );
      if (p.draft.length) lines.push(`    draft in: ${p.draft.join(', ')}`);
      if (p.draftWhere) lines.push(`    draft where: ${p.draftWhere}`);
    }
    if (open?.report) {
      const r = open.report;
      if (r.groupBy.length)
        lines.push(
          `    group by: ${r.groupBy.map((g) => `${g.field}${g.by ? ` by ${g.by}` : ''}`).join(', ')}`,
        );
      lines.push(
        `    measures: ${r.measures
          .map((m) => {
            const l =
              typeof m.label === 'object' ? (m.label['en'] ?? Object.values(m.label)[0]) : m.label;
            return `${m.measure}${m.running ? ' running' : ''}${m.before ? ' before year' : ''}${m.marks ? ` marks ${JSON.stringify(m.marks)}` : ''}${l ? ` "${l}"` : ''}`;
          })
          .join(', ')}`,
      );
      if (r.columns) lines.push(`    columns: ${r.columns}`);
      if (r.sort) lines.push(`    sort: ${r.sort}`);
      if (r.filter) lines.push(`    filter: ${r.filter}`);
      if (r.totals) lines.push('    totals: yes');
      if (r.chart)
        lines.push(
          `    chart: ${r.chart}${r.steps.length ? ` of ${r.steps.join(', ')}` : ''}${r.x || r.y ? ` ${r.x} × ${r.y}` : ''}`,
        );
    }
    for (const p of v.problems) lines.push(`    ! ${p.line} ${p.code} ${p.message}`);
  }
  return lines.join('\n');
}
