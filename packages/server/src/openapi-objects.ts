// SPDX-License-Identifier: AGPL-3.0-or-later
/** The API of the objects of the spec: their schemas and paths. */
import { EXPORT_FORMATS, FILTER_OPS, LIST_LIMIT, queryableFields } from '@specdesk/core';
import {
  isPercent,
  type Field,
  type ObjectDef,
  PRINT_MAX,
  QUERY_SYNTAX,
  searchFields,
} from '@specdesk/spec';
import { XLSX_TYPE } from './constants.js';
import {
  assignmentPaths,
  commentPaths,
  repeatPaths,
  silencePaths,
  timelinePaths,
  workflowPaths,
} from './openapi-around.js';
import {
  type Json,
  ERRORS,
  IDEMPOTENCY_KEY,
  ID_PARAM,
  IF_MATCH,
  dataOf,
  errorResponse,
  json,
  nullable,
  pascal,
  ref,
  text,
} from './openapi-parts.js';
import { SAME_PARAM } from './openapi-platform.js';

const DECIMAL_PATTERN = '^-?\\d+(\\.\\d+)?$';

/** Without the ^ and $ somebody wrote around it. */
const bare = (p: string): string =>
  p.replace(/^\^/, '').replace(/(?<=(?:^|[^\\])(?:\\\\)*)\$$/, '');

/** JSON schema of one scalar field value; `input` = what a client may send. */
export function valueSchema(f: Field, input: boolean): Json {
  const s: Json = {};
  switch (f.type) {
    case 'text':
    case 'longtext':
      s['type'] = 'string';
      if (f.max_length !== undefined) s['maxLength'] = f.max_length;
      if (f.pattern !== undefined) s['pattern'] = `^(?:${bare(f.pattern)})$`;
      if (f.format === 'email') s['format'] = 'email';
      if (f.format === 'url') s['format'] = 'uri';
      break;
    case 'int':
      s['type'] = 'integer';
      if (f.min !== undefined) s['minimum'] = f.min;
      if (f.max !== undefined) s['maximum'] = f.max;
      if (f.gt !== undefined) s['exclusiveMinimum'] = f.gt;
      if (f.lt !== undefined) s['exclusiveMaximum'] = f.lt;
      break;
    case 'decimal':
    case 'money':
      // Exact decimals travel as strings (D-022); clients may send numbers.
      if (input) s['type'] = ['string', 'number'];
      else s['type'] = 'string';
      s['pattern'] = DECIMAL_PATTERN;
      if (isPercent(f)) s['description'] = 'a fraction: 0.05 is 5%';
      if (f.min !== undefined) s['x-minimum'] = f.min;
      if (f.max !== undefined) s['x-maximum'] = f.max;
      if (f.gt !== undefined) s['x-exclusiveMinimum'] = f.gt;
      if (f.lt !== undefined) s['x-exclusiveMaximum'] = f.lt;
      break;
    case 'bool':
      s['type'] = 'boolean';
      break;
    case 'date':
      s['type'] = 'string';
      s['format'] = 'date';
      break;
    case 'datetime':
      s['type'] = 'string';
      s['format'] = 'date-time';
      break;
    case 'select':
      s['type'] = 'string';
      s['enum'] = (f.options ?? []).map((o) => o.value);
      break;
    case 'multiselect':
      s['type'] = 'array';
      s['items'] = { type: 'string', enum: (f.options ?? []).map((o) => o.value) };
      s['uniqueItems'] = true;
      break;
    case 'link':
      s['type'] = 'string';
      s['format'] = 'uuid';
      s['x-link'] = f.to;
      break;
    case 'attachment':
      s['type'] = 'object';
      break;
    case 'table':
      break;
  }
  s['title'] = text(f);
  if (f.description) s['description'] = f.description;
  return s;
}

