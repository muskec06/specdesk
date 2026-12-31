// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  EXPORT_FORMATS,
  FILTER_OPS,
  LIST_LIMIT,
  ORGANISATION_TEXTS,
  SEARCH_LIMIT,
  queryableFields,
} from '@specdesk/core';
import {
  REPEAT_EVERY,
  QUERY_SYNTAX,
  searchFields,
  type Field,
  type ObjectDef,
  type SpecModel,
  PRINT_MAX,
} from '@specdesk/spec';
import { API_PREFIX, SESSION_COOKIE, XLSX_TYPE } from './constants.js';

type Json = Record<string, unknown>;

const DECIMAL_PATTERN = '^-?\\d+(\\.\\d+)?$';

/** PascalCase schema name: purchase_order → PurchaseOrder. */
function pascal(name: string): string {
  return name.replace(/(^|_)([a-z0-9])/g, (_m, _s: string, c: string) => c.toUpperCase());
}

const ref = (name: string): Json => ({ $ref: `#/components/schemas/${name}` });

function text(f: Field): string {
  return f.label['en'] ?? Object.values(f.label)[0] ?? f.name;
}

/** Without the ^ and $ somebody wrote around it. */
const bare = (p: string): string =>
  p.replace(/^\^/, '').replace(/(?<=(?:^|[^\\])(?:\\\\)*)\$$/, '');

/** JSON schema of one scalar field value; `input` = what a client may send. */
function valueSchema(f: Field, input: boolean): Json {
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

const nullable = (s: Json): Json => {
  const t = s['type'];
  return { ...s, type: Array.isArray(t) ? [...t, 'null'] : [t, 'null'] };
};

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
function objectSchemas(o: ObjectDef): [string, Json][] {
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

const errorResponse = (description: string): Json => ({
  description,
  content: { 'application/json': { schema: ref('Errors') } },
});

const ERRORS: Json = {
  '400': { $ref: '#/components/responses/BadRequest' },
  '401': { $ref: '#/components/responses/Unauthorized' },
  '403': { $ref: '#/components/responses/Forbidden' },
  '404': { $ref: '#/components/responses/NotFound' },
  '422': { $ref: '#/components/responses/Unprocessable' },
};

const json = (schema: Json, description = 'OK'): Json => ({
  description,
  content: { 'application/json': { schema } },
});

const ID_PARAM: Json = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};
const IF_MATCH: Json = {
  name: 'If-Match',
  in: 'header',
  required: false,
  description: 'Record version, e.g. "3" (instead of version in the body)',
  schema: { type: 'string' },
};

const IDEMPOTENCY_KEY: Json = {
  name: 'Idempotency-Key',
  in: 'header',
  required: false,
  description: 'A UUID, becomes the id: the same one again answers with the record it made',
  schema: { type: 'string', format: 'uuid' },
};

/** What the history says of a table. */
const LINES_TOLD =
  'table fields → [old row count, new row count, rows]: of each row that changed {n, was, is}, `was` alone when it went and `is` alone when it came; {more} at the end when there were too many';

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
function objectPaths(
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
            !['sort', 'limit', 'offset', '_assigned', '_group', '_totals'].includes(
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

/** Activity timeline routes (faz-15/03a). */
function timelinePaths(o: ObjectDef, label: string, tag: string[]): [string, Json][] {
  const page = json({
    type: 'object',
    properties: {
      data: { type: 'array', items: ref('TimelineEvent') },
      next: { type: ['string', 'null'], description: 'pass as `before` for older events' },
      tampered: {
        type: 'object',
        description: 'one record, first page: the first entry of its history that does not fit',
        properties: {
          fault: { type: 'string', enum: ['changed', 'gone', 'added', 'end'] },
          id: { type: ['string', 'null'] },
          at: { type: ['string', 'null'], format: 'date-time' },
        },
      },
    },
  });
  const params: Json[] = [
    { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200 } },
    { name: 'before', in: 'query', schema: { type: 'string' }, description: 'cursor (`next`)' },
  ];
  return [
    [
      `/${o.name}/_timeline`,
      {
        get: {
          operationId: `timeline_${o.name}`,
          tags: tag,
          summary: `Recent activity of the ${label} records the caller may read`,
          parameters: params,
          responses: { '200': page, ...ERRORS },
        },
      },
    ],
    [
      `/${o.name}/{id}/_timeline`,
      {
        parameters: [ID_PARAM],
        get: {
          operationId: `timeline_one_${o.name}`,
          tags: tag,
          summary: `Activity of a ${label} record: changes, transitions, comments, assignments`,
          parameters: params,
          responses: { '200': page, ...ERRORS },
        },
      },
    ],
  ];
}

/** Assignment routes (faz-15/02a). */
function assignmentPaths(o: ObjectDef, label: string, tag: string[]): [string, Json][] {
  const one = json({ type: 'object', properties: { data: ref('Assignment') } });
  const due = { type: ['string', 'null'], format: 'date' };
  const body = (schema: Json): Json => ({
    required: true,
    content: { 'application/json': { schema } },
  });
  const AID: Json = {
    name: 'assignment',
    in: 'path',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  };
  return [
    [
      `/${o.name}/{id}/_assignments`,
      {
        parameters: [ID_PARAM],
        get: {
          operationId: `assignments_${o.name}`,
          tags: tag,
          summary: `Assignments of a ${label} record, open first`,
          responses: {
            '200': json({
              type: 'object',
              properties: { data: { type: 'array', items: ref('Assignment') } },
            }),
            ...ERRORS,
          },
        },
        post: {
          operationId: `assign_${o.name}`,
          tags: tag,
          summary: `Assign a ${label} record to a member (update permission)`,
          description: 'The assignee must be a member who may read the record; they are notified.',
          requestBody: body({
            type: 'object',
            required: ['user'],
            properties: {
              user: { type: 'string', description: 'email or user id' },
              due_date: due,
            },
          }),
          responses: { '201': { ...one, description: 'Created' }, ...ERRORS },
        },
      },
    ],
    [
      `/${o.name}/{id}/_assignments/{assignment}`,
      {
        parameters: [ID_PARAM, AID],
        patch: {
          operationId: `update_assignment_${o.name}`,
          tags: tag,
          summary: 'Change the due date (update permission) or mark done (also the assignee)',
          requestBody: body({
            type: 'object',
            properties: { due_date: due, done: { const: true } },
          }),
          responses: { '200': one, ...ERRORS },
        },
        delete: {
          operationId: `delete_assignment_${o.name}`,
          tags: tag,
          summary: 'Remove an assignment (update permission)',
          responses: { '204': { description: 'Removed' }, ...ERRORS },
        },
      },
    ],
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
            flag('dry_run', 'true: check only, write nothing', { enum: ['true', 'false'] }),
            flag('upsert', 'a unique field: rows with a known value change that record'),
            flag('file', 'the name of the file, for the list of imports'),
            flag('sheet', 'the sheet of an Excel file; the first one unless given'),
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

/** The rhythm of a record (faz-23/03), on objects with `repeat: true`. */
function repeatPaths(o: ObjectDef, label: string, tag: string[]): [string, Json][] {
  if (!o.repeat) return [];
  const day = { type: 'string', format: 'date' };
  const input = {
    every: { enum: [...REPEAT_EVERY] },
    step: { type: 'integer', minimum: 1, maximum: 99, default: 1 },
    next_on: { ...day, description: 'the day of the next copy, after today' },
    ends_on: { type: ['string', 'null'], format: 'date', description: 'no copy after this day' },
    skip: { type: 'array', items: { type: 'string' }, description: 'fields that start empty' },
  };
  const repeat = {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      object: { type: 'string' },
      record_id: { type: 'string', format: 'uuid' },
      title: { type: 'string' },
      ...input,
      starts_on: { ...day, description: 'the first day of the rhythm' },
      by: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } },
      last_id: { type: ['string', 'null'], format: 'uuid', description: 'the last copy made' },
      problem: { type: ['string', 'null'], description: 'why the copy that is due was not made' },
    },
  };
  return [
    [
      `/${o.name}/_repeats`,
      {
        get: {
          operationId: `repeats_${o.name}`,
          tags: tag,
          summary: `The ${label} records that come back, soonest first`,
          responses: {
            '200': json({
              type: 'object',
              properties: { data: { type: 'array', items: repeat } },
            }),
            ...ERRORS,
          },
        },
      },
    ],
    [
      `/${o.name}/{id}/_repeat`,
      {
        parameters: [ID_PARAM],
        get: {
          operationId: `repeat_${o.name}`,
          tags: tag,
          summary: `The rhythm of a ${label} record, or null`,
          responses: {
            '200': json({
              type: 'object',
              properties: { data: { anyOf: [repeat, { type: 'null' }] } },
            }),
            ...ERRORS,
          },
        },
        put: {
          operationId: `set_repeat_${o.name}`,
          tags: tag,
          summary: `Make a ${label} record come back (create permission, a signed-in person)`,
          description:
            'Each copy is made just after midnight of its day with the rights the person has then; the workflow starts again and the other dates move along.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { type: 'object', required: ['every', 'next_on'], properties: input },
              },
            },
          },
          responses: {
            '200': json({ type: 'object', properties: { data: repeat } }),
            ...ERRORS,
          },
        },
        delete: {
          operationId: `end_repeat_${o.name}`,
          tags: tag,
          summary: 'End the rhythm; what it made stays',
          responses: { '204': { description: 'Ended' }, ...ERRORS },
        },
      },
    ],
  ];
}

