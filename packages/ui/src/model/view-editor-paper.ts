// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the studio changes in reports and print formats. */
import type { Marks } from '@specdesk/spec/browser';
import { isMap, isScalar, isSeq, parseDocument, type Node } from 'yaml';
import { type Lang } from '../i18n.js';
import {
  labelOps,
  labelText,
  plainText,
  textMap,
  type LabelText,
  type PatchOp,
} from './object-editor.js';
import { at, names, namesOps, text } from './view-editor.js';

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
