// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Everything of the organisation in one file (faz-26/05b, D-272): for a signed-in admin, never for
 * an API key. The password (and the code of a second step) is asked again before the file is given.
 */
import { ADMIN_ROLE, type TakeOuts } from '@specdesk/core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { signedIn } from './auth.js';
import type { Confirm } from './confirm.js';
import { ApiError } from './errors.js';

export interface TakeOutDeps {
  takeOuts: TakeOuts;
  confirm: Confirm;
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

  api.get('/_admin/take-out', async (req) => {
    const who = admin(req);
    return { data: { asks: await d.confirm.asks(who.userId), file: await d.takeOuts.mine(who) } };
  });
  api.post('/_admin/take-out', async (req, reply) =>
    reply.code(202).send({ data: await d.takeOuts.ask(admin(req)) }),
  );
  api.post<{ Params: { id: string } }>('/_admin/take-out/:id/ticket', async (req, reply) => {
    const who = admin(req);
    await d.confirm.check(req, reply);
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