/** The alerts of a record's live values (D-345), of an object that has some. */
function silencePaths(o: ObjectDef, label: string, tag: string[]): [string, Json][] {
  const silence: Json = {
    type: 'object',
    properties: {
      muted_until: { type: ['string', 'null'], format: 'date-time' },
      muted_by: { oneOf: [ref('TimelineUser'), { type: 'null' }] },
      told: { type: 'boolean', description: 'you are told of them and may silence them' },
    },
  };
  const one = json({ type: 'object', properties: { data: silence } });
  return [
    [
      `/${o.name}/{id}/_silence`,
      {
        parameters: [ID_PARAM],
        get: {
          operationId: `silence_${o.name}`,
          tags: tag,
          summary: `Whether the alerts of a ${label} record are silenced; null: none you could know of`,
          responses: {
            '200': json({
              type: 'object',
              properties: { data: { anyOf: [silence, { type: 'null' }] } },
            }),
            ...ERRORS,
          },
        },
        put: {
          operationId: `set_silence_${o.name}`,
          tags: tag,
          summary:
            'Nobody is told of its live values for some hours (a signed-in person who is told)',
          requestBody: bodyOf({ hours: { type: 'integer', minimum: 1, maximum: 720 } }, ['hours']),
          responses: { '200': one, ...ERRORS },
        },
        delete: {
          operationId: `end_silence_${o.name}`,
          tags: tag,
          summary: 'Be told of them again; what still lasts is told then',
          responses: { '200': one, ...ERRORS },
        },
      },
    ],
  ];
}

/** Comment routes (faz-15/01a) unless the object has `comments: false`. */
function commentPaths(o: ObjectDef, label: string, tag: string[]): [string, Json][] {
  if (o.comments === false) return [];
  const one = json({ type: 'object', properties: { data: ref('Comment') } });
  const body: Json = {
    required: true,
    content: {
      'application/json': {
        schema: {
          type: 'object',
          required: ['body'],
          properties: {
            body: {
              type: 'string',
              maxLength: 5000,
              description: '`@email` mentions notify members who may read the record',
            },
          },
        },
      },
    },
  };
  const COMMENT: Json = {
    name: 'comment',
    in: 'path',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  };
  return [
    [
      `/${o.name}/{id}/_comments`,
      {
        parameters: [ID_PARAM],
        get: {
          operationId: `comments_${o.name}`,
          tags: tag,
          summary: `Comments on a ${label} record, oldest first`,
          responses: {
            '200': json({
              type: 'object',
              properties: { data: { type: 'array', items: ref('Comment') } },
            }),
            ...ERRORS,
          },
        },
        post: {
          operationId: `comment_${o.name}`,
          tags: tag,
          summary: `Comment on a ${label} record (read permission)`,
          requestBody: body,
          responses: { '201': { ...one, description: 'Created' }, ...ERRORS },
        },
      },
    ],
    [
      `/${o.name}/{id}/_comments/{comment}`,
      {
        parameters: [ID_PARAM, COMMENT],
        patch: {
          operationId: `edit_comment_${o.name}`,
          tags: tag,
          summary: 'Edit an own comment',
          requestBody: body,
          responses: { '200': one, ...ERRORS },
        },
        delete: {
          operationId: `delete_comment_${o.name}`,
          tags: tag,
          summary: 'Delete an own comment (any, with delete permission on the record)',
          responses: { '204': { description: 'Deleted' }, ...ERRORS },
        },
      },
    ],
  ];
}

/** Transition routes (D-073) for an object with a workflow. */
function workflowPaths(o: ObjectDef, name: string, label: string, tag: string[]): [string, Json][] {
  const wf = o.workflow;
  if (!wf) return [];
  return [
    [
      `/${o.name}/{id}/_transitions`,
      {
        parameters: [ID_PARAM],
        get: {
          operationId: `transitions_${o.name}`,
          tags: tag,
          summary: `Transitions of a ${label} record from its current ${wf.field}, with blockers`,
          responses: {
            '200': json({
              type: 'object',
              properties: { data: { type: 'array', items: ref('TransitionOption') } },
            }),
            ...ERRORS,
          },
        },
      },
    ],
    [
      `/${o.name}/{id}/_transition/{name}`,
      {
        parameters: [
          ID_PARAM,
          {
            name: 'name',
            in: 'path',
            required: true,
            schema: { type: 'string', enum: wf.transitions.map((t) => t.name) },
          },
        ],
        post: {
          operationId: `transition_${o.name}`,
          tags: tag,
          summary: `Run a workflow transition on a ${label} record (needs its version)`,
          parameters: [IF_MATCH],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    version: { type: 'integer' },
                    values: {
                      type: 'object',
                      description: 'Field values to save with the transition',
                    },
                    for: {
                      type: 'string',
                      format: 'uuid',
                      description: 'on behalf of somebody you stand in for today',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': json(dataOf(name)),
            ...ERRORS,
            '409': errorResponse('Version conflict'),
            '428': errorResponse('Version missing'),
          },
        },
      },
    ],
    ...(wf.amend
      ? ([
          [
            `/${o.name}/{id}/_amend`,
            {
              parameters: [ID_PARAM],
              post: {
                operationId: `amend_${o.name}`,
                tags: tag,
                summary: `Replace a ${label} record in ${wf.amend.from.join(', ')} with a corrected one (needs its version)`,
                parameters: [IF_MATCH],
                requestBody: {
                  required: false,
                  content: {
                    'application/json': {
                      schema: {
                        type: 'object',
                        properties: {
                          version: { type: 'integer' },
                          values: {
                            type: 'object',
                            description: 'Field values the corrected record differs in',
                          },
                        },
                      },
                    },
                  },
                },
                responses: {
                  '201': json(dataOf(name)),
                  ...ERRORS,
                  '409': errorResponse('Version conflict, or already replaced'),
                  '428': errorResponse('Version missing'),
                },
              },
            },
          ],
        ] as [string, Json][])
      : []),
  ];
}

const dataOf = (name: string): Json => ({
  type: 'object',
  required: ['data'],
  properties: { data: ref(name) },
});

const KEY_INFO: Json = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: ['string', 'null'] },
    roles: { type: ['array', 'null'], items: { type: 'string' } },
    expires_at: { type: ['string', 'null'], format: 'date-time' },
    last_used_at: { type: ['string', 'null'], format: 'date-time' },
    created_at: { type: 'string', format: 'date-time' },
    agent: { type: 'boolean', description: 'writes only as proposals' },
  },
};

const PROPOSAL_PARAM: Json = {
  name: 'proposal',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};

const NAME_PARAM: Json = {
  name: 'name',
  in: 'path',
  required: true,
  schema: { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,39}$' },
};

const bodyOf = (properties: Record<string, Json>, required: string[]): Json => ({
  required: true,
  content: {
    'application/json': {
      schema: { type: 'object', ...(required.length ? { required } : {}), properties },
    },
  },
});

const ROLES: Json = { type: 'array', minItems: 1, items: { type: 'string' } };

const PERSON: Json = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    email: { type: 'string' },
    full_name: { type: ['string', 'null'] },
    roles: ROLES,
    status: { type: 'string', enum: ['invited', 'active', 'deactivated'] },
    last_seen_at: { type: ['string', 'null'], format: 'date-time' },
    link: { type: ['object', 'null'], description: 'the live link: kind and expires_at' },
  },
};

const PEOPLE: Json = {
  type: 'object',
  properties: {
    data: { type: 'array', items: PERSON },
    roles: { ...ROLES, description: 'roles that can be given' },
    links: { type: 'boolean', description: 'password links can be made (POST …/link)' },
  },
};

