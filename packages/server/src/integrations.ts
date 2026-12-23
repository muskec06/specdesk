// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Integrations on the server (faz-11/03b): per-key rate limits and the admin routes
 * behind the integrations screen. The secret of a key leaves the server only once,
 * in the answer to a rotate.
 */
import { ADMIN_ROLE, createIntegrations, type Db, type RateStore } from '@specdesk/core';
import type { FastifyInstance } from 'fastify';
import { signedIn } from './auth.js';
import { ApiError } from './errors.js';

/**
 * Requests per key and minute, counted in fixed one-minute windows: in PostgreSQL with a
 * store, so all server processes share the limit (faz-13/04a), else in memory.
 */
export class KeyRateLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly store?: RateStore,
  ) {}

  /** Counts a request; returns seconds to wait when the key is over its limit, else 0. */
  async take(key: string, perMinute: number): Promise<number> {
    const t = this.now();
    if (this.store) {
      const n = await this.store.hit(`key:${key}`, 60_000, t);
      if (n <= perMinute) return 0;
      return Math.max(1, Math.ceil((Math.floor(t / 60_000) * 60_000 + 60_000 - t) / 1000));
    }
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
    signedIn(req, 'integrations', 'integrations');
    const key = await integrations.rotate(req.ctx.tenantId!, req.params.name);
    return { data: key };
  });
  api.delete<{ Params: { name: string } }>('/_admin/integrations/:name', async (req) => {
    admin(req);
    signedIn(req, 'integrations', 'integrations');
    return { data: { revoked: await integrations.revoke(req.ctx.tenantId!, req.params.name) } };
  });
}
