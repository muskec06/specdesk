// SPDX-License-Identifier: AGPL-3.0-or-later
/** Fields a view or a block names: found, over links too, and fit for what they are used for. */
import { z } from 'zod';
import { COMPANY_KEYS } from './company-text.js';
import {
  AMEND_FIELDS,
  FILTER_OPS,
  filterProblem,
  filterRef,
  filterTerms,
  SYSTEM_FILTER_FIELDS,
  type FilterOp,
} from './filter.js';
import { limitClash, type Marks } from './marks.js';
import { parseMeasure, type MeasureParts } from './measure.js';
import type { Block, I18nText } from './model.js';
import type { FieldType } from './schema.js';
import type { PathSeg, SourceFile } from './source.js';
import { didYouMean, humanize } from './util.js';
import { watch } from './view-schemas.js';
import { watchMinutes, type Watch } from './watch.js';

/** What view checks need to know about an object's fields. */
export interface FieldInfo {
  type: FieldType | 'system';
  /** The field of the object's workflow. */
  states?: true;
  options?: string[];
  to?: string;
  /** A link to the record this one is a part of. */
  belongs?: true;
  /** Table fields: the child field names. */
  columns?: string[];
  /** Table fields: the child fields, for reports over child rows (`lines.item`). */
  sub?: Map<string, FieldInfo>;
}

export type ObjectFields = Map<string, Map<string, FieldInfo>>;

const SYSTEM = [
  'id',
  'record_name',
  'version',
  'created_at',
  'created_by',
  'updated_at',
  'updated_by',
];

const SYSTEM_TYPES: Record<string, FieldType | 'system'> = {
  created_at: 'datetime',
  updated_at: 'datetime',
  created_by: 'link',
  updated_by: 'link',
};

export const NUMERIC = new Set<string>(['int', 'decimal', 'money']);

/** Field types a report (and the aggregate API) can group by. */
export const GROUPABLE = ['text', 'select', 'bool', 'link', 'int', 'date', 'datetime'];

export function i18n(
  text: string | Record<string, string> | undefined,
  fallback: string,
): I18nText {
  if (text === undefined) return { en: humanize(fallback) };
  return typeof text === 'string' ? { en: text } : { ...text };
}

export function hintFor(input: string, candidates: Iterable<string>, what: string): string {
  const list = [...candidates];
  const near = didYouMean(input, list);
  return near ?? `${what}: ${list.join(', ') || 'none'}`;
}

/** Checks a field reference; returns its info when it exists and has an allowed type. */
export function fieldRef(
  src: SourceFile,
  path: readonly PathSeg[],
  ref: unknown,
  fields: Map<string, FieldInfo>,
  allowed?: { types: readonly string[]; what: string },
): FieldInfo | undefined {
  if (typeof ref !== 'string') return undefined;
  const info = fields.get(ref);
  if (!info) {
    src.diag('VW002', path, `unknown field '${ref}'`, {
      hint: hintFor(ref, fields.keys(), 'fields'),
    });
    return undefined;
  }
  if (allowed && !allowed.types.includes(info.type)) {
    src.diag('VW003', path, `'${ref}' is ${info.type}; ${allowed.what}`, {
      hint: `use a field of type ${allowed.types.join('/')}`,
    });
    return undefined;
  }
  return info;
}

export function fieldRefs(
  src: SourceFile,
  path: readonly PathSeg[],
  refs: readonly string[] | undefined,
  fields: Map<string, FieldInfo>,
  seen = new Set<string>(),
): void {
  refs?.forEach((r, i) => {
    if (seen.has(r)) src.diag('VW005', [...path, i], `'${r}' is listed twice`);
    seen.add(r);
    fieldRef(src, [...path, i], r, fields);
  });
}

/**
 * Checks query-language text, values included: `filter` (params), `rule` (a filter on the form's
 * own values, which can also ask whether a table or attachment is empty) or `sort` (comma list).
 * With `objects` a filter may ask for a field over one or two links (`machine.hall=north`, D-355).
 */