const SYSTEM_OUT: [string, Json][] = [
  ['id', { type: 'string', format: 'uuid' }],
  ['record_name', { type: 'string' }],
  ['created_at', { type: 'string', format: 'date-time' }],
  ['created_by', { type: ['string', 'null'], format: 'uuid' }],
  ['updated_at', { type: 'string', format: 'date-time' }],
  ['updated_by', { type: ['string', 'null'], format: 'uuid' }],
  ['version', { type: 'integer', minimum: 1 }],
];

/** Output, insert and patch schemas of an object (and of its child rows). */
export function objectSchemas(o: ObjectDef, all: readonly ObjectDef[] = []): [string, Json][] {
  const name = pascal(o.name);
  const out: [string, Json][] = [];
  const outProps: Json = Object.fromEntries(SYSTEM_OUT);
  if (o.workflow?.amend)
    for (const [f, description] of [
      ['amends', 'The record this one corrects'],
      ['replaced_by', 'The corrected record that took its place; it can no longer be changed'],
    ] as const)
      outProps[f] = { type: ['string', 'null'], format: 'uuid', description };
  const inProps: Json = {};
  const required: string[] = [];
  for (const f of o.fields) {
    if (f.type === 'table') {
      const row = `${name}${pascal(f.name)}Row`;
      const rowOut: Json = { id: { type: 'string', format: 'uuid' }, idx: { type: 'integer' } };
      const rowIn: Json = { id: { type: 'string', format: 'uuid' } };
      const rowReq: string[] = [];
      for (const c of f.fields ?? []) {
        rowOut[c.name] = c.required ? valueSchema(c, false) : nullable(valueSchema(c, false));
        if (c.readonly || c.computed !== undefined) continue;
        rowIn[c.name] = c.required ? valueSchema(c, true) : nullable(valueSchema(c, true));
        if (c.required && (c.default ?? c.worked) === undefined) rowReq.push(c.name);
      }
      out.push([row, { type: 'object', properties: rowOut }]);
      out.push([
        `${row}Input`,
        {
          type: 'object',
          properties: rowIn,
          ...(rowReq.length ? { required: rowReq } : {}),
          additionalProperties: false,
        },
      ]);
      outProps[f.name] = { type: 'array', items: ref(row), title: text(f) };
      inProps[f.name] = {
        type: 'array',
        items: ref(`${row}Input`),
        title: text(f),
        ...(f.required ? { minItems: 1 } : {}),
      };
      if (f.required) required.push(f.name);
      continue;
    }
    const v = valueSchema(f, false);
    outProps[f.name] = f.required && f.computed === undefined ? v : nullable(v);
    if (f.readonly || f.computed !== undefined) {
      (outProps[f.name] as Json)['readOnly'] = true;
      continue;
    }
    inProps[f.name] = f.required ? valueSchema(f, true) : nullable(valueSchema(f, true));
    if (f.required && (f.default ?? f.worked) === undefined) required.push(f.name);
  }
  const parts = all.filter((x) => x.fields.some((f) => f.belongs && f.to === o.name));
  if (parts.length)
    inProps['_parts'] = {
      type: 'object',
      description:
        'Records that belong to this one, saved with it or not at all. Without version a new one (its id, if given, is the key it is made under); with id and version the fields to change, or _delete: true.',
      properties: Object.fromEntries(
        parts.map((x) => [
          x.name,
          {
            type: 'array',
            items: { type: 'object', description: `Fields of ${pascal(x.name)}Input` },
          },
        ]),
      ),
      additionalProperties: false,
    };
  const doc = o.description ? { description: o.description } : {};
  out.unshift([
    name,
    { type: 'object', title: o.label['en'] ?? o.name, ...doc, properties: outProps },
  ]);
  out.push([
    `${name}Input`,
    {
      type: 'object',
      properties: inProps,
      ...(required.length ? { required } : {}),
      additionalProperties: false,
    },
  ]);
  out.push([
    `${name}Patch`,
    {
      type: 'object',
      description: 'Changed fields only; table fields replace all rows.',
      properties: { version: { type: 'integer', minimum: 1 }, ...inProps },
      additionalProperties: false,
    },
  ]);
  return out;
}

