// SPDX-License-Identifier: AGPL-3.0-or-later
import type { z } from 'zod';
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
    'defaults: date today|YYYY-MM-DD; datetime now|YYYY-MM-DDTHH:MM:SSZ; computed: expression text',
    `text format: ${TEXT_FORMATS.join('|')}; title_field: field shown for a record in links and titles`,
    'label: text | {en: Text, tr: Metin}; omitted -> humanized name',
    'naming: tokens {YYYY} {YY} {MM} {DD} {####} {<field>}, e.g. "PO-{YYYY}-{####}"',
    `permissions: <role>: all | [${OPERATIONS.join(', ')}] | {ops: all|[...], only: own} (own = rows the user created; create unaffected); roles must be in app.yaml roles if declared`,
    'links: to: <object> of this app, or to: user (platform users of the tenant)',
    QUERY_SYNTAX,
    'names: snake_case, [a-z][a-z0-9_]*, max 63; renamed_from: <old name> on an object or field renames data instead of drop + add',
    `reserved field names: ${RESERVED_FIELD_NAMES.join(', ')}; object prefix: ${RESERVED_OBJECT_PREFIX}`,
  ].join('\n');
}
