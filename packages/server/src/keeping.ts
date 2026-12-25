// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Keeping times (faz-26/04, D-270): an admin who is signed in sees what would go and turns the
 * rule of an object on or off. Not for API keys, so not for agents (D-176).
 */
import { ADMIN_ROLE, type Keeping } from '@specdesk/core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { body, signedIn } from './auth.js';
import { ApiError } from './errors.js';

export function keepingRoutes(api: FastifyInstance, keeping: Keeping, demo: boolean): void {
  const admin = (req: FastifyRequest) => {
    if (demo) throw new ApiError('keeping', 'AP005', 'keeping times are off in demo mode');
    if (!req.ctx.roles?.includes(ADMIN_ROLE))
      throw new ApiError('keeping', 'AU006', `needs the ${ADMIN_ROLE} role`);
    signedIn(req, 'keeping', 'keeping times');
    return { tenantId: req.ctx.tenantId, userId: req.ctx.userId! };
  };
  api.get('/_admin/keeping', async (req) => ({ data: await keeping.list(admin(req).tenantId) }));
  api.put<{ Params: { object: string } }>('/_admin/keeping/:object', async (req) => {
    const who = admin(req);
    const { on, rule } = body(req);
    if (typeof on !== 'boolean' || (on && typeof rule !== 'string'))
      throw new ApiError('on', 'AP001', 'send on: true with the rule you saw, or on: false');
    await keeping.set(who, req.params.object, on, on ? (rule as string) : undefined);
    return { data: await keeping.list(who.tenantId) };
  });
}
