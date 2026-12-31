// SPDX-License-Identifier: AGPL-3.0-or-later
/** The API around one record: its timeline, comments, assignments, steps, repeats and silences. */
import { type ObjectDef, REPEAT_EVERY } from '@specdesk/spec';
import {
  type Json,
  ERRORS,
  ID_PARAM,
  IF_MATCH,
  bodyOf,
  dataOf,
  errorResponse,
  json,
  ref,
} from './openapi-parts.js';

/** Activity timeline routes (faz-15/03a). */
export function timelinePaths(o: ObjectDef, label: string, tag: string[]): [string, Json][] {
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
export function assignmentPaths(o: ObjectDef, label: string, tag: string[]): [string, Json][] {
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

/** The rhythm of a record (faz-23/03), on objects with `repeat: true`. */
export function repeatPaths(o: ObjectDef, label: string, tag: string[]): [string, Json][] {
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
export function silencePaths(o: ObjectDef, label: string, tag: string[]): [string, Json][] {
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
export function commentPaths(o: ObjectDef, label: string, tag: string[]): [string, Json][] {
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
export function workflowPaths(
  o: ObjectDef,
  name: string,
  label: string,
  tag: string[],
): [string, Json][] {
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
