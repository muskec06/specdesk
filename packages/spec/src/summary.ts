// SPDX-License-Identifier: AGPL-3.0-or-later
import type { z } from 'zod';
import { CHARTS, DATE_UNITS, VIEW_SCHEMAS, VIEW_TYPES } from './views.js';
import {
  FIELD_SCHEMAS,
  FIELD_TYPES,
  OPERATIONS,
  RESERVED_FIELD_NAMES,
  RESERVED_OBJECT_PREFIX,
  TEXT_FORMATS,
  appSchema,
  objectSchema,
} from './schema.js';

const COMMON = [
  'type',
  'label',
  'description',
  'required',
  'readonly',
  'hidden',
  'unique',
  'index',
  'computed',
  'fetch',
  'renamed_from',
];

/** Keys of a strict object schema; required ones end with '*'. */
function keys(schema: z.ZodObject, skip: readonly string[] = []): string {
  return Object.entries(schema.shape)
    .filter(([k]) => !skip.includes(k))
    .map(([k, v]) => ((v as z.ZodType).safeParse(undefined).success ? k : `${k}*`))
    .join(', ');
}

/**
 * Compact description of the spec language, generated from the Zod schemas so it
 * never drifts from the validator. Meant for agents: few tokens, complete.
 */
/** One-line form of the list query language (D-031), shared by API, CLI and agent docs. */
export const QUERY_SYNTAX =
  'query: f=v | f[ne|gt|gte|lt|lte]=v | f[in]=a,b | f[like]=x (no case, * wildcard) | f[null]=true|false; sort=-a,b; limit<=500; offset';

export function schemaSummary(): string {
  const types = FIELD_TYPES.map((t) => {
    const extra = keys(FIELD_SCHEMAS[t], COMMON);
    return `  ${t}${extra ? `: ${extra}` : ''}`;
  });
  return [
    'specdesk spec v0 (* = required)',
    'layout: <app>/app.yaml, <app>/objects/<object>.yaml (file name = object name)',
    `app.yaml: ${keys(appSchema)}`,
    `object file: ${keys(objectSchema)}`,
    'fields: map of <name>: <type> | {type: <type>, ...keys}',
    `field keys (all types): ${COMMON.join(', ')}`,
    'type-specific keys:',
    ...types,
    'table: fields = map of child fields (no table inside table; no unique, index, computed); select options: [a, b] or [{value, label}]',
    'defaults: date today|YYYY-MM-DD; datetime now|YYYY-MM-DDTHH:MM:SSZ',
    'computed: expr: + - * / = != < > and or not, sum|min|max|avg(t.f), count(t), round(x,n), coalesce, if(c,a,b), today()',
    `text format: ${TEXT_FORMATS.join('|')}; title_field: field shown for a record in links and titles`,
    'label: text | {en: Text, tr: Metin}; omitted -> humanized name',
    'naming: tokens {YYYY} {YY} {MM} {DD} {####} {<field>}, e.g. "PO-{YYYY}-{####}"',
    `permissions: <role>: all | [${OPERATIONS.join(', ')}] | {ops: all|[...], only: own} (own = rows the user created; create unaffected); roles must be in app.yaml roles if declared`,
    'links: to: <object> or user (tenant users); filter: <query on target> limits picks; fetch: <link>.<field> copies a value on save when empty',
    'views: views/<object>.yaml {object, views: {<name>: {type, ...}}}; views/_app.yaml {menu, pages}; none = defaults; keys: specdesk schema views',
    QUERY_SYNTAX,
    'names: snake_case, [a-z][a-z0-9_]*, max 63; renamed_from: <old name> (object or field) renames data instead of drop + add',
    `reserved field names: ${RESERVED_FIELD_NAMES.join(', ')}; object prefix: ${RESERVED_OBJECT_PREFIX}`,
  ].join('\n');
}

/** The view language (D-052) in a few lines: `specdesk schema views`. */
export function viewsSummary(): string {
  const types = VIEW_TYPES.map((t) => `  ${t}: ${keys(VIEW_SCHEMAS[t], ['type'])}`);
  return [
    'views/<object>.yaml: object, views: {<name>: {type: <type>, label?, ...}}; names list/form replace the defaults; others at /<object>/views/<name>',
    ...types,
    '  form layout: [{section|tab: label, columns: 1|2|3, fields: [..]}]; rules: {<field>: {show_if|require_if: <filter>}}',
    '  form related: [{object, link_field (link to this object), columns, sort}]',
    '  kanban group_by and calendar color_by: select field; date_field/end_field: date|datetime',
    'views/_app.yaml: menu: [{group?: label, items: [<object> | page:<name>]}]; pages: {<name>: {type: dashboard|page, label, blocks: [..]}} at /p/<name>',
    `  blocks (one key each): text: label | kpi: {object, measure, filter, date+period} | chart: {object, chart: ${CHARTS.join('|')}, group, by, measure} | list: {object, view, filter, limit} | links: [{label, to}]; width: 1..4`,
    `  measure: count | sum|avg|min|max:<number field>; period/by: ${DATE_UNITS.join('|')}; filter/sort: query language`,
    QUERY_SYNTAX,
  ].join('\n');
}