const AUTH_PATHS: Json = {
  '/_auth/login': {
    post: {
      operationId: 'login',
      tags: ['auth'],
      summary: 'Sign in; sets the session cookie and returns the session token',
      security: [],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['email', 'password'],
              properties: {
                email: { type: 'string', format: 'email' },
                password: { type: 'string' },
                code: {
                  type: 'string',
                  description: 'second step: of the authenticator app, or a recovery code (AU015)',
                },
                tenant: {
                  type: 'string',
                  format: 'uuid',
                  description: 'needed with several tenants',
                },
              },
            },
          },
        },
      },
      responses: {
        '200': json(dataOf('Session')),
        '400': ERRORS['400'],
        '401': ERRORS['401'],
        '422': ERRORS['422'],
        '403': errorResponse('Password sign-in is off (AU008)'),
        '429': errorResponse('Too many failed attempts (Retry-After header)'),
      },
    },
  },
  '/_auth/oidc/start': {
    get: {
      operationId: 'oidc_start',
      tags: ['auth'],
      summary: 'Browser sign-in with the OpenID Connect provider (when OIDC_ISSUER is set)',
      security: [],
      parameters: [
        {
          name: 'next',
          in: 'query',
          schema: { type: 'string' },
          description: 'path after sign-in',
        },
        { name: 'tenant', in: 'query', schema: { type: 'string', format: 'uuid' } },
      ],
      responses: { '302': { description: "Redirect to the provider's sign-in page" } },
    },
  },
  '/_auth/oidc/callback': {
    get: {
      operationId: 'oidc_callback',
      tags: ['auth'],
      summary: 'Return from the provider; sets the session cookie, or redirects to /?sso_error=',
      security: [],
      parameters: [
        { name: 'code', in: 'query', schema: { type: 'string' } },
        { name: 'state', in: 'query', schema: { type: 'string' } },
      ],
      responses: { '302': { description: 'Redirect to next, or to /?sso_error=AU009|AU010' } },
    },
  },
  '/_auth/logout': {
    post: {
      operationId: 'logout',
      tags: ['auth'],
      summary: 'Revoke the current token and clear the cookie',
      responses: { '204': { description: 'Signed out' }, '401': ERRORS['401'] },
    },
  },
  '/_auth/me': {
    get: {
      operationId: 'me',
      tags: ['auth'],
      summary: 'The current user, tenant and roles',
      responses: { '200': json({ type: 'object' }), '401': ERRORS['401'] },
    },
    patch: {
      operationId: 'set_my_language',
      tags: ['auth'],
      summary:
        'Choose the language of the screens and emails with `lang`; null: the one of the app',
      requestBody: bodyOf({ lang: { type: ['string', 'null'] } }, ['lang']),
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_auth/members': {
    get: {
      operationId: 'list_members',
      tags: ['auth'],
      summary:
        'Active users of this tenant (id, email, full_name); all=true adds those deactivated',
      parameters: [{ name: 'all', in: 'query', schema: { type: 'boolean' } }],
      responses: { '200': json({ type: 'object' }), '401': ERRORS['401'] },
    },
  },
  '/_auth/keys': {
    get: {
      operationId: 'list_keys',
      tags: ['auth'],
      summary: 'Your live API keys in this tenant (never the secret)',
      responses: {
        '200': json({ type: 'object', properties: { data: { type: 'array', items: KEY_INFO } } }),
        '401': ERRORS['401'],
      },
    },
    post: {
      operationId: 'create_key',
      tags: ['auth'],
      summary: 'Create an API key; the secret is returned once',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                roles: { type: 'array', items: { type: 'string' }, description: 'subset of yours' },
                expires_in_days: { type: 'number', exclusiveMinimum: 0 },
                agent: {
                  type: 'boolean',
                  description: 'an agent key: it reads, and changes only by proposals',
                },
              },
            },
          },
        },
      },
      responses: { '201': json({ type: 'object' }, 'Created'), ...ERRORS },
    },
  },
  '/_auth/keys/{id}': {
    parameters: [ID_PARAM],
    delete: {
      operationId: 'revoke_key',
      tags: ['auth'],
      summary: 'Revoke one of your API keys',
      responses: { '204': { description: 'Revoked' }, '401': ERRORS['401'], '404': ERRORS['404'] },
    },
  },
  '/_auth/forgot': {
    post: {
      operationId: 'forgot_password',
      tags: ['auth'],
      summary: 'Email a password link; the answer does not say whether the account exists',
      security: [],
      requestBody: bodyOf({ email: { type: 'string', format: 'email' } }, ['email']),
      responses: {
        '202': json({ type: 'object' }, 'Accepted'),
        '400': ERRORS['400'],
        '429': errorResponse('Too many requests for this email (Retry-After header)'),
      },
    },
  },
  '/_auth/link': {
    post: {
      operationId: 'open_password_link',
      tags: ['auth'],
      summary: 'Whom a password link is for: kind (invite or reset), email, full_name',
      security: [],
      requestBody: bodyOf({ token: { type: 'string' } }, ['token']),
      responses: {
        '200': json({ type: 'object' }),
        '400': ERRORS['400'],
        '410': errorResponse('The link was used, replaced or has expired (PL032)'),
      },
    },
  },
  '/_auth/password': {
    post: {
      operationId: 'set_password',
      tags: ['auth'],
      summary: 'Use a password link: sets the password and ends the sessions of the person',
      security: [],
      requestBody: bodyOf(
        { token: { type: 'string' }, password: { type: 'string', minLength: 10, maxLength: 200 } },
        ['token', 'password'],
      ),
      responses: {
        '200': json({ type: 'object' }),
        '400': ERRORS['400'],
        '410': errorResponse('The link was used, replaced or has expired (PL032)'),
        '422': ERRORS['422'],
      },
    },
  },
  '/_admin/people': {
    get: {
      operationId: 'list_people',
      tags: ['auth'],
      summary: 'People of this tenant with roles, status and last use (admin role)',
      responses: { '200': json(PEOPLE), ...ERRORS },
    },
    post: {
      operationId: 'add_person',
      tags: ['auth'],
      summary:
        'Add a person; `link` tells whether the invitation was emailed, or holds its path once',
      requestBody: bodyOf(
        {
          email: { type: 'string', format: 'email' },
          full_name: { type: 'string' },
          roles: ROLES,
          lang: {
            type: 'string',
            description: 'of screens, notices and emails, until they choose',
          },
        },
        ['email', 'roles'],
      ),
      responses: {
        '201': json({ type: 'object' }, 'Added'),
        ...ERRORS,
        '409': errorResponse('Already in the list (PL002), or an account elsewhere (PL029)'),
      },
    },
  },
  '/_admin/people/{id}': {
    parameters: [ID_PARAM],
    patch: {
      operationId: 'change_person',
      tags: ['auth'],
      summary: 'Change roles or active; deactivating ends sessions and keys at once',
      requestBody: bodyOf({ roles: ROLES, active: { type: 'boolean' } }, []),
      responses: {
        '200': json({ type: 'object', properties: { data: PERSON } }),
        ...ERRORS,
        '409': errorResponse('The last admin stays (PL030)'),
      },
    },
  },
  '/_auth/second-step': {
    get: {
      operationId: 'second_step',
      tags: ['auth'],
      summary: 'Your second step: available on this server, on, since, recovery_codes left',
      responses: { '200': json({ type: 'object' }), '401': ERRORS['401'], '403': ERRORS['403'] },
    },
    post: {
      operationId: 'begin_second_step',
      tags: ['auth'],
      summary: 'Start the set-up: a secret and otpauth URI for an authenticator app',
      requestBody: bodyOf({ password: { type: 'string' } }, ['password']),
      responses: {
        '201': json({ type: 'object' }),
        ...ERRORS,
        '409': errorResponse('It is on already (PL045), or the server has no SECRET_KEY (PL044)'),
      },
    },
  },
  '/_auth/second-step/confirm': {
    post: {
      operationId: 'confirm_second_step',
      tags: ['auth'],
      summary: 'Turn it on with a first code; returns the recovery codes, shown only here',
      requestBody: bodyOf({ code: { type: 'string' } }, ['code']),
      responses: {
        '200': json({ type: 'object' }),
        ...ERRORS,
        '409': errorResponse('No set-up is open (PL045)'),
        '429': errorResponse('Too many wrong codes (Retry-After header)'),
      },
    },
  },
  '/_auth/second-step/recovery-codes': {
    post: {
      operationId: 'renew_recovery_codes',
      tags: ['auth'],
      summary: 'New recovery codes; the old ones stop working',
      requestBody: bodyOf({ password: { type: 'string' }, code: { type: 'string' } }, [
        'password',
        'code',
      ]),
      responses: {
        '200': json({ type: 'object' }),
        ...ERRORS,
        '429': errorResponse('Too many wrong tries (Retry-After header)'),
      },
    },
  },
  '/_auth/confirm': {
    get: {
      operationId: 'asks_to_confirm',
      tags: ['auth'],
      summary: 'What POST asks you for: the password, the code of your second step',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
    post: {
      operationId: 'confirm',
      tags: ['auth'],
      summary:
        'Confirm that it is you; changes to people and keys (AU018) then work for ten minutes',
      requestBody: bodyOf({ password: { type: 'string' }, code: { type: 'string' } }, []),
      responses: {
        '204': { description: 'Confirmed' },
        ...ERRORS,
        '429': errorResponse('Too many wrong tries (Retry-After header)'),
      },
    },
  },
  '/_auth/second-step/off': {
    post: {
      operationId: 'end_second_step',
      tags: ['auth'],
      summary: 'Turn your second step off, with your password and a code',
      requestBody: bodyOf({ password: { type: 'string' }, code: { type: 'string' } }, [
        'password',
        'code',
      ]),
      responses: {
        '204': { description: 'Off' },
        ...ERRORS,
        '429': errorResponse('Too many wrong tries (Retry-After header)'),
      },
    },
  },
  '/_admin/personal': {
    get: {
      operationId: 'personal_fields',
      tags: ['auth'],
      summary: 'Fields marked `personal: true` (admin role, signed in)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_admin/personal/find': {
    post: {
      operationId: 'find_personal',
      tags: ['auth'],
      summary: 'Records, comments, sent emails and accounts that name somebody (admin role)',
      requestBody: bodyOf({ q: { type: 'string' } }, ['q']),
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_admin/personal/take-out': {
    post: {
      operationId: 'take_out_personal',
      tags: ['auth'],
      summary: 'What is stored about somebody in the picked records (admin role)',
      requestBody: bodyOf(
        { q: { type: 'string' }, records: { type: 'array', items: { type: 'object' } } },
        ['q', 'records'],
      ),
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_admin/personal/erase': {
    post: {
      operationId: 'erase_personal',
      tags: ['auth'],
      summary:
        'Erase somebody from the picked records; without `again` tells what would go (admin role)',
      requestBody: bodyOf(
        {
          q: { type: 'string' },
          records: { type: 'array', items: { type: 'object' } },
          again: { type: 'string', description: 'The words of `q` once more; cannot be undone' },
        },
        ['q', 'records'],
      ),
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_admin/take-out': {
    get: {
      operationId: 'take_out',
      tags: ['auth'],
      summary:
        'Your latest file with everything of the organisation, and what is asked to fetch it (admin role)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
    post: {
      operationId: 'ask_take_out',
      tags: ['auth'],
      summary: 'Make a file with everything of the organisation in the background (admin role)',
      responses: {
        '202': json({ type: 'object' }),
        ...ERRORS,
        '409': errorResponse('One is being made (PL047)'),
      },
    },
  },
  '/_admin/take-out/{id}/ticket': {
    post: {
      operationId: 'take_out_ticket',
      tags: ['auth'],
      summary: 'A ticket that opens the file once within a minute, for the password (admin role)',
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      requestBody: bodyOf({ password: { type: 'string' }, code: { type: 'string' } }, []),
      responses: {
        '200': json({ type: 'object' }),
        ...ERRORS,
        '404': errorResponse('No file is ready (PL048)'),
      },
    },
  },
  '/_admin/take-out/{id}/file': {
    get: {
      operationId: 'take_out_file',
      tags: ['auth'],
      summary: 'The file (ZIP); only for the admin who asked, with a ticket',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        { name: 'ticket', in: 'query', required: true, schema: { type: 'string' } },
      ],
      responses: {
        '200': { description: 'The file', content: { 'application/zip': {} } },
        ...ERRORS,
        '404': errorResponse('No file, or the ticket was used (PL048)'),
      },
    },
  },
  '/_admin/take-out/{id}': {
    delete: {
      operationId: 'delete_take_out',
      tags: ['auth'],
      summary: 'Delete the file, or stop making it (admin role)',
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      responses: { '204': { description: 'Gone' }, ...ERRORS },
    },
  },
  '/_admin/history': {
    get: {
      operationId: 'history_check',
      tags: ['auth'],
      summary:
        'What the nightly look at the history of records found: when, how many histories, which do not fit (at most 200); null before the first look (admin role)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_admin/keeping': {
    get: {
      operationId: 'keeping_times',
      tags: ['auth'],
      summary: 'Keeping times of the spec (`keep`) with the records that would go (admin role)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_admin/keeping/{object}': {
    put: {
      operationId: 'set_keeping_time',
      tags: ['auth'],
      summary: 'Turn the keeping time of an object on or off (admin role)',
      parameters: [{ name: 'object', in: 'path', required: true, schema: { type: 'string' } }],
      requestBody: bodyOf(
        {
          on: { type: 'boolean' },
          rule: { type: 'string', description: 'Needed to turn it on: the rule as listed' },
        },
        ['on'],
      ),
      responses: {
        '200': json({ type: 'object' }),
        ...ERRORS,
        '409': errorResponse('The rule is another now, or there is none (PL046)'),
      },
    },
  },
  '/_admin/emails': {
    get: {
      operationId: 'email_rules',
      tags: ['auth'],
      summary: 'Emails to people outside that the spec sends by itself (`emails`) (admin role)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_admin/emails/{object}/{name}': {
    put: {
      operationId: 'set_email_rule',
      tags: ['auth'],
      summary: 'Turn one of these emails on or off (admin role)',
      parameters: ['object', 'name'].map((name) => ({
        name,
        in: 'path',
        required: true,
        schema: { type: 'string' },
      })),
      requestBody: bodyOf(
        {
          on: { type: 'boolean' },
          key: { type: 'string', description: 'Needed to turn it on: the key as listed' },
        },
        ['on'],
      ),
      responses: {
        '200': json({ type: 'object' }),
        ...ERRORS,
        '409': errorResponse('The email is another now, unknown, or no mail server (PL050)'),
      },
    },
  },
  '/_auth/account': {
    get: {
      operationId: 'own_account',
      tags: ['auth'],
      summary:
        'Your open sessions, your sign-ins and refused tries, and whether you have a password',
      responses: { '200': json({ type: 'object' }), '401': ERRORS['401'], '403': ERRORS['403'] },
    },
  },
  '/_auth/sessions': {
    delete: {
      operationId: 'end_other_sessions',
      tags: ['auth'],
      summary: 'End all your sessions but this one',
      responses: { '200': json({ type: 'object' }), '401': ERRORS['401'], '403': ERRORS['403'] },
    },
  },
  '/_auth/sessions/{id}': {
    parameters: [ID_PARAM],
    delete: {
      operationId: 'end_session',
      tags: ['auth'],
      summary: 'End one of your sessions',
      responses: { '204': { description: 'Ended' }, ...ERRORS },
    },
  },
  '/_auth/me/password': {
    put: {
      operationId: 'change_password',
      tags: ['auth'],
      summary: 'Change your password; your other sessions end',
      requestBody: bodyOf({ password: { type: 'string' }, new_password: { type: 'string' } }, [
        'password',
        'new_password',
      ]),
      responses: { '204': { description: 'Changed' }, ...ERRORS },
    },
  },
  '/_admin/sign-in': {
    get: {
      operationId: 'sign_in_rules',
      tags: ['auth'],
      summary: 'Whether people get an email about a sign-in from a new browser (admin role)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
    put: {
      operationId: 'set_sign_in_rules',
      tags: ['auth'],
      summary: 'Turn the email about a new browser on or off (admin role)',
      requestBody: bodyOf({ new_device_mail: { type: 'boolean' } }, ['new_device_mail']),
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_admin/people/{id}/sign-ins': {
    parameters: [ID_PARAM],
    get: {
      operationId: 'person_sign_ins',
      tags: ['auth'],
      summary: 'Sign-ins and refused tries of a person (admin role)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_admin/second-step': {
    get: {
      operationId: 'second_step_policy',
      tags: ['auth'],
      summary: "Roles that need a second step ('*' is everybody; admin role)",
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
    put: {
      operationId: 'set_second_step_policy',
      tags: ['auth'],
      summary: 'Say who needs a second step; without one they can only set it up (admin role)',
      requestBody: bodyOf({ roles: { type: 'array', items: { type: 'string' } } }, ['roles']),
      responses: {
        '200': json({ type: 'object' }),
        ...ERRORS,
        '409': errorResponse('The server has no SECRET_KEY (PL044)'),
      },
    },
  },
  '/_admin/people/{id}/second-step': {
    parameters: [ID_PARAM],
    delete: {
      operationId: 'reset_second_step',
      tags: ['auth'],
      summary: 'Turn it off for somebody who lost their device (admin role, signed in)',
      responses: {
        '204': { description: 'Off' },
        ...ERRORS,
        '409': errorResponse('The account is used in another tenant too (PL029)'),
      },
    },
  },
  '/_admin/people/{id}/link': {
    parameters: [ID_PARAM],
    post: {
      operationId: 'link_person',
      tags: ['auth'],
      summary: 'A new password link; older links stop working',
      responses: {
        '200': json({ type: 'object' }),
        ...ERRORS,
        '409': errorResponse('Deactivated (PL033), or an account elsewhere (PL029)'),
      },
    },
  },
  '/_admin/people/{id}/history': {
    parameters: [ID_PARAM],
    get: {
      operationId: 'person_history',
      tags: ['auth'],
      summary: 'What was changed about a person, by whom and when (admin role)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_admin/integrations': {
    get: {
      operationId: 'list_integrations',
      tags: ['auth'],
      summary: 'Integrations of this tenant with roles, limits and use (admin role)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_admin/integrations/{name}/rotate': {
    parameters: [NAME_PARAM],
    post: {
      operationId: 'rotate_integration',
      tags: ['auth'],
      summary: 'New key for an integration; the secret is returned once (admin role)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/_admin/integrations/{name}': {
    parameters: [NAME_PARAM],
    delete: {
      operationId: 'revoke_integration',
      tags: ['auth'],
      summary: 'Revoke every key of an integration (admin role)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
};

const VIEW_COLUMNS: Json = {
  type: ['array', 'null'],
  description: 'a view (faz-16/03a): columns in order; null = the spec view columns',
  items: {
    type: 'object',
    required: ['field'],
    properties: {
      field: { type: 'string' },
      width: { type: 'integer', minimum: 40, maximum: 800 },
    },
  },
};

const SAVED_FILTER: Json = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    object: { type: 'string' },
    name: { type: 'string', maxLength: 80 },
    query: { type: 'string', description: 'list query without paging, e.g. status=draft' },
    shared: { type: 'boolean' },
    mine: { type: 'boolean', readOnly: true },
    columns: VIEW_COLUMNS,
    density: { type: 'string', enum: ['comfortable', 'compact'] },
    default: { type: 'boolean', readOnly: true, description: "the caller's default list view" },
    dropped: {
      type: 'array',
      readOnly: true,
      items: { type: 'string' },
      description: 'columns the spec no longer has',
    },
  },
};

const filterBody = (required: string[]): Json => ({
  required: true,
  content: {
    'application/json': {
      schema: {
        type: 'object',
        required,
        properties: {
          object: { type: 'string' },
          name: { type: 'string' },
          query: { type: 'string' },
          shared: { type: 'boolean', description: 'needs a role that may create the object' },
          columns: VIEW_COLUMNS,
          density: { type: ['string', 'null'], enum: ['comfortable', 'compact', null] },
        },
      },
    },
  },
});

const SAME_PARAM = {
  name: 'same',
  in: 'query',
  description: 'keep: values that change nothing make no version and no line in the history',
  schema: { type: 'string', enum: ['keep'] },
};
const OLD_NAMES: Json = {
  type: 'object',
  description: 'labels of a step and of options that the app does not have any more',
  properties: {
    transition: { type: 'object', additionalProperties: { type: 'string' } },
    options: { type: 'object', description: 'field → value → label' },
  },
};

const NOTIFICATION: Json = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    app: { type: 'string' },
    object: { type: 'string' },
    record_id: { type: ['string', 'null'], format: 'uuid' },
    title: { type: 'string', description: 'in the first language of the app' },
    words: {
      type: ['object', 'null'],
      description: 'of a title the app gives: says it in the language of who reads it',
      properties: {
        text: { type: 'object', additionalProperties: { type: 'string' } },
        values: { type: 'object', description: 'of the fields named in braces' },
        linked: { type: 'object', additionalProperties: { type: 'string' } },
      },
    },
    link: { type: ['string', 'null'], description: 'app route of the record' },
    created_at: { type: 'string', format: 'date-time' },
    read_at: { type: ['string', 'null'], format: 'date-time' },
  },
};

const STAND_IN: Json = {
  type: 'object',
  properties: {
    user: ref('TimelineUser'),
    from: { type: 'string', format: 'date' },
    to: { type: 'string', format: 'date' },
  },
};
/** A row of a report past its limit (faz-31/07b). */
const WATCH: Json = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    object: { type: 'string' },
    view: { type: 'string', description: 'the report' },
    measure: { type: 'integer', description: 'its place in the measures of the report' },
    keys: { type: 'array', items: { type: ['string', 'null'] }, description: 'one per group' },
    tone: { type: 'string', enum: ['warning', 'danger'] },
    value: { type: 'string', description: 'at the last look, every ten minutes' },
    since: { type: 'string', format: 'date-time' },
    closed_at: { type: ['string', 'null'], format: 'date-time', description: 'null: still open' },
    muted_until: { type: ['string', 'null'], format: 'date-time' },
    muted_by: { oneOf: [ref('TimelineUser'), { type: 'null' }] },
    told: { type: 'boolean', description: 'you are told of it and may silence it' },
  },
};
/** Who stands in for the caller, and for whom they do (faz-24/03c). */
const STAND_INS: Json = {
  type: 'object',
  properties: {
    data: {
      type: 'object',
      properties: {
        mine: { oneOf: [STAND_IN, { type: 'null' }] },
        for: { type: 'array', items: STAND_IN },
      },
    },
  },
};

/** The caller's notifications (D-076). */
const NOTIFICATION_PATHS: Json = {
  '/_notifications': {
    get: {
      operationId: 'list_notifications',
      tags: ['notifications'],
      summary: 'Your notifications, unread first, newest first',
      parameters: [
        { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } },
        { name: 'unread', in: 'query', schema: { type: 'boolean' } },
      ],
      responses: {
        '200': json({
          type: 'object',
          properties: { data: { type: 'array', items: NOTIFICATION } },
        }),
        ...ERRORS,
      },
    },
  },
  '/_search': {
    get: {
      operationId: 'search',
      tags: ['search'],
      summary: 'Search every object you may read (faz-16/02); best title matches first',
      parameters: [
        { name: 'q', in: 'query', required: true, schema: { type: 'string' } },
        {
          name: 'limit',
          in: 'query',
          description: 'Hits per object',
          schema: {
            type: 'integer',
            minimum: 1,
            maximum: SEARCH_LIMIT.max,
            default: SEARCH_LIMIT.default,
          },
        },
      ],
      responses: {
        '200': json({
          type: 'object',
          properties: { data: { type: 'array', items: ref('SearchGroup') } },
        }),
        ...ERRORS,
      },
    },
  },
  '/_calendars': {
    get: {
      operationId: 'list_calendars',
      tags: ['work'],
      summary: 'Your calendar addresses for other programs, without their keys',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
    post: {
      operationId: 'create_calendar',
      tags: ['work'],
      summary: 'Make an address of a calendar view that a calendar program can subscribe to',
      requestBody: bodyOf(
        {
          object: { type: 'string' },
          view: { type: 'string', description: 'a calendar view' },
          query: { type: 'string', description: 'filters, as in the address of the screen' },
        },
        ['object', 'view'],
      ),
      responses: {
        '201': json({ type: 'object' }, 'Made; `path` holds the key and is given only now'),
        ...ERRORS,
        '409': errorResponse('20 at most (PL039)'),
      },
    },
  },
  '/_calendars/{id}': {
    parameters: [ID_PARAM],
    delete: {
      operationId: 'delete_calendar',
      tags: ['work'],
      summary: 'Take a calendar address back',
      responses: { '204': { description: 'Taken back' }, ...ERRORS },
    },
  },
  '/_calendar.ics': {
    get: {
      operationId: 'read_calendar',
      tags: ['work'],
      summary:
        'The calendar of an address as iCalendar (RFC 5545), with the rights its person has now',
      security: [],
      parameters: [{ name: 'key', in: 'query', required: true, schema: { type: 'string' } }],
      responses: {
        '200': {
          description: 'iCalendar',
          content: { 'text/calendar': { schema: { type: 'string' } } },
        },
        '404': { description: 'No such address, or it was taken back' },
        '429': { description: 'Asked for too often' },
      },
    },
  },
  '/_organisation': {
    get: {
      operationId: 'get_organisation',
      tags: ['work'],
      summary: 'Name, address, tax number and contact of the organisation, for prints and emails',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
    patch: {
      operationId: 'save_organisation',
      tags: ['work'],
      summary: 'Change the details given (admin role, signed in; an empty text takes one out)',
      requestBody: bodyOf(
        Object.fromEntries(
          Object.entries(ORGANISATION_TEXTS).map(([k, maxLength]) => [
            k,
            { type: 'string', maxLength },
          ]),
        ),
        [],
      ),
      responses: {
        '200': json({ type: 'object' }),
        ...ERRORS,
        '422': errorResponse('A detail that does not fit (PL041)'),
      },
    },
  },
  '/_organisation/logo': {
    get: {
      operationId: 'get_organisation_logo',
      tags: ['work'],
      summary: 'The logo of the organisation',
      responses: {
        '200': {
          description: 'PNG or JPEG',
          content: { 'image/*': { schema: { type: 'string', format: 'binary' } } },
        },
        ...ERRORS,
        '404': errorResponse('There is none'),
      },
    },
    put: {
      operationId: 'set_organisation_logo',
      tags: ['work'],
      summary: 'Set the logo: a PNG or JPEG of 512 KB at most as the body (admin role, signed in)',
      requestBody: {
        required: true,
        content: { 'image/*': { schema: { type: 'string', format: 'binary' } } },
      },
      responses: {
        '200': json({ type: 'object' }),
        ...ERRORS,
        '422': errorResponse('Not a picture that fits (PL041)'),
      },
    },
    delete: {
      operationId: 'remove_organisation_logo',
      tags: ['work'],
      summary: 'Take the logo out (admin role, signed in)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
  },
  '/{object}/{id}/_send': {
    parameters: [
      { name: 'object', in: 'path', required: true, schema: { type: 'string' } },
      ID_PARAM,
    ],
    post: {
      operationId: 'send_record',
      tags: ['work'],
      summary:
        'Email a print of the record as PDF to somebody outside (signed in, may update the record; only with a mail server)',
      requestBody: bodyOf(
        {
          view: { type: 'string', description: 'a print view with `send`; default: the first' },
          to: { type: 'array', items: { type: 'string', format: 'email' }, maxItems: 5 },
          subject: { type: 'string', maxLength: 200 },
          text: { type: 'string', maxLength: 5000 },
          lang: { type: 'string', enum: ['en', 'tr'] },
          version: { type: 'integer', description: 'the version of the record you saw' },
        },
        ['to', 'subject', 'version'],
      ),
      responses: {
        '202': json({ type: 'object' }, 'On its way; the activity of the record says if it left'),
        ...ERRORS,
        '409': errorResponse('The record changed (DA004)'),
        '422': errorResponse('An address or text that does not fit (PL042)'),
        '429': errorResponse('Too many messages today (PL043)'),
      },
    },
  },
  '/_report_mails': {
    get: {
      operationId: 'list_report_mails',
      tags: ['work'],
      summary: 'Your reports by email (only with a mail server)',
      responses: { '200': json({ type: 'object' }), ...ERRORS },
    },
    post: {
      operationId: 'save_report_mail',
      tags: ['work'],
      summary: 'Get a report by email; the same report and filter again changes it',
      requestBody: bodyOf(
        {
          object: { type: 'string' },
          view: { type: 'string', description: 'a report view' },
          query: { type: 'string', description: 'filters, as in the report address' },
          every: { type: 'string', enum: ['day', 'week', 'month'] },
          skip_empty: { type: 'boolean', description: 'no email when it has no rows' },
          attach: { type: 'boolean', description: 'with the report as a file' },
          format: { type: 'string', enum: ['xlsx', 'pdf'], description: 'which file; else xlsx' },
        },
        ['object', 'view', 'every'],
      ),
      responses: {
        '200': json({ type: 'object' }),
        ...ERRORS,
        '409': errorResponse('20 at most (PL035)'),
      },
    },
  },
  '/_report_mails/{id}': {
    parameters: [ID_PARAM],
    delete: {
      operationId: 'delete_report_mail',
      tags: ['work'],
      summary: 'Stop a report email',
      responses: { '204': { description: 'Stopped' }, ...ERRORS },
    },
  },
  '/_stand_in': {
    get: {
      operationId: 'get_stand_in',
      tags: ['work'],
      summary: 'Who stands in for you, and whom you stand in for',
      responses: { '200': json(STAND_INS), ...ERRORS },
    },
    put: {
      operationId: 'set_stand_in',
      tags: ['work'],
      summary: 'Names who runs transitions for you on some days; one person at a time',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['user', 'from', 'to'],
              properties: {
                user: { type: 'string', description: 'id or email of a member' },
                from: { type: 'string', format: 'date' },
                to: { type: 'string', format: 'date', description: 'the last day' },
              },
            },
          },
        },
      },
      responses: { '200': json(STAND_INS), ...ERRORS },
    },
    delete: {
      operationId: 'end_stand_in',
      tags: ['work'],
      summary: 'You are back: nobody stands in for you',
      responses: { '200': json(STAND_INS), ...ERRORS },
    },
  },
  '/_work': {
    get: {
      operationId: 'my_work',
      tags: ['work'],
      summary: 'What waits for you: open assignments by due date, proposals you may decide',
      responses: {
        '200': json({
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                assignments: {
                  type: 'array',
                  items: {
                    allOf: [
                      ref('Assignment'),
                      {
                        type: 'object',
                        properties: {
                          title: { type: 'string', description: 'title of the record' },
                        },
                      },
                    ],
                  },
                },
                proposals: { type: 'array', items: ref('Proposal') },
                approvals: {
                  type: 'array',
                  description: 'transitions with approvals that wait for you',
                  items: {
                    type: 'object',
                    properties: {
                      object: { type: 'string' },
                      record_id: { type: 'string', format: 'uuid' },
                      title: { type: 'string' },
                      transition: { type: 'string' },
                      for: {
                        type: 'array',
                        items: ref('TimelineUser'),
                        description: 'people you may approve for; absent: for yourself',
                      },
                    },
                  },
                },
                watches: {
                  type: 'array',
                  description: 'numbers past their limit that you are told of',
                  items: WATCH,
                },
                more: { type: 'boolean', description: 'there are more than the 200 of a kind' },
              },
            },
          },
        }),
        ...ERRORS,
      },
    },
  },
  '/_watches': {
    get: {
      operationId: 'list_watches',
      tags: ['work'],
      summary: 'Rows of a report past their limit now, and the last ten that are well again',
      parameters: [
        { name: 'object', in: 'query', required: true, schema: { type: 'string' } },
        { name: 'view', in: 'query', required: true, schema: { type: 'string' } },
      ],
      responses: {
        '200': json({
          type: 'object',
          properties: { data: { type: 'array', items: WATCH } },
        }),
        ...ERRORS,
      },
    },
  },
  '/_watches/{id}/silence': {
    parameters: [ID_PARAM],
    put: {
      operationId: 'silence_watch',
      tags: ['work'],
      summary: 'Nobody is told of it for some hours, unless it gets worse',
      requestBody: bodyOf({ hours: { type: 'integer', minimum: 1, maximum: 720 } }, ['hours']),
      responses: {
        '200': json({ type: 'object', properties: { data: WATCH } }),
        ...ERRORS,
      },
    },
    delete: {
      operationId: 'end_silence',
      tags: ['work'],
      summary: 'Be told of it again',
      responses: {
        '200': json({ type: 'object', properties: { data: WATCH } }),
        ...ERRORS,
      },
    },
  },
  '/_proposals': {
    get: {
      operationId: 'list_proposals',
      tags: ['proposals'],
      summary: 'Proposals on records you may read, newest first (faz-15/05a)',
      parameters: [
        { name: 'object', in: 'query', schema: { type: 'string' } },
        { name: 'id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        {
          name: 'status',
          in: 'query',
          schema: {
            type: 'string',
            enum: ['open', 'approved', 'rejected', 'all'],
            default: 'open',
          },
        },
        { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200 } },
      ],
      responses: {
        '200': json({
          type: 'object',
          properties: { data: { type: 'array', items: ref('Proposal') } },
        }),
        ...ERRORS,
      },
    },
    post: {
      operationId: 'propose',
      tags: ['proposals'],
      summary: 'Propose a change; nothing is written until a person approves it',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['object', 'operation', 'reason'],
              properties: {
                object: { type: 'string' },
                operation: {
                  type: 'string',
                  enum: ['insert', 'update', 'transition', 'comment', 'amend', 'send'],
                },
                id: { type: 'string', format: 'uuid', description: 'the record, except insert' },
                values: { type: 'object', description: 'field values; a comment: {body}' },
                transition: { type: 'string' },
                version: { type: 'integer', description: 'record version (update: required)' },
                reason: { type: 'string', maxLength: 1000 },
              },
            },
          },
        },
      },
      responses: {
        '201': json({ type: 'object', properties: { data: ref('Proposal') } }),
        ...ERRORS,
      },
    },
  },
  '/_proposals/{proposal}': {
    parameters: [PROPOSAL_PARAM],
    get: {
      operationId: 'get_proposal',
      tags: ['proposals'],
      summary: 'One proposal',
      responses: {
        '200': json({ type: 'object', properties: { data: ref('Proposal') } }),
        ...ERRORS,
      },
    },
  },
  '/_proposals/{proposal}/approve': {
    parameters: [PROPOSAL_PARAM],
    post: {
      operationId: 'approve_proposal',
      tags: ['proposals'],
      summary: 'Apply the change as you (your permissions, hooks, version check)',
      description: 'PL026 (409) when the record changed after the proposal.',
      responses: {
        '200': json({ type: 'object', properties: { data: ref('Proposal') } }),
        ...ERRORS,
      },
    },
  },
  '/_proposals/{proposal}/reject': {
    parameters: [PROPOSAL_PARAM],
    post: {
      operationId: 'reject_proposal',
      tags: ['proposals'],
      summary: 'Reject with an optional note; needs the right to make the change',
      requestBody: {
        content: {
          'application/json': {
            schema: { type: 'object', properties: { note: { type: 'string', maxLength: 1000 } } },
          },
        },
      },
      responses: {
        '200': json({ type: 'object', properties: { data: ref('Proposal') } }),
        ...ERRORS,
      },
    },
  },
  '/_live/ticket': {
    post: {
      operationId: 'live_ticket',
      tags: ['notifications'],
      summary: 'A 60-second ticket for /_live?ticket= (faz-16/04b)',
      description:
        'For clients that authenticate with a bearer token. The ticket acts as the token until it expires or the token is revoked; get a new one for each reconnect.',
      responses: {
        '200': json({
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: { ticket: { type: 'string' }, expires_in: { type: 'integer' } },
            },
          },
        }),
        ...ERRORS,
      },
    },
  },
  '/_live': {
    get: {
      operationId: 'live_updates',
      tags: ['notifications'],
      summary: 'Server-Sent Events of changes you may read (faz-15/04a)',
      description:
        'Each `change` event carries {object, id, kind: record|comment|assignment|proposal, action, by}; refetch what you show. With `watch`, `signal` events carry the values themselves: {all?, values: [{signal, key, value, at, age, stale}], gone?: [{signal, key}]}, the first one all there are (`all`; while it says `more`, the next one goes on with them). Comments start with `:` (keep-alive). After a reconnect, refetch everything. With a bearer token, pass `?ticket=` from POST /_live/ticket (EventSource sends no headers); AU013 when it is invalid or expired.',
      parameters: [
        {
          name: 'ticket',
          in: 'query',
          required: false,
          schema: { type: 'string' },
          description: 'Live ticket (faz-16/04b), instead of a token',
        },
        {
          name: 'watch',
          in: 'query',
          required: false,
          schema: { type: 'string' },
          description:
            'Signals to follow, at most 200 entries: `<signal>` for all you may read, `<signal>:<key>:<key>` for some; keys percent-encoded in themselves',
        },
      ],
      responses: {
        '200': {
          description: 'Event stream',
          content: { 'text/event-stream': { schema: { type: 'string' } } },
        },
        ...ERRORS,
      },
    },
  },
  '/_notifications/count': {
    get: {
      operationId: 'count_notifications',
      tags: ['notifications'],
      summary: 'Number of your unread notifications',
      responses: {
        '200': json({
          type: 'object',
          properties: { data: { type: 'object', properties: { unread: { type: 'integer' } } } },
        }),
        ...ERRORS,
      },
    },
  },
  '/_notifications/read-all': {
    post: {
      operationId: 'read_all_notifications',
      tags: ['notifications'],
      summary: 'Mark all your notifications read',
      responses: {
        '200': json({
          type: 'object',
          properties: { data: { type: 'object', properties: { read: { type: 'integer' } } } },
        }),
        ...ERRORS,
      },
    },
  },
  '/_notifications/{id}/read': {
    parameters: [ID_PARAM],
    post: {
      operationId: 'read_notification',
      tags: ['notifications'],
      summary: 'Mark one of your notifications read',
      responses: { '204': { description: 'Marked read' }, ...ERRORS },
    },
  },
};

/** Saved list filters (D-053): yours plus the shared ones of the tenant. */
const REPORT_PATHS: Json = {
  '/_reports/{object}/{view}': {
    get: {
      operationId: 'run_report',
      tags: ['reports'],
      summary: 'A report view of the app, over the rows the caller may read',
      description:
        'Filters like on a list; one on the same field replaces the filter of the view. `format=xlsx` answers with an Excel file, `format=pdf` with a paper, when the host makes them.',
      parameters: [
        ...['object', 'view'].map((name) => ({
          name,
          in: 'path',
          required: true,
          schema: { type: 'string' },
        })),
        { name: 'format', in: 'query', schema: { enum: ['xlsx', 'pdf'] } },
        { name: 'lang', in: 'query', description: 'With format', schema: { enum: ['en', 'tr'] } },
        {
          name: 'paper',
          in: 'query',
          description: 'With format=pdf; default: that of the app',
          schema: { enum: ['A4', 'Letter'] },
        },
      ],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  data: {
                    type: 'object',
                    properties: {
                      groups: { type: 'array', items: { type: 'object' } },
                      measures: { type: 'array', items: { type: 'object' } },
                      filter: { type: 'string', description: 'the filter applied' },
                      rows: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            keys: {
                              type: 'array',
                              description: 'one per group; dates as their first day',
                              items: { type: ['string', 'null'] },
                            },
                            values: {
                              type: 'array',
                              description:
                                'one per measure; decimals as text. A measure with `before` has three: its own, the same days a year before, the change in percent',
                              items: { type: ['number', 'string', 'null'] },
                            },
                          },
                        },
                      },
                      totals: { type: 'array', items: { type: ['number', 'string', 'null'] } },
                      span: {
                        type: 'object',
                        description:
                          'with `running` or `before`: the days counted, from `from` up to, not with, `until`',
                        properties: {
                          field: { type: 'string' },
                          from: { type: 'string', format: 'date' },
                          until: { type: 'string', format: 'date' },
                          to: { type: 'string', format: 'date' },
                        },
                      },
                      truncated: { type: 'boolean', description: 'more groups exist than shown' },
                    },
                  },
                },
              },
            },
            [XLSX_TYPE]: { schema: { type: 'string', format: 'binary' } },
          },
        },
        ...ERRORS,
      },
    },
  },
};