/** `?format=` on a list: every matching row as a file (D-105). */
const EXPORT_PARAMS: Json[] = [
  {
    name: 'format',
    in: 'query',
    description: 'Every matching row as a file instead of a page; the parameters below go with it',
    schema: { enum: [...EXPORT_FORMATS] },
  },
  {
    name: 'columns',
    in: 'query',
    description: 'With format: comma-separated fields, in this order',
    schema: { type: 'string' },
  },
  {
    name: 'headers',
    in: 'query',
    description: 'With format: column headers by label or by field name',
    schema: { enum: ['labels', 'names'], default: 'labels' },
  },
  {
    name: 'lang',
    in: 'query',
    description: 'With format: the language',
    schema: { enum: ['en', 'tr'] },
  },
  {
    name: '_lines',
    in: 'query',
    description:
      'With format: a table field; a row of the file for each of its rows, or a list in each record of the JSON',
    schema: { type: 'string' },
  },
  {
    name: '_view',
    in: 'query',
    description: 'With format=xlsx: the list view whose marks the file shows',
    schema: { type: 'string' },
  },
];

function listParams(o: ObjectDef): Json[] {
  const fields = queryableFields(o);
  const params: Json[] = [
    {
      name: 'sort',
      in: 'query',
      description: `Comma-separated fields, '-' for descending: ${[...fields.keys()].join(', ')}`,
      schema: { type: 'string' },
    },
    {
      name: 'limit',
      in: 'query',
      schema: { type: 'integer', minimum: 1, maximum: LIST_LIMIT.max, default: LIST_LIMIT.default },
    },
    { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
    ...(searchFields(o).length
      ? [
          {
            name: 'q',
            in: 'query',
            description: `Words, each in one of: ${searchFields(o).join(', ')} (no case); best title matches first unless sorted`,
            schema: { type: 'string' },
          },
        ]
      : []),
    {
      name: '_assigned',
      in: 'query',
      description: 'me: only records with an open assignment of the caller',
      schema: { enum: ['me'] },
    },
    ...(o.fields.some((f) => f.revisable)
      ? [
          {
            name: '_current',
            in: 'query',
            description: 'true: without the parts of records a corrected one replaced',
            schema: { enum: ['true'] },
          },
        ]
      : []),
    {
      name: '_group',
      in: 'query',
      description:
        'In groups by a field, also over links, last first with -: status, course.kind, -due:month (dates need day, week, month, quarter or year); the answer has groups: [{key, count, at, rows}]',
      schema: { type: 'string' },
    },
    {
      name: '_totals',
      in: 'query',
      description:
        'Number fields to add up over all matching records, not only the page: total,tax; the answer has totals: {total, tax} as decimal text, in the currency of the app, also in each of its groups; without a rate it has totals_problem',
      schema: { type: 'string' },
    },
  ];
  for (const [name, kind] of fields) {
    const ops = FILTER_OPS.filter((x) => x !== 'eq' && x !== 'has').join(', ');
    params.push({
      in: 'query',
      ...(kind === 'multiselect'
        ? { name: `${name}[has]`, description: `Any of a,b; also ${name}[null]=true` }
        : {
            name,
            description: `Equals; also ${name}[op]=value with op in ${ops}${
              kind === 'datetime'
                ? '; [weekday]=1..7 (1 = Monday), [hour]=00..23 on the clock of the app'
                : kind === 'date'
                  ? '; [weekday]=1..7 (1 = Monday)'
                  : o.workflow?.field === name
                    ? '; [was]=a,b: ever in one of these states by the history, [never]=a,b: in none'
                    : ''
            }`,
          }),
      schema: { type: 'string' },
    });
  }
  return params;
}

/** `prints`: the names of the object's print views; `roll`: one is a label of its own size. */
export function objectPaths(
  o: ObjectDef,
  prints: string[],
  roll: boolean,
  alerts: boolean,
): [string, Json][] {
  const name = pascal(o.name);
  const tag = [o.name];
  const label = o.label['en'] ?? o.name;
  const pdf: Json = {
    operationId: `pdf_${o.name}`,
    tags: tag,
    summary: `A ${label} record as PDF`,
    description:
      'The first print view as PDF, else all fields. Read permission of the record; served when the host renders PDFs.',
    parameters: [
      ID_PARAM,
      { name: 'lang', in: 'query', required: false, schema: { enum: ['en', 'tr'] } },
      {
        name: 'paper',
        in: 'query',
        required: false,
        description: 'Default: that of the app',
        schema: { enum: ['A4', 'Letter'] },
      },
      {
        name: 'first',
        in: 'query',
        required: false,
        description: 'First free place on a sheet of labels',
        schema: { type: 'integer', minimum: 1 },
      },
      ...(roll
        ? [
            {
              name: 'zpl',
              in: 'query',
              required: false,
              description: 'ZPL for a label printer of so many dots an inch, instead of a PDF',
              schema: { enum: [203, 300] },
            },
          ]
        : []),
    ],
    responses: {
      '200': {
        description: roll ? 'PDF file, or ZPL' : 'PDF file',
        content: {
          'application/pdf': { schema: { type: 'string', format: 'binary' } },
          ...(roll ? { 'application/zpl': { schema: { type: 'string' } } } : {}),
        },
      },
      ...ERRORS,
    },
  };
  const aggregate: [string, Json] = [
    `/${o.name}/_aggregate`,
    {
      get: {
        operationId: `aggregate_${o.name}`,
        tags: tag,
        summary: `Count and sum ${label} records, optionally per group`,
        description:
          'group=<field>[&by=day|week|month|quarter|year|weekday|hour][&_stack=<field>][&_top=<n>][&_across=<field>[:<unit>]]&count&sum|avg|min|max=<number field> plus list filters; rows the caller may read only. Count is a number, other values decimal text. With _stack (count and sum only) a row per part: the 8 largest over all groups, or 7 and the others together (rest: true). With _top the largest groups first, counts and sums of the others together (others: true). With _across a row per pair of groups, their keys in keys (at most 5000); it takes every measure. A weekday is 1 (Monday) to 7, an hour 00 to 23, on the clock of the app. _reached=<field of the workflow> counts how many records were ever in each state, by their history (with _steps=<state>,<state> also how many got no further along these, first those that can go on, then those in a final state); _points=<x>,<y> gives two numbers of each record (key: its id, title), the newest 1000 and one more when there are more: both without groups and measures.',
        parameters: listParams(o).filter(
          (p) =>
            !['sort', 'limit', 'offset', '_assigned', '_current', '_group', '_totals'].includes(
              String((p as { name?: string }).name),
            ),
        ),
        responses: {
          '200': json({
            type: 'object',
            properties: {
              data: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    key: { type: ['string', 'null'] },
                    keys: { type: 'array', items: { type: ['string', 'null'] } },
                    stack: { type: ['string', 'null'] },
                    rest: { type: 'boolean' },
                    others: { type: 'boolean' },
                    title: { type: 'string' },
                    values: { type: 'array', items: { type: ['number', 'string', 'null'] } },
                  },
                },
              },
            },
          }),
          ...ERRORS,
        },
      },
    },
  ];
  const deleted: [string, Json] = [
    `/${o.name}/_deleted`,
    {
      get: {
        operationId: `deleted_${o.name}`,
        tags: tag,
        summary: `List deleted ${label} records, last deleted first (needs delete permission)`,
        parameters: listParams(o),
        responses: {
          '200': json({
            type: 'object',
            required: ['data', 'total', 'limit', 'offset'],
            properties: {
              data: {
                type: 'array',
                items: {
                  allOf: [
                    ref(name),
                    {
                      type: 'object',
                      properties: {
                        deleted_at: { type: 'string', format: 'date-time' },
                        deleted_by: { type: ['string', 'null'], format: 'uuid' },
                      },
                    },
                  ],
                },
              },
              total: { type: 'integer' },
              limit: { type: 'integer' },
              offset: { type: 'integer' },
            },
          }),
          ...ERRORS,
        },
      },
    },
  ];
  const trees = o.fields
    .filter((f) => f.tree)
    .map((f): [string, Json] => [
      `/${o.name}/_tree/${f.name}`,
      {
        get: {
          operationId: `tree_${o.name}_${f.name}`,
          tags: tag,
          summary: `One level of the ${label} tree by ${f.name}`,
          description:
            'The records under `under`, or without it those at the top: no parent, or one the caller may not see. `children` counts the records under each row that has some; `loops` names rows that stand under themselves, from data older than the tree view.',
          parameters: [
            { name: 'under', in: 'query', schema: { type: 'string', format: 'uuid' } },
            ...listParams(o),
          ],
          responses: {
            '200': json({
              type: 'object',
              required: ['data', 'total', 'limit', 'offset', 'children'],
              properties: {
                data: { type: 'array', items: ref(name) },
                total: { type: 'integer' },
                limit: { type: 'integer' },
                offset: { type: 'integer' },
                children: { type: 'object', additionalProperties: { type: 'integer' } },
                loops: { type: 'array', items: { type: 'string', format: 'uuid' } },
              },
            }),
            ...ERRORS,
          },
        },
      },
    ]);
  const restore: [string, Json] = [
    `/${o.name}/{id}/_restore`,
    {
      parameters: [ID_PARAM],
      post: {
        operationId: `restore_${o.name}`,
        tags: tag,
        summary: `Bring back a deleted ${label} record (needs delete permission)`,
        description:
          'Refused when a unique value was taken since (DV023) or a linked record was deleted after it (DV024); every clash is listed.',
        responses: { '200': json(dataOf(name)), ...ERRORS },
      },
    },
  ];
  return [
    aggregate,
    deleted,
    ...repeatPaths(o, label, tag),
    ...(alerts ? silencePaths(o, label, tag) : []),
    ...importPaths(o, label),
    ...filePaths(o, name, label, tag),
    ...trees,
    restore,
    [
      `/${o.name}`,
      {
        get: {
          operationId: `list_${o.name}`,
          tags: tag,
          summary: `List ${label} records`,
          description: QUERY_SYNTAX,
          parameters: [...listParams(o), ...EXPORT_PARAMS],
          responses: {
            '200': json({
              type: 'object',
              required: ['data', 'total', 'limit', 'offset'],
              properties: {
                data: { type: 'array', items: ref(name) },
                total: { type: 'integer' },
                limit: { type: 'integer' },
                offset: { type: 'integer' },
              },
            }),
            ...ERRORS,
          },
        },
        post: {
          operationId: `create_${o.name}`,
          tags: tag,
          summary: `Create a ${label} record`,
          parameters: [IDEMPOTENCY_KEY],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: ref(`${name}Input`) } },
          },
          responses: {
            '201': json(dataOf(name), 'Created'),
            ...ERRORS,
            '409': errorResponse('Conflict'),
          },
        },
      },
    ],
    [
      `/${o.name}/{id}`,
      {
        parameters: [ID_PARAM],
        get: {
          operationId: `get_${o.name}`,
          tags: tag,
          summary: `Get a ${label} record`,
          responses: { '200': json(dataOf(name)), ...ERRORS },
        },
        patch: {
          operationId: `update_${o.name}`,
          tags: tag,
          summary: `Update a ${label} record (needs its version)`,
          parameters: [IF_MATCH, SAME_PARAM],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: ref(`${name}Patch`) } },
          },
          responses: {
            '200': json(dataOf(name)),
            ...ERRORS,
            '409': errorResponse('Version conflict or duplicate value'),
            '428': errorResponse('Version missing'),
          },
        },
        delete: {
          operationId: `delete_${o.name}`,
          tags: tag,
          summary: `Delete a ${label} record (it can be restored)`,
          parameters: [IF_MATCH],
          responses: {
            '204': { description: 'Deleted' },
            ...ERRORS,
            '409': errorResponse('Version conflict'),
          },
        },
      },
    ],
    [
      `/${o.name}/{id}/history`,
      {
        parameters: [ID_PARAM],
        get: {
          operationId: `history_${o.name}`,
          tags: tag,
          summary: `Change history of a ${label} record, newest first`,
          parameters: [
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } },
          ],
          responses: {
            '200': json({
              type: 'object',
              properties: { data: { type: 'array', items: ref('AuditEntry') } },
            }),
            ...ERRORS,
          },
        },
      },
    ],
    [
      `/${o.name}/_pdf`,
      {
        post: {
          operationId: `pdf_many_${o.name}`,
          tags: tag,
          summary: `Several ${label} records as one PDF`,
          description:
            'Changes nothing. A page or a label for each id, in this order; one that the caller may not read refuses all.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['ids'],
                  additionalProperties: false,
                  properties: {
                    ids: {
                      type: 'array',
                      minItems: 1,
                      maxItems: PRINT_MAX,
                      items: { type: 'string', format: 'uuid' },
                    },
                    ...(prints.length ? { view: { enum: prints } } : {}),
                    lang: { enum: ['en', 'tr'] },
                    paper: { enum: ['A4', 'Letter'] },
                    first: { type: 'integer', minimum: 1 },
                    ...(roll ? { zpl: { enum: [203, 300] } } : {}),
                  },
                },
              },
            },
          },
          responses: pdf['responses'] as Json,
        },
      },
    ],
    [
      `/${o.name}/{id}/pdf`,
      {
        get: pdf,
      },
    ],
    ...(prints.length
      ? ([
          [
            `/${o.name}/{id}/pdf/{view}`,
            {
              get: {
                ...pdf,
                operationId: `pdf_${o.name}_view`,
                summary: `A ${label} record as PDF in a print view`,
                parameters: [
                  { name: 'view', in: 'path', required: true, schema: { enum: prints } },
                  ...(pdf['parameters'] as Json[]),
                ],
              },
            },
          ],
        ] as [string, Json][])
      : []),
    ...workflowPaths(o, name, label, tag),
    ...commentPaths(o, label, tag),
    ...assignmentPaths(o, label, tag),
    ...timelinePaths(o, label, tag),
  ];
}

