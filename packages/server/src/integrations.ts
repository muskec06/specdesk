// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Integrations on the server (faz-11/03b): per-key rate limits and the admin routes
 * behind the integrations screen. The secret of a key leaves the server only once,
 * in the answer to a rotate.
 */
import { createIntegrations, type Db } from '@specdesk/core';
import type { FastifyInstance } from 'fastify';
import { ApiError } from './errors.js';

/** Role that may see and manage integrations in the app. */
export const ADMIN_ROLE = 'admin';

/** Requests per key and minute, counted in fixed one-minute windows in memory. */
export class KeyRateLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Counts a request; returns seconds to wait when the key is over its limit, else 0. */
  take(key: string, perMinute: number): number {
    const t = this.now();
    let w = this.windows.get(key);
    if (!w || t - w.start >= 60_000) {
      if (this.windows.size > 10_000) this.sweep(t);
      w = { start: t, count: 0 };
      this.windows.set(key, w);
    }
    if (w.count >= perMinute) return Math.max(1, Math.ceil((w.start + 60_000 - t) / 1000));
    w.count++;
    return 0;
  }

  private sweep(t: number): void {
    for (const [k, w] of this.windows) if (t - w.start >= 60_000) this.windows.delete(k);
  }
}

/** GET/POST/DELETE /_admin/integrations for the admin role; off in demo mode. */
export function integrationRoutes(api: FastifyInstance, db: Db, demo: boolean): void {
  const integrations = createIntegrations(db);
  const admin = (req: { ctx: { roles?: string[] } }) => {
    if (demo) throw new ApiError('integrations', 'AP005', 'integrations are off in demo mode');
    if (!req.ctx.roles?.includes(ADMIN_ROLE))
      throw new ApiError('integrations', 'AU006', `needs the ${ADMIN_ROLE} role`);
  };

  api.get('/_admin/integrations', async (req) => {
    admin(req);
    return { data: await integrations.list(req.ctx.tenantId!) };
  });
  api.post<{ Params: { name: string } }>('/_admin/integrations/:name/rotate', async (req) => {
    admin(req);
    const key = await integrations.rotate(req.ctx.tenantId!, req.params.name);
    return { data: key };
  });
  api.delete<{ Params: { name: string } }>('/_admin/integrations/:name', async (req) => {
    admin(req);
    return { data: { revoked: await integrations.revoke(req.ctx.tenantId!, req.params.name) } };
  });
}
