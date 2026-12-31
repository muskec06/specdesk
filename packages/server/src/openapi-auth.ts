// SPDX-License-Identifier: AGPL-3.0-or-later
/** The API for signing in, keys, people and the organisation. */
import {
  type Json,
  bodyOf,
  dataOf,
  errorResponse,
  ERRORS,
  ID_PARAM,
  json,
} from './openapi-parts.js';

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

const NAME_PARAM: Json = {
  name: 'name',
  in: 'path',
  required: true,
  schema: { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,39}$' },
};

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

export const AUTH_PATHS: Json = {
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
