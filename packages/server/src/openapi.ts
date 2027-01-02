// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SpecModel } from '@specdesk/spec';
import { API_PREFIX, SESSION_COOKIE } from './constants.js';
import { AUTH_PATHS } from './openapi-auth.js';
import { routePaths } from './openapi-routes.js';
import { objectPaths, objectSchemas } from './openapi-objects.js';
import { type Json, ERRORS, errorResponse, json, ref } from './openapi-parts.js';
import {
  FORM_PATHS,
  KEY_SILENCE_PATHS,
  NOTIFICATION_PATHS,
  REPORT_PATHS,
  SIGNAL_PATHS,
  VIEW_PATHS,
} from './openapi-platform.js';

/** What the history says of a table. */
const LINES_TOLD =
  'table fields → [old row count, new row count, rows]: of each row that changed {n, was, is}, `was` alone when it went and `is` alone when it came; {more} at the end when there were too many';

const OLD_NAMES: Json = {
  type: 'object',
  description: 'labels of a step and of options that the app does not have any more',
  properties: {
    transition: { type: 'object', additionalProperties: { type: 'string' } },
    options: { type: 'object', description: 'field → value → label' },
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
  for (const o of objects) for (const [k, v] of objectSchemas(o, objects)) schemas[k] = v;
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
  if (model.app.routes?.length) Object.assign(paths, routePaths(model.app.routes));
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
      ...(model.app.routes?.length
        ? [{ name: 'app', description: 'Routes of the app itself' }]
        : []),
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