/** Imports from a file (D-106, D-262). */
function importPaths(o: ObjectDef, label: string): [string, Json][] {
  const flag = (name: string, description: string, schema: Json = { type: 'string' }): Json => ({
    name,
    in: 'query',
    description,
    schema,
  });
  const file = { schema: { type: 'string', format: 'binary' } };
  return [
    [
      `/${o.name}/_import`,
      {
        post: {
          operationId: `import_${o.name}`,
          tags: [o.name],
          summary: `Create or change ${label} records from CSV or Excel: all rows or none`,
          description:
            'The body is the file. A row with a mistake is listed in `issues` with its line and nothing is written; `ok` says whether it was. As JSON the columns and the texts of options can be chosen.',
          parameters: [
            flag('dry_run', 'true: check only, write nothing', { type: 'boolean' }),
            flag('upsert', 'a unique field: rows with a known value change that record'),
            flag('file', 'the name of the file, for the list of imports'),
            flag('sheet', 'the sheet of an Excel file; the first one unless given'),
            flag(
              'under_way',
              'true: new records take their state from the file (admins; no step runs)',
              { type: 'boolean' },
            ),
          ],
          requestBody: {
            required: true,
            content: {
              'text/csv': { schema: { type: 'string' } },
              [XLSX_TYPE]: file,
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    csv: { type: 'string' },
                    xlsx: { type: 'string', description: 'the file in base64, in place of csv' },
                    columns: {
                      type: 'object',
                      description: 'column header to field name, null leaves it out',
                      additionalProperties: { type: ['string', 'null'] },
                    },
                    values: {
                      type: 'object',
                      description: 'field name to { text in the file: option }',
                      additionalProperties: {
                        type: 'object',
                        additionalProperties: { type: 'string' },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: { '200': json(dataOf('ImportResult')), ...ERRORS },
        },
      },
    ],
    [
      `/${o.name}/_imports`,
      {
        get: {
          operationId: `list_${o.name}_imports`,
          tags: [o.name],
          summary: 'The latest imports, for who may create records',
          responses: { '200': json({ type: 'object' }), ...ERRORS },
        },
      },
    ],
    [
      `/${o.name}/_imports/{id}/_undo`,
      {
        parameters: [ID_PARAM],
        post: {
          operationId: `undo_${o.name}_import`,
          tags: [o.name],
          summary: 'Take an import back while nobody changed its records: all or nothing',
          responses: {
            '200': json(
              { type: 'object' },
              '{ ok, deleted, reset, problems: [{ id, title, code, message }] }',
            ),
            ...ERRORS,
            '409': errorResponse('Taken back before (DA021)'),
          },
        },
      },
    ],
  ];
}

/** Files of a record: upload, download and removal per attachment field. */
function filePaths(o: ObjectDef, name: string, label: string, tag: string[]): [string, Json][] {
  const fields = o.fields.filter((f) => f.type === 'attachment');
  if (!fields.length) return [];
  const field: Json = {
    name: 'field',
    in: 'path',
    required: true,
    schema: { enum: fields.map((f) => f.name) },
  };
  const bytes = { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } };
  const get = (id: string, summary: string): Json => ({
    operationId: id,
    tags: tag,
    summary,
    parameters: [
      {
        name: 'small',
        in: 'query',
        description: 'with any value: the small version of a picture, if there is one yet',
        schema: { type: 'string' },
      },
    ],
    responses: { '200': { description: 'The file', content: bytes }, ...ERRORS },
  });
  const remove = (id: string, summary: string): Json => ({
    operationId: id,
    tags: tag,
    summary,
    responses: { '200': json(dataOf(name)), ...ERRORS },
  });
  return [
    [
      `/${o.name}/{id}/files/{field}`,
      {
        parameters: [ID_PARAM, field],
        post: {
          operationId: `upload_${o.name}_file`,
          tags: tag,
          summary: `Put a file on a ${label} record`,
          description:
            'The body is the file, `content-type` its type. A field for one file replaces it, one with `multiple` adds it.',
          parameters: [{ name: 'name', in: 'query', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: bytes },
          responses: { '201': json(dataOf(name)), ...ERRORS },
        },
        get: get(`download_${o.name}_file`, 'The file of a field for one file'),
        delete: remove(`remove_${o.name}_file`, 'Take the file of a field for one file away'),
      },
    ],
    [
      `/${o.name}/{id}/files/{field}/{file}`,
      {
        parameters: [
          ID_PARAM,
          field,
          {
            name: 'file',
            in: 'path',
            required: true,
            description: 'the id of the file, from the value of the field',
            schema: { type: 'string' },
          },
        ],
        get: get(`download_${o.name}_file_of_many`, 'One of the files of a field'),
        delete: remove(`remove_${o.name}_file_of_many`, 'Take one of the files away'),
      },
    ],
    [
      `/${o.name}/{id}/files/{field}/{file}/small`,
      {
        parameters: [
          ID_PARAM,
          field,
          { name: 'file', in: 'path', required: true, schema: { type: 'string' } },
        ],
        put: {
          operationId: `small_${o.name}_picture`,
          tags: tag,
          summary: 'Give a picture its small version',
          description:
            'For cards and lists: a JPEG or WebP of up to 80 KB. The browser does it for pictures uploaded or first seen there. The first one stays.',
          requestBody: { required: true, content: bytes },
          responses: { '204': { description: 'Kept' }, ...ERRORS },
        },
      },
    ],
  ];
}