export function checkQuery(
  src: SourceFile,
  path: readonly PathSeg[],
  text: string | undefined,
  kind: 'filter' | 'rule' | 'sort',
  fields: Map<string, FieldInfo>,
  objects?: ObjectFields,
): void {
  if (text === undefined) return;
  const bad = (message: string, hint?: string) =>
    src.diag('VW004', path, message, { hint: hint ?? 'see `specdesk schema` (query:)' });
  if (kind === 'sort') {
    for (const key of text.split(',')) {
      const f = key.replace(/^-/, '');
      if (!fields.has(f)) bad(`unknown sort field '${f}'`, hintFor(f, fields.keys(), 'fields'));
      else if (fields.get(f)!.type === 'multiselect')
        bad(`cannot sort by multiselect field '${f}'`, 'a list of values has no order');
    }
    return;
  }
  for (const term of filterTerms(text)) {
    if (term.key === undefined) {
      const path = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+/.exec(term.text)?.[0] ?? '';
      const links = path.split('.').length - 1;
      if (term.text.startsWith('_current'))
        bad(
          `'${term.text}' is not for the spec`,
          'views leave out what was replaced by themselves',
        );
      else if (links > FAR_LINKS) bad(`'${path}' goes over ${links} links`, `at most ${FAR_LINKS}`);
      else bad(`'${term.text}' is not field=value or field[op]=value`);
      continue;
    }
    const { field: f, op, value } = term;
    const way = f.split('.');
    const name = way.pop()!;
    // The fields where the links lead; nowhere, when a name on the way is no link.
    const to =
      fields.has(f) || !way.length
        ? undefined
        : way.reduce<Map<string, FieldInfo> | undefined>(
            (at, link) => objects?.get(at?.get(link)?.to ?? ''),
            fields,
          );
    const far = to?.get(name);
    const info = fields.get(f) ?? (far?.type === 'system' ? undefined : far);
    if (!info)
      bad(
        `unknown filter field '${f}'`,
        // Agents write a whole query here (faz-19/05).
        f === 'sort'
          ? "a filter has no sort: write 'sort: -a,b' beside the filter, in a list view or list block"
          : to
            ? hintFor(name, to.keys(), `fields of ${way.join('.')}`)
            : hintFor(f, fields.keys(), 'fields'),
      );
    else if (!(FILTER_OPS as readonly string[]).includes(op))
      bad(`unknown operator '${op}'`, `operators: ${FILTER_OPS.join(', ')}`);
    else if (kind === 'filter' && (info.type === 'table' || info.type === 'attachment'))
      bad(`cannot filter on ${info.type} field '${f}'`, 'use a scalar or link field');
    else {
      const ff = info.type === 'system' ? SYSTEM_FILTER_FIELDS[f] : { ...info, type: info.type };
      const p = ff && filterProblem(f, ff, op as FilterOp, value);
      if (p)
        bad(
          p.message,
          filterRef(value) ? "{field} works in a link field's own filter only" : p.hint,
        );
    }
  }
}

export function companyRef(src: SourceFile, path: PathSeg[], key: string): void {
  if (!(COMPANY_KEYS as readonly string[]).includes(key))
    src.diag('VW002', path, `unknown detail '{company.${key}}'`, {
      hint: hintFor(key, COMPANY_KEYS, 'details'),
    });
}

/** Two links are the most, as for `fetch` (D-278). */
const FAR_LINKS = 2;

/** A field of the record, or of a linked one over one or two links (D-285). */
export function farRef(
  src: SourceFile,
  path: readonly PathSeg[],
  ref: string,
  fields: Map<string, FieldInfo>,
  objects: ObjectFields,
  allowed?: { types: readonly string[]; what: string },
): FieldInfo | undefined {
  const names = ref.split('.');
  const last = names.pop()!;
  if (names.length > FAR_LINKS) {
    src.diag('VW003', path, `'${ref}' goes over ${names.length} links`, {
      hint: `at most ${FAR_LINKS}`,
    });
    return undefined;
  }
  let at = fields;
  for (const n of names) {
    const link = fieldRef(src, path, n, at, {
      types: ['link'],
      what: 'a dot leads through a link',
    });
    if (!link) return undefined;
    const next = objects.get(link.to ?? '');
    if (!next) {
      src.diag('VW003', path, `'${ref}' leads to ${link.to}, which has no fields here`, {
        hint: 'use a link to an object of the app',
      });
      return undefined;
    }
    at = next;
  }
  const info = fieldRef(src, path, last, at, allowed);
  const file = info?.type === 'attachment' && !allowed?.types.includes('attachment');
  if (info && names.length && (info.type === 'table' || file)) {
    src.diag('VW003', path, `'${ref}' is ${info.type}: only single values show over a link`);
    return undefined;
  }
  return info;
}

export function farRefs(
  src: SourceFile,
  path: readonly PathSeg[],
  refs: readonly string[] | undefined,
  fields: Map<string, FieldInfo>,
  objects: ObjectFields,
  seen = new Set<string>(),
): void {
  refs?.forEach((r, i) => {
    if (seen.has(r)) src.diag('VW005', [...path, i], `'${r}' is listed twice`);
    seen.add(r);
    farRef(src, [...path, i], r, fields, objects);
  });
}

/** What stands on the line of counts (faz-32/01). */
export const STRIP = { types: ['select'], what: 'the counts are of the options of a select field' };

/** The first of the two marks that compare with the numbers beside it. */
export const peersKey = (m: Marks | undefined) =>
  m?.below_peers ? 'below_peers' : m?.above_peers ? 'above_peers' : undefined;