const VIEW_PATHS: Json = {
  '/_views/filters': {
    get: {
      operationId: 'list_saved_filters',
      tags: ['views'],
      summary: 'Your saved filters and the shared ones of an object',
      parameters: [{ name: 'object', in: 'query', required: true, schema: { type: 'string' } }],
      responses: {
        '200': json({
          type: 'object',
          properties: { data: { type: 'array', items: SAVED_FILTER } },
        }),
        ...ERRORS,
      },
    },
    post: {
      operationId: 'create_saved_filter',
      tags: ['views'],
      summary: 'Save a list filter',
      requestBody: filterBody(['object', 'name', 'query']),
      responses: {
        '201': json({ type: 'object', properties: { data: SAVED_FILTER } }, 'Created'),
        '409': errorResponse('Conflict'),
        ...ERRORS,
      },
    },
  },
  '/_views/filters/{id}': {
    parameters: [ID_PARAM],
    patch: {
      operationId: 'update_saved_filter',
      tags: ['views'],
      summary: 'Rename, change or share one of your saved filters',
      requestBody: filterBody([]),
      responses: {
        '200': json({ type: 'object', properties: { data: SAVED_FILTER } }),
        '409': errorResponse('Conflict'),
        ...ERRORS,
      },
    },
    delete: {
      operationId: 'delete_saved_filter',
      tags: ['views'],
      summary: 'Delete one of your saved filters',
      responses: { '204': { description: 'Deleted' }, '401': ERRORS['401'], '404': ERRORS['404'] },
    },
  },
  '/_views/filters/{id}/default': {
    parameters: [ID_PARAM],
    post: {
      operationId: 'set_default_view',
      tags: ['views'],
      summary: 'Make a saved filter (yours or shared) your default list view of its object',
      responses: {
        '200': json({ type: 'object', properties: { data: SAVED_FILTER } }),
        ...ERRORS,
      },
    },
  },
  '/_views/default': {
    delete: {
      operationId: 'clear_default_view',
      tags: ['views'],
      summary: "Back to the spec's list view for an object",
      parameters: [{ name: 'object', in: 'query', required: true, schema: { type: 'string' } }],
      responses: { '204': { description: 'Cleared' }, '401': ERRORS['401'] },
    },
  },
};

