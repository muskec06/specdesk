// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Demo mode (D-123): one-click sign-in as a demo user per role, the next reset time, and a
 * write limit per address. The host (`specdesk serve --demo`) seeds and resets the data.
 */
import type { Platform, RateStore } from '@specdesk/core';
import type { I18nText } from '@specdesk/spec';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from './errors.js';

export interface DemoOptions {
  tenantId: string;
  /** Role → the demo user who has it. */
  users: Record<string, string>;
  /** What the app calls its roles, for the buttons. */
  roleLabels?: Record<string, I18nText>;
  /** When the data is reset next; unset when it is not reset. */
  resetsAt?: () => Date | undefined;
  /** Writes per address and minute (default 60). */
  writesPerMinute?: number;
  /** Largest upload in bytes (default 1 MB). */
  maxUpload?: number;
}

export const DEMO_MAX_UPLOAD = 1024 * 1024;

/** Fixed one-minute windows per key; forgets old windows as it goes. */
export class WriteLimiter {
  private readonly hits = new Map<string, { window: number; n: number }>();
  constructor(
    private readonly max: number,
    private readonly windowMs = 60_000,
    private readonly clock: () => number = Date.now,
    /** Shared counts in PostgreSQL (faz-13/04a); in memory when unset. */
    private readonly store?: RateStore,
  ) {}
  /** Seconds to wait when `key` is over the limit, else 0 (and the hit is counted). */
  async hit(key: string): Promise<number> {
    const now = this.clock();
    const window = Math.floor(now / this.windowMs);
    if (this.store) {
      const n = await this.store.hit(`demo:${key}`, this.windowMs, now);
      return n <= this.max ? 0 : Math.ceil(((window + 1) * this.windowMs - now) / 1000);
    }
    const h = this.hits.get(key);
    if (!h || h.window !== window) {
      if (this.hits.size > 10_000) this.hits.clear();
      this.hits.set(key, { window, n: 1 });
      return 0;
    }
    if (h.n >= this.max) return Math.ceil(((window + 1) * this.windowMs - now) / 1000);
    h.n++;
    return 0;
  }
}

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function demoRoutes(
  api: FastifyInstance,
  platform: Platform,
  demo: DemoOptions,
  cookie: (req: FastifyRequest, token: string) => string,
  store?: RateStore,
): void {
  const limiter = new WriteLimiter(demo.writesPerMinute ?? 60, 60_000, Date.now, store);
  api.addHook('onRequest', async (req, reply) => {
    if (!WRITES.has(req.method)) return;
    const wait = await limiter.hit(req.ip);
    if (wait > 0) {
      reply.header('retry-after', String(wait));
      throw new ApiError(
        'request',
        'AP004',
        `too many writes from this address; retry in ${wait} s`,
      );
    }
  });

  api.get('/_demo', async () => ({
    data: {
      roles: Object.keys(demo.users),
      ...(demo.roleLabels ? { role_labels: demo.roleLabels } : {}),
      resets_at: demo.resetsAt?.()?.toISOString() ?? null,
    },
  }));

  api.post('/_demo/login', async (req: FastifyRequest, reply: FastifyReply) => {
    const b = (req.body ?? {}) as { role?: unknown };
    const role = typeof b.role === 'string' ? b.role : '';
    const userId = demo.users[role];
    if (!userId)
      throw new ApiError(
        'role',
        'AP001',
        `no demo user for role '${role}'; roles: ${Object.keys(demo.users).join(', ')}`,
      );
    const tenant = (await platform.tenantsOf(userId)).find((t) => t.id === demo.tenantId)!;
    const issued = await platform.issueToken(demo.tenantId, userId, { kind: 'session' });
    reply.header('set-cookie', cookie(req, issued.token));
    return {
      data: {
        token: issued.token,
        expires_at: issued.expires_at,
        user: await platform.getUser(userId),
        tenant: { id: tenant.id, name: tenant.name },
        roles: tenant.roles,
      },
    };
  });
}
