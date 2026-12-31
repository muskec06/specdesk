// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The signed-in person's own account (faz-26/02, D-267): where they are signed in, what happened
 * at their sign-ins, a new password. An admin sees the sign-ins of the people of the tenant and
 * decides about the email on a new device.
 */
import { ADMIN_ROLE, type People, type Platform, type Sessions } from '@specdesk/core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { askPassword, body, signedIn, text, type LoginLimiter } from './auth.js';
import { ApiError } from './errors.js';

export interface AccountRouteOptions {
  passwordLogin: boolean;
  limiter: LoginLimiter;
  /** Emails with links go out. */
  mail: boolean;
}

const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function accountRoutes(
  api: FastifyInstance,
  sessions: Sessions,
  platform: Platform,
  people: People,
  opts: AccountRouteOptions,
): void {
  const me = (req: FastifyRequest) => {
    signedIn(req, 'account', 'an account');
    return { tenantId: req.ctx.tenantId, userId: req.ctx.userId! };
  };
  const admin = (req: FastifyRequest) => {
    if (!req.ctx.roles?.includes(ADMIN_ROLE))
      throw new ApiError('account', 'AU006', `needs the ${ADMIN_ROLE} role`);
    return me(req);
  };

  api.get('/_auth/account', async (req) => {
    const who = me(req);
    return {
      data: {
        sessions: await sessions.list(who.userId, who.tenantId, req.auth.tokenId),
        events: await sessions.events(who.userId),
        // Whoever only comes through the identity provider changes the password there.
        password: opts.passwordLogin && (await sessions.hasPassword(who.userId)),
      },
    };
  });
  api.delete('/_auth/sessions', async (req) => ({
    data: { ended: await sessions.endOthers(me(req).userId, req.auth.tokenId) },
  }));
  api.delete<{ Params: { id: string } }>('/_auth/sessions/:id', async (req, reply) => {
    const who = me(req);
    const { id } = req.params;
    if (!ID.test(id) || !(await sessions.end(who.userId, id)))
      throw new ApiError(`sessions.${id}`, 'AP003', 'no such open session');
    return reply.code(204).send();
  });
  api.put('/_auth/me/password', async (req, reply) => {
    const who = me(req);
    if (!opts.passwordLogin)
      throw new ApiError('password', 'AU008', 'password sign-in is off; use the identity provider');
    const next = text(body(req), 'new_password');
    const { email } = await askPassword(platform, opts.limiter, req, reply);
    await sessions.changePassword({ ...who, email }, next, req.auth.tokenId);
    return reply.code(204).send();
  });

  api.get<{ Params: { id: string } }>('/_admin/people/:id/sign-ins', async (req) => {
    const { tenantId } = admin(req);
    // Throws for somebody who is not in this tenant.
    await people.get(tenantId, req.params.id);
    return { data: await sessions.events(req.params.id, tenantId) };
  });
  api.get('/_admin/sign-in', async (req) => ({
    data: {
      new_device_mail: await sessions.mailsNewDevice(admin(req).tenantId),
      mail: opts.mail,
    },
  }));
  api.put('/_admin/sign-in', async (req) => {
    const { tenantId, userId } = admin(req);
    const on = body(req)['new_device_mail'];
    if (typeof on !== 'boolean')
      throw new ApiError('new_device_mail', 'AP001', 'new_device_mail must be true or false');
    await sessions.setMailsNewDevice({ tenantId, userId }, on);
    return { data: { new_device_mail: on, mail: opts.mail } };
  });
}
