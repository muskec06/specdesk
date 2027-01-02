// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  DataError,
  HookError,
  HookFailure,
  PlatformError,
  AskFault,
  RouteFault,
  RouteLate,
  VALIDATION_CODES,
  ValidationError,
  faultOf,
  maybeKept,
  type QueryIssue,
} from '@specdesk/core';

/** One error in a response body: `{ errors: [ApiIssue] }` (D-032). */
export interface ApiIssue {
  target: string;
  code: string;
  message: string;
  hint?: string;
  /** The same in words for a person, in their language (faz-39/02a); `message` is for programs. */
  text?: string;
}

/** Words for an issue in a language; undefined when there are none. */
export type IssueWords = (issue: ApiIssue, lang: string) => string | undefined;

export const API_CODES = {
  AU001: { status: 401, title: 'not signed in', hint: 'send Authorization: Bearer <token>' },
  AU002: {
    status: 401,
    title: 'wrong email or password',
    hint: 'check both; ask an admin for a new password link',
  },
  AU003: { status: 422, title: 'tenant required', hint: 'pass tenant: <id>' },
  AU004: { status: 429, title: 'too many attempts', hint: 'wait and try again later' },
  AU005: {
    status: 403,
    title: 'roles beyond this token',
    hint: 'a key may only get roles the current token has',
  },
  AU006: { status: 403, title: 'admin only', hint: 'sign in as a user with the admin role' },
  AU007: {
    status: 429,
    title: 'rate limit of the key',
    hint: 'wait retry-after seconds; an admin can raise the key limit',
  },
  AU008: {
    status: 403,
    title: 'password sign-in is off',
    hint: 'sign in with the identity provider (PASSWORD_LOGIN=false)',
  },
  AU009: {
    status: 401,
    title: 'provider sign-in failed',
    hint: 'try again; the server log names the failed check',
  },
  AU010: {
    status: 403,
    title: 'no account for this identity',
    hint: 'an admin adds the user, or sets OIDC_AUTO_CREATE to a role',
  },
  AU011: {
    status: 403,
    title: 'cross-site request with the session cookie',
    hint: 'call the API from the app itself, or send the token as Authorization: Bearer',
  },
  AU012: {
    status: 403,
    title: 'agent keys only read',
    hint: 'send the change as a proposal: POST /api/v1/_proposals with a reason',
  },
  AU013: {
    status: 401,
    title: 'live ticket invalid or expired',
    hint: 'get a new one with POST /api/v1/_live/ticket; it lasts 60 seconds',
  },
  AU014: {
    status: 403,
    title: 'only for a signed-in person',
    hint: 'sign in to the app; an API key may read the list but not change it',
  },
  AU015: {
    status: 401,
    title: 'a code is needed too',
    hint: 'send code: six digits of the authenticator app, or a recovery code',
  },
  AU016: {
    status: 401,
    title: 'the code does not work',
    hint: 'a code works once and for a minute; check the clock of the phone, or use a recovery code',
  },
  AU017: {
    status: 403,
    title: 'set up the second step first',
    hint: 'the organisation asks for it: POST /_auth/second-step, then /_auth/second-step/confirm',
  },
  AU018: {
    status: 403,
    title: 'confirm that it is you',
    hint: 'POST /_auth/confirm with your password (and code), then send this again',
  },
  AP001: { status: 400, title: 'invalid request body', hint: 'send a JSON object' },
  AP002: {
    status: 428,
    title: 'version required',
    hint: 'send the record version in the body or an If-Match header',
  },
  AP003: { status: 404, title: 'no such route', hint: 'see GET /api/v1/_spec for objects' },
  AP004: {
    status: 429,
    title: 'too many writes',
    hint: 'the demo limits writes per address; wait a minute',
  },
  AP005: {
    status: 403,
    title: 'off in demo mode',
    hint: 'API keys, the studio and outgoing email are off in a demo; run your own server for them',
  },
  AP006: { status: 413, title: 'upload too large', hint: 'send a smaller file' },
  AP007: {
    status: 422,
    title: 'form not accepted',
    hint: 'the server log says why; a visitor is told only about the fields asked',
  },
  AP009: {
    status: 429,
    title: 'answers wait to be read',
    hint: 'read the answers under way first, or ask for less at once (limit=)',
  },
  AP010: {
    status: 400,
    title: 'no such parameter',
    hint: 'GET /api/v1/openapi.json says what the route takes',
  },
  AP011: {
    status: 501,
    title: 'route without its function',
    hint: 'a preview runs no code of the app; the server itself loads hooks/_routes.ts',
  },
  AP008: { status: 429, title: 'too many forms sent', hint: 'wait as long as Retry-After says' },
  ST001: {
    status: 400,
    title: 'not a studio file',
    hint: 'app.yaml, objects/<name>.yaml or views/<name>.yaml',
  },
  ST002: {
    status: 409,
    title: 'file changed since it was read',
    hint: 'read the file again (its tag changed) and redo the edit',
  },
  ST003: {
    status: 403,
    title: 'studio role required',
    hint: 'sign in as a user with the studio role',
  },
  ST004: { status: 404, title: 'no such spec file', hint: 'GET /api/v1/_studio/files lists them' },
  ST005: {
    status: 403,
    title: 'preview is read-only',
    hint: 'save the file and use the app itself',
  },
  ST006: {
    status: 404,
    title: 'no such preview',
    hint: 'start it again: POST /api/v1/_studio/sandbox',
  },
  AP500: { status: 500, title: 'internal error', hint: 'the server log has details' },
  AP501: {
    status: 500,
    title: 'hook failed',
    hint: 'fix the hook named in the message; the write was rolled back',
  },
  AP502: {
    status: 502,
    title: 'another server did not answer as it should',
    hint: 'nothing was saved; send it again in a moment; the server log says more',
  },
  AP503: {
    status: 503,
    title: 'the database does not answer',
    hint: 'send it again in a moment; GET /api/v1/_health tells when it is back',
  },
  AP504: {
    status: 504,
    title: 'it took too long',
    hint: 'ask for less: filter, a shorter period, fewer columns; QUERY_TIMEOUT sets the limit',
  },
  AP507: {
    status: 507,
    title: 'no room left on a disk',
    hint: 'nothing was saved; whoever runs the server makes room (GET /api/v1/_health says where)',
  },
} as const;
export type ApiCode = keyof typeof API_CODES;