/** The marks as given; VW019 where two limits contradict each other. */
export function marksOf(src: SourceFile, at: PathSeg[], raw: Marks | undefined): { marks?: Marks } {
  if (!raw) return {};
  const { bar, ...limits } = raw;
  const clash = limitClash(raw);
  if (clash) {
    const { worse, other, why } = clash;
    src.diag(
      'VW019',
      [...at, other],
      why === 'never'
        ? `${other} '${raw[other]!}' is never shown: ${worse} '${raw[worse]!}' holds there too`
        : `${worse} '${raw[worse]!}' and ${other} '${raw[other]!}' hold for the same numbers`,
      { hint: 'let the limits leave each other room' },
    );
  }
  return { marks: { ...limits, ...(bar ? { bar } : {}) } };
}

/** The watch of a measure; who may be told is checked with the whole model (`checkWatches`). */
export function watchOf(
  src: SourceFile,
  at: PathSeg[],
  m: { marks?: Marks | undefined; watch?: z.infer<typeof watch> | undefined },
): { watch?: Watch } {
  if (!m.watch) return {};
  if (!m.marks?.danger && !m.marks?.warning && !peersKey(m.marks))
    src.diag('VW020', [...at, 'watch'], 'watch needs a limit that means warning or danger', {
      key: true,
      hint: "add marks: { danger: '<10' } or { below_peers: 20% } to the measure",
    });
  const { to, back } = m.watch;
  const minutes = m.watch.for === undefined ? undefined : watchMinutes(m.watch.for);
  return {
    watch: {
      to: typeof to === 'string' ? [to] : [...to],
      ...(minutes ? { for: minutes } : {}),
      ...(back ? { back } : {}),
    },
  };
}

export function checkMeasure(
  src: SourceFile,
  path: readonly PathSeg[],
  measure: string,
  fields: Map<string, FieldInfo>,
  report = false,
): MeasureParts | undefined {
  const m = parseMeasure(measure);
  if (!m) {
    src.diag('VW004', path, `invalid measure '${measure}'`, {
      hint: report
        ? 'count or sum|avg|min|max:<field>, then optional " where <filter>" and " minus <filter>"; or "share where <filter> of <filter>"'
        : 'count or sum|avg|min|max:<field>',
    });
    return undefined;
  }
  if (!report && (m.where !== undefined || m.minus !== undefined)) {
    src.diag('VW004', path, `'${measure}': where/minus work in report measures only`, {
      hint: 'use a report view, or put the condition in the block filter',
    });
    return undefined;
  }
  if (m.minus !== undefined && m.fn !== 'sum' && m.fn !== 'count')
    src.diag('VW010', path, `'${m.fn}' cannot take minus`, {
      hint: 'minus works with sum and count',
    });
  if (m.field !== undefined)
    fieldRef(src, path, m.field, fields, {
      types: [...NUMERIC],
      what: `${m.fn} needs a number field`,
    });
  checkQuery(src, path, m.where, 'filter', fields);
  checkQuery(src, path, m.of, 'filter', fields);
  checkQuery(src, path, m.minus, 'filter', fields);
  return m;
}

/**
 * A funnel or a scatter chart (D-321): they go by other settings than the charts of groups.
 * undefined: another chart; null: not to be drawn.
 */