/** OpenAPI 3.1 description of the REST API for an app (deterministic). */
const FORM_PARAMS = [
  { name: 'name', in: 'path', required: true, schema: { type: 'string' } },
  {
    name: 'tenant',
    in: 'query',
    description: 'tenant id; needed when the server has several tenants',
    schema: { type: 'string' },
  },
];
/** Forms for people without an account (faz-21/04a). */
const FORM_PATHS: Json = {
  '/_forms/{name}': {
    parameters: FORM_PARAMS,
    get: {
      operationId: 'get_form',
      summary: 'What a public form asks: its texts and fields, and for a link the records on offer',
      security: [],
      responses: {
        '200': json({ type: 'object' }),
        '404': ERRORS['404'],
        '429': errorResponse(
          'A form with a list was asked for too often (AP008, Retry-After header)',
        ),
      },
    },
    post: {
      operationId: 'send_form',
      summary: 'Send a public form: field values as JSON, or with files as multipart/form-data',
      description:
        'With files: one part per file, named after its field, and the values as JSON in the part `_values`. The answer names no record.',
      security: [],
      requestBody: {
        required: true,
        content: {
          'application/json': { schema: { type: 'object' } },
          'multipart/form-data': { schema: { type: 'object' } },
        },
      },
      responses: {
        '201': json({ type: 'object' }, 'Sent'),
        '400': ERRORS['400'],
        '404': ERRORS['404'],
        '413': errorResponse('Too large (AP006)'),
        '422': ERRORS['422'],
        '429': errorResponse('Too many forms from this address (AP008, Retry-After header)'),
      },
    },
  },
};

