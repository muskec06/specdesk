// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Asking who sits there once more (faz-26/05b, D-273). What gives somebody access to the
 * organisation (accounts, links, roles, keys, the rules of signing in) needs a session that began,
 * or was confirmed with the password, a few minutes ago: a screen left open is not enough.
 */
import type { Platform, SecondStep, Sessions } from '@specdesk/core';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { askPassword, body, signedIn, type LoginLimiter } from './auth.js';
import { ApiError } from './errors.js';
import { takeSecondStep, wrongCode } from './second-step.js';

export const CONFIRM_MINUTES = 10;

const CONFIRMED = new Set([
  'POST /_admin/people',
  'PATCH /_admin/people/:id',
  'POST /_admin/people/:id/link',
  'DELETE /_admin/people/:id/second-step',
  'PUT /_admin/second-step',
  'PUT /_admin/sign-in',
  'POST /_admin/integrations/:name/rotate',
  'POST /_auth/keys',
]);

/** Refuses the routes above for a session that is neither fresh nor confirmed. */
export async function needConfirmed(
  req: FastifyRequest,
  route: string,
  sessions: Sessions,
): Promise<void> {
  if (req.auth.kind !== 'session' || !CONFIRMED.has(`${req.method} ${route}`)) return;
  if (!(await sessions.isFresh(req.auth.tokenId, CONFIRM_MINUTES)))
    throw new ApiError('session', 'AU018', 'confirm with your password that it is you');
}

export interface ConfirmDeps {
  platform: Platform;
  sessions: Sessions;
  secondStep: SecondStep | undefined;
  limiter: LoginLimiter;
  passwordLogin: boolean;
}

export function createConfirm(d: ConfirmDeps) {
  /** What the person can be asked for. */
  const asks = async (userId: string) => ({
    password: d.passwordLogin && (await d.sessions.hasPassword(userId)),
    code: d.secondStep !== undefined && (await d.secondStep.state(userId)).on,
  });
  return {
    asks,
    /** Throws unless the body has the password, and the code of a second step. */
    async check(req: FastifyRequest, reply: FastifyReply): Promise<void> {
      const userId = req.ctx.userId!;
      const need = await asks(userId);
      if (need.password) await askPassword(d.platform, d.limiter, req, reply);
      else if (!(await d.sessions.isFresh(req.auth.tokenId, CONFIRM_MINUTES)))
        // Whoever comes through a provider has no password here.
        throw new ApiError(
          'session',
          'AP001',
          `sign out and in again, then go on within ${CONFIRM_MINUTES} minutes`,
        );
      if (!need.code) return;
      const code = body(req)['code'];
      if (typeof code !== 'string' || !code.trim())
        throw new ApiError('code', 'AP001', 'the code of the second step is needed');
      await wrongCode(() => takeSecondStep(d.secondStep!, d.limiter, userId, code, reply));
    },
  };
}
export type Confirm = ReturnType<typeof createConfirm>;

export function confirmRoutes(api: FastifyInstance, confirm: Confirm, sessions: Sessions): void {
  const me = (req: FastifyRequest) => signedIn(req, 'confirm', 'a session');
  api.get('/_auth/confirm', async (req) => {
    me(req);
    return { data: await confirm.asks(req.ctx.userId!) };
  });
  api.post('/_auth/confirm', async (req, reply) => {
    me(req);
    await confirm.check(req, reply);
    await sessions.confirm(req.auth.tokenId);
    return reply.code(204).send();
  });
}
