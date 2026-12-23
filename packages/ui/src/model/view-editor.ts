// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio view editor (Phase 7/04a): the views of `views/<object>.yaml` read from the file text,
 * and the patch ops an edit of a list view becomes.
 */
import { LineCounter, isMap, isPair, isScalar, isSeq, parseDocument, type Node } from 'yaml';
import { label as i18nLabel, type Lang } from '../i18n.js';
import { labelOps, labelText, type LabelText, type PatchOp } from './object-editor.js';
import type { StudioDiagnostic } from './studio.js';

export interface ViewRow {
  name: string;
  type: string;
  label: string;
  /** The label as written, to edit it in one language. */
  text: LabelText;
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
      text: labelText(lbl, lang),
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

/**
 * Screen route of a view, for the preview: the `list` view is the object's list, the `form`
 * view its first record; other form views have no screen of their own (undefined).
 */
export function viewRoute(object: string, view: string, type = 'list'): string | undefined {
  if (view === 'list' && type === 'list') return `/${object}`;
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

/** Ops that set a view's label in one language. */
export const viewLabelOps = (view: ViewRow, value: string, lang: Lang = 'en'): PatchOp[] =>
  labelOps(`views.${view.name}.label`, view.text, value, lang);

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

export interface KanbanSettings {
  groupBy: string;
  card: string[];
  filter: string;
}

export function kanbanSettings(source: string, view: string): KanbanSettings {
  const v = parseDocument(source).getIn(['views', view], true);
  if (!isMap(v)) return { groupBy: '', card: [], filter: '' };
  const card = v.get('card', true);
  return {
    groupBy: text(v.get('group_by', true)),
    card: isSeq(card) ? card.items.map((c) => text(c)).filter(Boolean) : [],
    filter: text(v.get('filter', true)),
  };
}

export function kanbanOps(
  view: string,
  cur: KanbanSettings,
  next: Partial<KanbanSettings>,
): PatchOp[] {
  const ops: PatchOp[] = [];
  if (next.groupBy && next.groupBy !== cur.groupBy)
    ops.push({ at: at(view, 'group_by'), set: next.groupBy });
  if (next.card && next.card.join(',') !== cur.card.join(','))
    ops.push(
      next.card.length
        ? { at: at(view, 'card'), set: next.card }
        : { at: at(view, 'card'), remove: true },
    );
  if (next.filter !== undefined && next.filter.trim() !== cur.filter)
    ops.push(
      next.filter.trim()
        ? { at: at(view, 'filter'), set: next.filter.trim() }
        : { at: at(view, 'filter'), remove: true },
    );
  return ops;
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
}

export interface ReportSettings {
  groupBy: ReportGroupSetting[];
  measures: ReportMeasureSetting[];
  sort: string;
  filter: string;
  totals: boolean;
  /** Chart type; '' for none. */
  chart: string;
}

/** Group fields of a report at most (VW008). */
export const REPORT_GROUPS_MAX = 3;

export function reportSettings(source: string, view: string): ReportSettings {
  const v = parseDocument(source).getIn(['views', view], true);
  const out: ReportSettings = {
    groupBy: [],
    measures: [],
    sort: '',
    filter: '',
    totals: false,
    chart: '',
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
        return [{ measure: text(x.get('measure', true)), ...(label ? { label } : {}) }];
      })
    : [];
  if (!out.measures.length) out.measures = [{ measure: 'count' }];
  out.sort = text(v.get('sort', true));
  out.filter = text(v.get('filter', true));
  out.totals = text(v.get('totals', true)) === 'true';
  out.chart = text(v.get('chart', true));
  return out;
}

/** A measure's label set for one language (a plain label becomes that language's text). */
export function measureLabel(
  m: ReportMeasureSetting,
  value: string,
  lang: Lang,
): ReportMeasureSetting {
  const v = value.trim();
  const old: Record<string, string> =
    typeof m.label === 'object' ? m.label : m.label ? { en: m.label } : {};
  const base = Object.fromEntries(Object.entries({ ...old, [lang]: v }).filter(([, x]) => x));
  const keys = Object.keys(base);
  const label = !keys.length
    ? undefined
    : keys.length === 1 && keys[0] === 'en'
      ? base['en']
      : base;
  return { measure: m.measure, ...(label ? { label } : {}) };
}

const groupText = (g: ReportGroupSetting) => (g.by ? `${g.field}:${g.by}` : g.field);
const measureValue = (m: ReportMeasureSetting) =>
  m.label === undefined ? m.measure : { measure: m.measure, label: m.label };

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
  }
  if (next.measures) {
    const m = next.measures.filter((x) => x.measure).map(measureValue);
    if (JSON.stringify(m) !== JSON.stringify(cur.measures.map(measureValue)))
      set('measures', m, !m.length);
  }
  for (const key of ['sort', 'filter', 'chart'] as const) {
    const n = next[key]?.trim();
    if (n !== undefined && n !== cur[key]) set(key, n, !n);
  }
  if (next.totals !== undefined && next.totals !== cur.totals) set('totals', true, !next.totals);
  return ops;
}

/** Ops for a new report view counting records by `group`, or a one-line problem with the name. */
export function addReportViewOps(
  views: ViewRow[],
  name: string,
  group: string,
): PatchOp[] | string {
  const list = addListViewOps(views, name, []);
  if (typeof list === 'string') return list;
  const set = {
    type: 'report',
    ...(group ? { group_by: [group] } : {}),
    measures: ['count'],
    totals: true,
  };
  return [{ at: `views.${name.trim()}`, set }];
}

/** The open view's settings in the text form. */
export interface OpenView {
  name: string;
  list?: ListSettings;
  form?: FormSection[];
  rules?: FormRule[];
  related?: RelatedRow[];
  kanban?: KanbanSettings;
  report?: ReportSettings;
}

/** Settings of view `name` by its type, for the text form. */
export function openView(source: string, name: string, type: string, lang: Lang = 'en'): OpenView {
  if (type === 'list') return { name, list: listSettings(source, name) };
  if (type === 'form')
    return {
      name,
      form: formLayout(source, name, lang) ?? [],
      rules: formRules(source, name),
      related: relatedLists(source, name),
    };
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
      if (l.columns.length) lines.push(`    columns: ${l.columns.join(', ')}`);
      if (l.sort.length)
        lines.push(
          `    sort: ${l.sort.map((k) => `${k.field}${k.desc ? ' desc' : ''}`).join(', ')}`,
        );
      if (l.filter) lines.push(`    filter: ${l.filter}`);
      if (l.pageSize) lines.push(`    page size: ${l.pageSize}`);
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
      if (k.card.length) lines.push(`    card: ${k.card.join(', ')}`);
      if (k.filter) lines.push(`    filter: ${k.filter}`);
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
            return `${m.measure}${l ? ` "${l}"` : ''}`;
          })
          .join(', ')}`,
      );
      if (r.sort) lines.push(`    sort: ${r.sort}`);
      if (r.filter) lines.push(`    filter: ${r.filter}`);
      if (r.totals) lines.push('    totals: yes');
      if (r.chart) lines.push(`    chart: ${r.chart}`);
    }
    for (const p of v.problems) lines.push(`    ! ${p.line} ${p.code} ${p.message}`);
  }
  return lines.join('\n');
}