/** Values that come from outside (D-322). */
const SIGNAL_KEYS: Json = {
  signal: { type: 'string' },
  key: { type: 'string', description: 'The id of a record, or a text of at most 200 characters' },
  value: { type: ['string', 'number', 'boolean'] },
};
const KEY_SILENCE: Json = {
  type: 'object',
  properties: {
    signal: { type: 'string' },
    told: {
      type: 'boolean',
      description:
        'you are told of it and may silence its keys; false with `of`: a record is silenced at `/<object>/{id}/_silence`',
    },
    silenced: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'with `of` the id of the record' },
          muted_until: { type: 'string', format: 'date-time' },
          muted_by: { oneOf: [ref('TimelineUser'), { type: 'null' }] },
        },
      },
    },
  },
};
/** Of an app that has signals (D-357, D-364). */
const KEY_SILENCE_PATHS: Json = {
  '/_silences': {
    get: {
      operationId: 'list_silences',
      tags: ['signals'],
      summary: 'Signals that have alerts, and the keys and records nobody is told of now',
      responses: {
        '200': json({
          type: 'object',
          properties: { data: { type: 'array', items: KEY_SILENCE } },
        }),
        ...ERRORS,
      },
    },
  },
  '/_silences/{signal}': {
    parameters: [{ name: 'signal', in: 'path', required: true, schema: { type: 'string' } }],
    put: {
      operationId: 'set_silences',
      tags: ['signals'],
      summary: 'Nobody is told of these keys for some hours (a signed-in person who is told)',
      requestBody: bodyOf(
        {
          keys: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200 },
          hours: {
            type: ['integer', 'null'],
            minimum: 1,
            maximum: 720,
            description: 'null: be told again; what still lasts is told then',
          },
        },
        ['keys', 'hours'],
      ),
      responses: {
        '200': json({ type: 'object', properties: { data: KEY_SILENCE } }),
        ...ERRORS,
      },
    },
  },
};
const SIGNAL_PATHS: Json = {
  '/_signals': {
    post: {
      operationId: 'send_signals',
      tags: ['signals'],
      summary: 'Send values of signals, up to 1000 at once',
      description:
        'Every value is checked by itself: `errors` names those that were refused (DA023, target `values[3].key`), the others count. 422 when none was good. `at` (default: now) is when it was so; an older one never replaces a newer one. Nothing is written to a table.',
      requestBody: {
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['values'],
              properties: {
                values: {
                  type: 'array',
                  maxItems: 1000,
                  items: {
                    type: 'object',
                    required: ['signal', 'key', 'value'],
                    properties: { ...SIGNAL_KEYS, at: { type: 'string', format: 'date-time' } },
                  },
                },
              },
            },
          },
        },
      },
      responses: {
        '200': json({
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                taken: { type: 'integer' },
                older: { type: 'integer', description: 'Left out: a newer one is there' },
              },
            },
            errors: { type: 'array', items: ref('Error') },
          },
        }),
        ...ERRORS,
      },
    },
    get: {
      operationId: 'read_signals',
      tags: ['signals'],
      summary: 'The newest value of each key you may read',
      parameters: [
        {
          name: 'signal',
          in: 'query',
          schema: { type: 'string' },
          description: 'Only these, with commas between',
        },
        {
          name: 'key',
          in: 'query',
          schema: { type: 'array', items: { type: 'string' } },
          description: 'Only these keys: key=a&key=b',
        },
      ],
      responses: {
        '200': json({
          type: 'object',
          properties: {
            data: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  ...SIGNAL_KEYS,
                  at: { type: 'string', format: 'date-time' },
                  age: { type: 'integer', description: 'Milliseconds, by the clock of the server' },
                  stale: { type: 'boolean', description: "Older than the signal's stale_after" },
                },
              },
            },
          },
        }),
        ...ERRORS,
      },
    },
  },
};