export function checkOwnShape(
  src: SourceFile,
  p: PathSeg[],
  o: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
): Partial<Extract<Block, { kind: 'chart' }>> | null | undefined {
  const chart = o['chart'] as string;
  const bad = (what: string, hint: string, at?: string) => {
    src.diag('VW004', at ? [...p, at] : p, what, { hint });
    return null;
  };
  const mine = { funnel: ['group', 'steps'], scatter: ['x', 'y'] }[chart] ?? [];
  const other = [
    ...(mine.length
      ? ['group', 'by', 'stack', 'beside', 'limit', 'measure', 'running', 'before']
      : []),
    'steps',
    'x',
    'y',
  ].find((k) => o[k] !== undefined && !mine.includes(k));
  if (other)
    return bad(
      chart ? `chart: ${chart} takes no ${other}` : `${other} goes with a chart`,
      other === 'steps'
        ? 'steps are the states of chart: funnel'
        : other === 'x' || other === 'y'
          ? 'x and y are the numbers of chart: scatter'
          : chart === 'funnel'
            ? 'it counts records by the states of the workflow; filter narrows them'
            : 'it shows single records by two numbers: x and y',
      other,
    );
  if (chart === 'scatter') {
    const numbers = [...fields].filter(([, f]) => NUMERIC.has(f.type)).map(([n]) => n);
    for (const k of ['x', 'y'])
      if (o[k] === undefined)
        return bad(
          `a scatter chart needs ${k}`,
          `${k}: ${numbers.join(' | ') || '<number field>'}`,
        );
    const ok = ['x', 'y'].every((k) =>
      fieldRef(src, [...p, k], o[k] as string, fields, {
        types: [...NUMERIC],
        what: `${k} needs a number field`,
      }),
    );
    return ok ? { group: '', x: o['x'] as string, y: o['y'] as string } : null;
  }
  if (chart !== 'funnel') {
    if (o['group'] !== undefined) return undefined;
    return bad(
      `chart: ${chart} needs group`,
      typeof o['by'] === 'string' && fields.has(o['by'])
        ? `group: ${o['by']}; by is the unit of a date, as month`
        : 'group: <field>, dates with by: month',
    );
  }
  const [flow, info] = [...fields].find(([, f]) => f.states) ?? [];
  if (!flow || !info)
    return bad(`${String(o['object'])} has no workflow`, 'a funnel counts its states');
  if (o['group'] !== undefined && o['group'] !== flow)
    return bad(`a funnel goes by the states of the workflow, '${flow}'`, 'drop group', 'group');
  const steps = o['steps'] as string[] | undefined;
  for (const [i, s] of (steps ?? []).entries())
    if (!info.options?.includes(s))
      return bad(
        `'${s}' is no state of the workflow`,
        `states: ${info.options?.join(', ')}`,
        'steps',
      );
    else if (steps!.indexOf(s) !== i)
      return bad(`'${s}' is listed twice`, 'name each state once', 'steps');
  if (steps && steps.length < 2)
    return bad('a funnel has two steps or more', 'add a state', 'steps');
  return { group: flow, ...(steps ? { steps } : {}) };
}

/** `running` and `before` (D-296): a year on a line, or a tile that counts by a date. */
export function checkOverTime(
  src: SourceFile,
  p: PathSeg[],
  kind: 'kpi' | 'chart',
  key: 'running' | 'before',
  o: Record<string, unknown>,
  measure: string,
): void {
  const bad = (what: string, hint: string, at = key as string) =>
    src.diag('VW004', [...p, at], what, { hint });
  const date = o[kind === 'kpi' ? 'date' : 'group'];
  if (kind === 'kpi') {
    if (date === undefined && o['period'] === undefined)
      bad(`${key} needs a date`, 'e.g. date: order_date, period: month');
  } else if (o['chart'] !== 'line')
    bad(`${key} needs chart: line`, 'draw it as a line, or drop it');
  else if (o['by'] !== 'month' && o['by'] !== 'quarter')
    bad(`${key} needs by: month or quarter`, 'weeks do not begin with the year');
  else if (String(date).includes('.'))
    bad(`${key} goes by a date of the object itself`, `not '${String(date)}'; copy it with fetch`);
  if (o['running'] && !/^(count$|sum:)/.test(measure))
    bad(`running adds up: '${measure}' does not`, 'use count or sum:<field>', 'running');
  const same =
    date !== undefined &&
    ((o['filter'] as string | undefined) ?? '')
      .split('&')
      .some((x) => /^[a-z0-9_]+/.exec(x)?.[0] === date);
  if (same)
    bad(
      `the filter names '${String(date)}', which ${key} chooses itself`,
      'drop it from the filter; it shows this year, or the period chosen for the page',
    );
}

/** Field info of every object for the view checks (system columns included). */
export function objectFields(
  objects: {
    name: string;
    /** Records may be replaced by a corrected one (D-250). */
    amend?: boolean;
    fields: {
      name: string;
      type: FieldType;
      states?: true;
      options?: string[];
      to?: string;
      belongs?: true;
      columns?: string[];
      sub?: Record<string, { type: FieldType; options?: string[]; to?: string }>;
    }[];
  }[],
): ObjectFields {
  const out: ObjectFields = new Map();
  for (const o of objects) {
    const m = new Map<string, FieldInfo>();
    for (const s of SYSTEM)
      m.set(s, { type: SYSTEM_TYPES[s] ?? 'system', ...(s.endsWith('_by') ? { to: 'user' } : {}) });
    if (o.amend) for (const s of AMEND_FIELDS) m.set(s, { type: 'link', to: o.name });
    for (const f of o.fields) {
      const info: FieldInfo = { type: f.type };
      if (f.states) info.states = true;
      if (f.options) info.options = f.options;
      if (f.to) info.to = f.to;
      if (f.belongs) info.belongs = true;
      if (f.columns) info.columns = f.columns;
      if (f.sub)
        info.sub = new Map(
          Object.entries(f.sub).map(([k, c]) => {
            const one: FieldInfo = { type: c.type };
            if (c.options) one.options = c.options;
            if (c.to) one.to = c.to;
            return [k, one];
          }),
        );
      m.set(f.name, info);
    }
    out.set(o.name, m);
  }
  return out;
}