/** An error raised by the HTTP layer itself. */
export class ApiError extends Error {
  constructor(
    readonly target: string,
    readonly code: ApiCode,
    readonly detail: string,
    /** In place of the hint of the code. */
    readonly hint?: string,
  ) {
    super(`${target} ${code} ${detail}`);
    this.name = 'ApiError';
  }
}

/** Query issues reported together (422). */
export class QueryError extends Error {
  constructor(readonly issues: QueryIssue[]) {
    super(issues.map((i) => `${i.target} ${i.code} ${i.message}`).join('\n'));
    this.name = 'QueryError';
  }
}

/** What is wrong with a public form, each issue on the field's bare name (faz-21/04a). */
export class FormError extends Error {
  constructor(readonly issues: ApiIssue[]) {
    super(issues.map((i) => `${i.target} ${i.code} ${i.message}`).join('\n'));
    this.name = 'FormError';
  }
}

const DATA_STATUS: Record<string, number> = {
  DA001: 404,
  DA003: 404,
  DA004: 409,
  DA005: 400,
  DA006: 404,
  DA007: 404,
  DA014: 409,
  DA018: 409,
  DA019: 409,
  DA020: 409,
  DA021: 409,
  DA025: 409,
  PE001: 403,
  PE002: 403,
  PE003: 403,
  PE004: 403,
};

