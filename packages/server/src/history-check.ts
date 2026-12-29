// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the nightly look at the history found (faz-35/07, D-352), for admins. */
import { ADMIN_ROLE, lastHistoryCheck, type Db } from '@specdesk/core';
import type { FastifyInstance } from 'fastify';
import { ApiError } from './errors.js';

export function historyCheckRoutes(api: FastifyInstance, db: Db, app: string): void {
  api.get('/_admin/history', async (req) => {
    if (!req.ctx.roles?.includes(ADMIN_ROLE))
      throw new ApiError('history', 'AU006', `needs the ${ADMIN_ROLE} role`);
    return { data: (await lastHistoryCheck(db, req.ctx.tenantId, app)) ?? null };
  });
}