export function toOpenApi(model: SpecModel): Json {
  const objects = [...model.objects].sort((a, b) => a.name.localeCompare(b.name));
  const schemas: Json = {
    Errors: {
      type: 'object',
      required: ['errors'],
      properties: {
        errors: {
          type: 'array',
          items: {
            type: 'object',
            required: ['target', 'code', 'message'],
            properties: {
              target: { type: 'string', description: 'object.field, parameter or token' },
              code: { type: 'string', description: 'e.g. DV001; see specdesk explain' },
              message: { type: 'string' },
              hint: { type: 'string' },
              text: {
                type: 'string',
                description:
                  'the same for a person, in their language (their choice, else Accept-Language)',
              },
            },
          },
        },
      },
    },
    Session: {
      type: 'object',
      properties: {
        token: { type: 'string' },
        expires_at: { type: 'string', format: 'date-time' },
        user: { type: 'object' },
        tenant: { type: 'object' },
        roles: { type: 'array', items: { type: 'string' } },
      },
    },
    ImportResult: {
      type: 'object',
      properties: {
        ok: { type: 'boolean' },
        dryRun: { type: 'boolean' },
        rows: { type: 'integer' },
        inserted: { type: 'integer' },
        updated: { type: 'integer' },
        unchanged: { type: 'integer', description: 'found, and already as the file says' },
        columns: { type: 'array', items: { type: 'object' }, description: 'header and its field' },
        unmatched: {
          type: 'array',
          description: 'texts that are no option of a select field, for `values`',
          items: {
            type: 'object',
            properties: { field: { type: 'string' }, value: { type: 'string' } },
          },
        },
        issues: {
          type: 'array',
          items: { type: 'object' },
          description: 'line, target (field), code, message, and text: the same in words',
        },
        id: { type: 'string', description: 'the entry in the list of imports' },
        text: { type: 'string', description: 'the same in words' },
      },
    },
    TransitionOption: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        label: { type: 'object', additionalProperties: { type: 'string' } },
        to: { type: 'string' },
        allowed: { type: 'boolean' },
        blockers: {
          type: 'array',
          description:
            'why it cannot run now: DV015 state, PE001 role, DV016 condition, DV017 field, DV027 others',
          items: {
            type: 'object',
            properties: {
              code: { type: 'string' },
              target: { type: 'string' },
              message: { type: 'string' },
            },
          },
        },
        for: {
          type: 'array',
          items: ref('TimelineUser'),
          description: 'people you stand in for who could run it when you cannot',
        },
        approvals: {
          type: 'object',
          description: 'when it needs approvals: who gave theirs since the last change',
          properties: {
            need: { type: 'integer' },
            have: { type: 'integer' },
            missing: {
              type: 'array',
              items: { type: 'string' },
              description: 'roles still needed',
            },
            mine: { type: 'boolean', description: 'the caller has approved' },
            given: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  user: ref('TimelineUser'),
                  at: { type: 'string', format: 'date-time' },
                },
              },
            },
          },
        },
      },
    },
    TimelineEvent: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        at: { type: 'string', format: 'date-time' },
        kind: {
          enum: [
            'create',
            'update',
            'delete',
            'restore',
            'transition',
            'amend',
            'approval',
            'erase',
            'comment',
            'assigned',
            'assignment_done',
            'sent',
            'unassigned',
            'proposed',
            'proposal_approved',
            'proposal_rejected',
          ],
        },
        record_id: { type: 'string', format: 'uuid' },
        user: { oneOf: [ref('TimelineUser'), { type: 'null' }] },
        transition: { type: 'string' },
        names: OLD_NAMES,
        behalf_of: { allOf: [ref('TimelineUser')], description: 'who the user stood in for' },
        import: { type: 'string', description: 'file of the import that did it or was taken back' },
        changes: {
          type: 'object',
          description: `field → [old, new]; hidden fields left out; ${LINES_TOLD}`,
          additionalProperties: { type: 'array', minItems: 2, maxItems: 3 },
        },
        body: { type: 'string', description: 'comment text' },
        assignee: { oneOf: [ref('TimelineUser'), { type: 'null' }] },
        due_date: { type: ['string', 'null'], format: 'date' },
        proposal: {
          type: 'object',
          description: 'proposal kinds: {id, operation, status, values, reason, note}',
        },
      },
    },
    TimelineUser: {
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        email: { type: 'string' },
        name: { type: ['string', 'null'] },
      },
    },
    SearchGroup: {
      type: 'object',
      required: ['object', 'total', 'hits'],
      properties: {
        object: { type: 'string' },
        total: { type: 'integer' },
        hits: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'title', 'record_name'],
            properties: {
              id: { type: 'string', format: 'uuid' },
              title: { type: 'string' },
              record_name: { type: 'string' },
              match: {
                type: 'object',
                properties: { field: { type: 'string' }, text: { type: 'string' } },
              },
            },
          },
        },
      },
    },
    Proposal: {
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        object: { type: 'string' },
        record_id: { type: ['string', 'null'], format: 'uuid' },
        operation: { type: 'string', enum: ['insert', 'update', 'transition', 'comment', 'amend'] },
        transition: { type: ['string', 'null'] },
        base_version: { type: ['integer', 'null'] },
        values: { type: 'object' },
        reason: { type: 'string' },
        proposed_by: { oneOf: [ref('TimelineUser'), { type: 'null' }] },
        status: { type: 'string', enum: ['open', 'approved', 'rejected'] },
        decided_by: { oneOf: [ref('TimelineUser'), { type: 'null' }] },
        decided_at: { type: ['string', 'null'], format: 'date-time' },
        note: { type: ['string', 'null'] },
        result_id: {
          type: ['string', 'null'],
          format: 'uuid',
          description: 'record or comment made',
        },
        created_at: { type: 'string', format: 'date-time' },
      },
    },
    Assignment: {
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        object: { type: 'string' },
        record_id: { type: 'string', format: 'uuid' },
        user: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            email: { type: 'string' },
            name: { type: ['string', 'null'] },
          },
        },
        assigned_by: { type: ['string', 'null'], format: 'uuid' },
        due_date: { type: ['string', 'null'], format: 'date' },
        created_at: { type: 'string', format: 'date-time' },
        done_at: { type: ['string', 'null'], format: 'date-time' },
        mine: { type: 'boolean', description: 'assigned to the caller' },
      },
    },
    Comment: {
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        object: { type: 'string' },
        record_id: { type: 'string', format: 'uuid' },
        author: {
          type: ['object', 'null'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            email: { type: 'string' },
            name: { type: ['string', 'null'] },
          },
        },
        body: { type: 'string' },
        mentions: { type: 'array', items: { type: 'string' }, description: 'emails' },
        created_at: { type: 'string', format: 'date-time' },
        edited_at: { type: ['string', 'null'], format: 'date-time' },
        mine: { type: 'boolean', description: 'written by the caller' },
      },
    },
    AuditEntry: {
      type: 'object',
      properties: {
        names: OLD_NAMES,
        id: { type: 'string', format: 'uuid' },
        at: { type: 'string', format: 'date-time' },
        user_id: { type: ['string', 'null'], format: 'uuid' },
        action: {
          type: 'string',
          enum: [
            'insert',
            'update',
            'delete',
            'restore',
            'transition',
            'amend',
            'approval',
            'erase',
          ],
        },
        transition: { type: 'string', description: "workflow transition (action 'transition')" },
        changes: {
          type: 'object',
          description: `field → [old, new]; ${LINES_TOLD}`,
          additionalProperties: { type: 'array', minItems: 2, maxItems: 3 },
        },
      },
    },
  };
  for (const o of objects) for (const [k, v] of objectSchemas(o)) schemas[k] = v;
  const paths: Json = {
    '/_spec': {
      get: {
        operationId: 'get_spec',
        summary: 'The canonical app spec',
        responses: { '200': json({ type: 'object' }), '401': ERRORS['401'] },
      },
    },
    '/_health': {
      get: {
        operationId: 'health',
        summary: 'Whether the server and its database answer (public)',
        security: [],
        responses: {
          '200': json({
            type: 'object',
            properties: {
              status: { enum: ['ok', 'limited', 'down'] },
              app: { type: 'string' },
              version: { type: 'string' },
              objects: { type: 'integer' },
              database: { enum: ['no room'], description: 'Why it is limited: reads work' },
              files: { enum: ['no room', 'not writable'] },
            },
          }),
          '503': { description: 'The database does not answer' },
        },
      },
    },
    '/_brand': {
      get: {
        operationId: 'get_brand',
        summary: 'App name and theme for the login page (public)',
        security: [],
        responses: {
          '200': json({
            type: 'object',
            properties: {
              data: {
                type: 'object',
                properties: {
                  label: { type: 'object' },
                  theme: { type: 'object' },
                  sso: { type: 'object', properties: { name: { type: 'string' } } },
                  password: { type: 'boolean', description: 'false: password sign-in is off' },
                },
              },
            },
          }),
        },
      },
    },
    '/openapi.json': {
      get: {
        operationId: 'get_openapi',
        summary: 'This document',
        responses: { '200': json({ type: 'object' }), '401': ERRORS['401'] },
      },
    },
  };
  Object.assign(paths, AUTH_PATHS, VIEW_PATHS, NOTIFICATION_PATHS);
  if (model.app.forms) Object.assign(paths, FORM_PATHS);
  if (model.app.signals) Object.assign(paths, SIGNAL_PATHS);
  if (model.app.signals?.length) Object.assign(paths, KEY_SILENCE_PATHS);
  const named = (type: string, object?: string) =>
    (model.views ?? [])
      .filter((v) => v.type === type && (object === undefined || v.object === object))
      .map((v) => v.name);
  if (named('report').length) Object.assign(paths, REPORT_PATHS);
  /** Objects with a label of its own size, which a label printer takes. */
  const rolls = new Set(
    model.views?.flatMap((v) => (v.type === 'print' && v.paper ? [v.object] : [])),
  );
  for (const o of objects) {
    const alerts = !!model.app.signals?.some((x) => x.of === o.name && x.alerts);
    const own = objectPaths(o, named('print', o.name), rolls.has(o.name), alerts);
    for (const [k, v] of own) paths[k] = v;
  }
  return {
    openapi: '3.1.0',
    info: {
      title: model.app.label['en'] ?? model.app.name,
      version: '0',
      ...(model.app.description ? { description: model.app.description } : {}),
    },
    servers: [{ url: API_PREFIX }],
    security: [{ bearer: [] }, { session: [] }],
    tags: [
      { name: 'auth', description: 'Sign in, sessions and API keys' },
      ...objects.map((o) => ({ name: o.name, description: o.label['en'] ?? o.name })),
    ],
    paths,
    components: {
      schemas,
      securitySchemes: {
        bearer: { type: 'http', scheme: 'bearer', description: 'API key (sdk_…) or session token' },
        session: { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE },
      },
      responses: {
        BadRequest: errorResponse('Invalid request'),
        Unauthorized: errorResponse('Missing or invalid token'),
        Forbidden: errorResponse('No role allows this'),
        NotFound: errorResponse('Not found'),
        Unprocessable: errorResponse('Invalid values or query; every problem is listed'),
      },
    },
  };
}
