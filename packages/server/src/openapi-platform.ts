// SPDX-License-Identifier: AGPL-3.0-or-later
/** The API that is the same in every app: notices, watches, reports, saved views, forms, live values. */
import { ORGANISATION_TEXTS, SEARCH_LIMIT } from '@specdesk/core';
import { XLSX_TYPE } from './constants.js';
import {
  type Json,
  ERRORS,
  ID_PARAM,
  PROPOSAL_PARAM,
  bodyOf,
  errorResponse,
  json,
  ref,
} from './openapi-parts.js';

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
    fits: {
      type: 'string',
      readOnly: true,
      description: 'the query to ask when the spec no longer has all that `query` names',
    },
    gone: {
      type: 'array',
      readOnly: true,
      items: { type: 'string' },
      description: 'conditions the spec no longer has, e.g. state=open',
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

export const SAME_PARAM = {
  name: 'same',
  in: 'query',
  description: 'keep: values that change nothing make no version and no line in the history',
  schema: { type: 'string', enum: ['keep'] },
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
export const NOTIFICATION_PATHS: Json = {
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
  '/_report_mails/{id}/_send': {
    parameters: [ID_PARAM],
    post: {
      operationId: 'send_report_mail',
      tags: ['work'],
      summary: 'Send yourself one of them now; `problem` says why it could not be made',
      responses: {
        '200': json({ type: 'object', properties: { problem: { type: 'string' } } }),
        ...ERRORS,
      },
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
                      version: { type: 'integer', description: 'the version to approve' },
                      others: {
                        type: 'array',
                        items: { type: 'string' },
                        description: 'other transitions you may run on it now',
                      },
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
export const REPORT_PATHS: Json = {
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

export const VIEW_PATHS: Json = {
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
export const FORM_PATHS: Json = {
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
export const KEY_SILENCE_PATHS: Json = {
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

export const SIGNAL_PATHS: Json = {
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