const PLATFORM_STATUS: Record<string, number> = {
  PL002: 409,
  PL006: 404,
  PL007: 403,
  PL012: 404,
  PL013: 409,
  PL015: 404,
  PL016: 403,
  PL018: 404,
  PL020: 404,
  PL021: 409,
  PL022: 403,
  PL024: 404,
  PL025: 409,
  PL026: 409,
  PL027: 404,
  PL029: 409,
  PL030: 409,
  PL031: 403,
  PL032: 410,
  PL033: 409,
  PL035: 409,
  PL036: 404,
  PL039: 409,
  PL040: 404,
  PL037: 422,
  PL041: 422,
  PL042: 422,
  PL043: 429,
  PL044: 409,
  PL045: 409,
  PL046: 409,
  PL050: 409,
  PL051: 422,
  PL052: 404,
  PL047: 409,
  PL048: 404,
  PL049: 409,
};

/** HTTP status and body for any error thrown while handling a request. */
export function toHttp(e: unknown): { status: number; errors: ApiIssue[] } {
  // First of all: a hook or an import can meet them too, and has nothing to do with them.
  const fault = faultOf(e);
  if (fault === 'connection')
    return toHttp(
      new ApiError(
        'server',
        'AP503',
        maybeKept(e)
          ? 'the database went away before it confirmed this: look whether it is there'
          : 'the database does not answer; nothing was saved',
      ),
    );
  if (fault === 'room')
    return toHttp(new ApiError('server', 'AP507', 'no room left on the server; nothing was saved'));
  if (fault === 'time')
    return toHttp(
      new ApiError(
        'server',
        'AP504',
        'the database needed too long and was stopped; nothing was saved',
      ),
    );
  if (e instanceof ValidationError) {
    return {
      status: 422,
      errors: e.issues.map((i) => ({ ...i, hint: VALIDATION_CODES[i.code].hint })),
    };
  }
  if (e instanceof QueryError || e instanceof FormError) return { status: 422, errors: e.issues };
  if (e instanceof HookFailure)
    return { status: 422, errors: [{ target: e.target, code: e.code, message: e.detail }] };
  // The hook's own message can name tables or paths: it goes to the log, not to the client.
  if (e instanceof HookError)
    return {
      status: 500,
      errors: [
        {
          target: e.object,
          code: 'AP501',
          message: `hook ${e.hook} (${e.object} ${e.event}) failed`,
          hint: API_CODES.AP501.hint,
        },
      ],
    };
  if (e instanceof AskFault) return toHttp(new ApiError('server', 'AP502', e.said));
  if (e instanceof RouteLate)
    return toHttp(
      new ApiError(
        e.route,
        'AP504',
        `${e.route} took longer than ${e.ms / 1000} s and was stopped; nothing was saved`,
        'ask for less; timeout: of the route in app.yaml sets the limit',
      ),
    );
  if (e instanceof RouteFault)
    return {
      status: 500,
      errors: [
        {
          target: e.route,
          code: 'AP501',
          message: `route ${e.route} failed`,
          hint: 'the server log says why; nothing was saved',
        },
      ],
    };
  if (e instanceof DataError) {
    return {
      status: DATA_STATUS[e.code] ?? 422,
      errors: [{ target: e.target, code: e.code, message: e.detail, hint: e.hint }],
    };
  }
  if (e instanceof PlatformError) {
    return {
      status: PLATFORM_STATUS[e.code] ?? 422,
      errors: [{ target: e.target, code: e.code, message: e.detail }],
    };
  }
  if (e instanceof ApiError) {
    const c = API_CODES[e.code];
    return {
      status: c.status,
      errors: [{ target: e.target, code: e.code, message: e.detail, hint: e.hint ?? c.hint }],
    };
  }
  const fst = e as { code?: string; statusCode?: number; message?: string };
  if (fst.code === 'FST_ERR_CTP_BODY_TOO_LARGE')
    return toHttp(new ApiError('body', 'AP006', 'the request is too large'));
  if (
    typeof fst.code === 'string' &&
    fst.code.startsWith('FST_') &&
    (fst.statusCode ?? 500) < 500
  ) {
    return {
      status: 400,
      errors: [
        {
          target: 'body',
          code: 'AP001',
          message: fst.message ?? 'invalid request',
          hint: API_CODES.AP001.hint,
        },
      ],
    };
  }
  return {
    status: 500,
    errors: [
      { target: 'server', code: 'AP500', message: 'internal error', hint: API_CODES.AP500.hint },
    ],
  };
}
