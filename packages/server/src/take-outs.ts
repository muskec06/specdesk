// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Everything of the organisation in one file (faz-26/05b, D-272): for a signed-in admin, never for
 * an API key. The password (and the code of a second step) is asked again before the file is given.
 */
import {
  ADMIN_ROLE,
  type Platform,
  type SecondStep,
  type Sessions,
  type TakeOuts,
} from '@specdesk/core';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { askPassword, body, signedIn, type LoginLimiter } from './auth.js';
import { ApiError } from './errors.js';
import { takeSecondStep, wrongCode } from './second-step.js';

/** Without a password here, the sign-in with the provider must be this fresh. */
const FRESH_MINUTES = 10;

export interface TakeOutDeps {
  takeOuts: TakeOuts;
  platform: Platform;
  sessions: Sessions;
  secondStep: SecondStep | undefined;
  limiter: LoginLimiter;
  passwordLogin: boolean;
  /** For the name of the file. */
  app: string;
}

export function takeOutRoutes(api: FastifyInstance, d: TakeOutDeps): void {
  const admin = (req: FastifyRequest) => {
    if (!req.ctx.roles?.includes(ADMIN_ROLE))
      throw new ApiError('take_out', 'AU006', `needs the ${ADMIN_ROLE} role`);
    signedIn(req, 'take_out', 'the data of the organisation');
    return { tenantId: req.ctx.tenantId, userId: req.ctx.userId! };
  };
  const asks = async (userId: string) => ({
    password: d.passwordLogin && (await d.sessions.hasPassword(userId)),
    code: d.secondStep !== undefined && (await d.secondStep.state(userId)).on,
  });
  const again = async (req: FastifyRequest, reply: FastifyReply, userId: string) => {
    const need = await asks(userId);
    if (need.password) await askPassword(d.platform, d.limiter, req, reply);
    else if (!(await d.sessions.isFresh(req.auth.tokenId!, FRESH_MINUTES)))
      throw new ApiError(
        'session',
        'AP001',
        `sign out and in again, then fetch the file within ${FRESH_MINUTES} minutes`,
      );
    if (need.code) {
      const code = body(req)['code'];
      if (typeof code !== 'string' || !code.trim())
        throw new ApiError('code', 'AP001', 'the code of the second step is needed');
      await wrongCode(() => takeSecondStep(d.secondStep!, d.limiter, userId, code, reply));
    }
  };

  api.get('/_admin/take-out', async (req) => {
    const who = admin(req);
    return { data: { asks: await asks(who.userId), file: await d.takeOuts.mine(who) } };
  });
  api.post('/_admin/take-out', async (req, reply) =>
    reply.code(202).send({ data: await d.takeOuts.ask(admin(req)) }),
  );
  api.post<{ Params: { id: string } }>('/_admin/take-out/:id/ticket', async (req, reply) => {
    const who = admin(req);
    await again(req, reply, who.userId);
    reply.header('cache-control', 'no-store');
    return { data: { ticket: await d.takeOuts.ticket(who, req.params.id) } };
  });
  api.get<{ Params: { id: string }; Querystring: { ticket?: string } }>(
    '/_admin/take-out/:id/file',
    async (req, reply) => {
      const who = admin(req);
      const file = await d.takeOuts.open(who, req.params.id, String(req.query.ticket ?? ''));
      const day = new Date().toISOString().slice(0, 10);
      return reply
        .type('application/zip')
        .header('content-length', String(file.bytes))
        .header('content-disposition', `attachment; filename="${d.app}-${day}.zip"`)
        .header('x-content-type-options', 'nosniff')
        .header('cache-control', 'no-store')
        .send(file.stream);
    },
  );
  api.delete<{ Params: { id: string } }>('/_admin/take-out/:id', async (req, reply) => {
    await d.takeOuts.remove(admin(req), req.params.id);
    return reply.code(204).send();
  });
  api.addHook('onClose', () => d.takeOuts.stop());
}
