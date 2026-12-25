// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Emails to people outside that go by themselves (faz-28/01, D-277): an admin who is signed in
 * sees what would leave and turns each on or off. Not for API keys, so not for agents (D-176).
 */
import { ADMIN_ROLE, type EmailRulesService } from '@specdesk/core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { body, signedIn } from './auth.js';
import { ApiError } from './errors.js';

export function emailRuleRoutes(
  api: FastifyInstance,
  emails: EmailRulesService,
  demo: boolean,
): void {
  const admin = (req: FastifyRequest) => {
    if (demo) throw new ApiError('emails', 'AP005', 'emails are off in demo mode');
    if (!req.ctx.roles?.includes(ADMIN_ROLE))
      throw new ApiError('emails', 'AU006', `needs the ${ADMIN_ROLE} role`);
    signedIn(req, 'emails', 'what leaves by email');
    return { tenantId: req.ctx.tenantId, userId: req.ctx.userId! };
  };
  api.get('/_admin/emails', async (req) => ({ data: await emails.list(admin(req).tenantId) }));
  api.put<{ Params: { object: string; name: string } }>(
    '/_admin/emails/:object/:name',
    async (req) => {
      const who = admin(req);
      const { on, key } = body(req);
      if (typeof on !== 'boolean' || (on && typeof key !== 'string'))
        throw new ApiError('on', 'AP001', 'send on: true with the key you saw, or on: false');
      const { object, name } = req.params;
      await emails.set(who, object, name, on, on ? (key as string) : undefined);
      return { data: await emails.list(who.tenantId) };
    },
  );
}
