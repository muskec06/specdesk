// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ADMIN_ROLE,
  SESSION_TTL_SECONDS,
  type Platform,
  type RateStore,
  type SecondStep,
} from '@specdesk/core';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SESSION_COOKIE } from './constants.js';
import { ApiError } from './errors.js';
import { takeSecondStep } from './second-step.js';

/** Failed logins allowed per email + IP within the window (D-039). */
export const LOGIN_LIMIT = { attempts: 5, windowMs: 15 * 60 * 1000 } as const;

/**
 * Failure counter; resets on success or when the window passes. With a store the counts
 * live in PostgreSQL and every server process shares them (faz-13/04a); else in memory.
 */
export class LoginLimiter {
  private readonly fails = new Map<string, number[]>();

  constructor(
    private readonly limit: { attempts: number; windowMs: number } = LOGIN_LIMIT,
    private readonly now: () => number = Date.now,
    private readonly store?: RateStore,
  ) {}

  /** Seconds until another attempt is allowed, or 0. */
  async blockedFor(key: string): Promise<number> {
    let count: number;
    let oldest: number | null;
    if (this.store) {
      ({ count, oldest } = await this.store.failures(key, this.now() - this.limit.windowMs));
    } else {
      const recent = this.recent(key);
      count = recent.length;
      oldest = recent[0] ?? null;
    }
    if (count < this.limit.attempts || oldest === null) return 0;
    return Math.ceil((oldest + this.limit.windowMs - this.now()) / 1000);
  }

  async fail(key: string): Promise<void> {
    if (this.store) await this.store.addFailure(key, this.now());
    else this.fails.set(key, [...this.recent(key), this.now()]);
  }

  async clear(key: string): Promise<void> {
    if (this.store) await this.store.clearFailures(key);
    else this.fails.delete(key);
  }

  private recent(key: string): number[] {
    const since = this.now() - this.limit.windowMs;
    const list = (this.fails.get(key) ?? []).filter((t) => t > since);
    if (list.length) this.fails.set(key, list);
    else this.fails.delete(key);
    return list;
  }
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

export function body(req: FastifyRequest): Record<string, unknown> {
  const b = req.body;
  if (b === null || typeof b !== 'object' || Array.isArray(b)) {
    throw new ApiError('body', 'AP001', 'body must be a JSON object');
  }
  return b as Record<string, unknown>;
}

/**
 * Refuses an API key: what outlives or widens it (another key, an account, the app itself) is
 * for a signed-in person, so that a leaked key ends when it is revoked (AU014).
 */
export function signedIn(req: FastifyRequest, target: string, what: string): void {
  if (req.auth.kind !== 'session')
    throw new ApiError(target, 'AU014', `an API key may not change ${what}`);
}

export function cookie(
  req: FastifyRequest,
  value: string,
  maxAge: number,
  always: boolean,
): string {
  const secure = always || req.protocol === 'https' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

/** Routes that work without a token. */
export const PUBLIC_ROUTES = new Set([
  '/_auth/login',
  '/_health',
  '/_demo',
  '/_demo/login',
  '/_brand',
  '/_auth/oidc/start',
  '/_auth/oidc/callback',
  '/_auth/forgot',
  '/_auth/link',
  '/_auth/password',
  '/_forms/:name',
  // Its key is in the address (faz-24/05).
  '/_calendar.ics',
]);

/** /_auth routes: login, logout, me and API keys (D-039). */
export function authRoutes(
  api: FastifyInstance,
  platform: Platform,
  limiter: LoginLimiter,
  /** Role of the studio when the server runs it (D-091); `me.studio` tells the UI. */
  studioRole?: string,
  /** The app's declared languages (D-115); the UI languages when it declares none. */
  languages: readonly string[] = ['en', 'tr'],
  /** Mark the session cookie Secure even when the request came in as http (D-119). */
  secureCookies = false,
  /** Demo mode (D-123): no API keys. */
  noKeys = false,
  /** PASSWORD_LOGIN=false (faz-13/01): only the identity provider signs users in. */
  passwordLogin = true,
  /** Emails go out: `me.mail` tells the UI (faz-21/03). */
  mail = false,
  /** Unset in a demo (faz-26/01). */
  secondStep?: SecondStep,
): void {
  api.post('/_auth/login', async (req, reply: FastifyReply) => {
    if (!passwordLogin)
      throw new ApiError('login', 'AU008', 'password sign-in is off; use the identity provider');
    const b = body(req);
    const email = str(b['email'])?.trim().toLowerCase() ?? '';
    const password = str(b['password']) ?? '';
    const key = `${email}|${req.ip}`;
    const wait = await limiter.blockedFor(key);
    if (wait > 0) {
      reply.header('retry-after', String(wait));
      throw new ApiError('login', 'AU004', `too many failed logins; retry in ${wait} s`);
    }
    const user = email && password ? await platform.checkPassword(email, password) : undefined;
    if (!user) {
      await limiter.fail(key);
      throw new ApiError('login', 'AU002', 'email or password is wrong');
    }
    const tenants = await platform.tenantsOf(user.id);
    const wanted = str(b['tenant']);
    const tenant = wanted
      ? tenants.find((t) => t.id === wanted)
      : tenants.length === 1
        ? tenants[0]
        : undefined;
    if (!tenant) {
      throw new ApiError(
        'login.tenant',
        'AU003',
        tenants.length === 0
          ? 'user belongs to no tenant'
          : `choose a tenant: ${tenants.map((t) => `${t.id} (${t.name})`).join(', ')}`,
      );
    }
    // Asked after the password, so that nobody else learns who has it.
    if (secondStep && (await secondStep.isOn(user.id)))
      await takeSecondStep(secondStep, limiter, user.id, str(b['code']), reply);
    await limiter.clear(key);
    const issued = await platform.issueToken(tenant.id, user.id, { kind: 'session' });
    reply.header('set-cookie', cookie(req, issued.token, SESSION_TTL_SECONDS, secureCookies));
    return {
      data: {
        token: issued.token,
        expires_at: issued.expires_at,
        user,
        tenant: { id: tenant.id, name: tenant.name },
        roles: tenant.roles,
      },
    };
  });

  api.post('/_auth/logout', async (req, reply) => {
    await platform.revokeToken(req.auth.tokenId);
    reply.header('set-cookie', cookie(req, '', 0, secureCookies));
    return reply.code(204).send();
  });

  api.get('/_auth/me', async (req) => {
    const user = await platform.getUser(req.ctx.userId!);
    const tenant = (await platform.tenantsOf(req.ctx.userId!)).find(
      (t) => t.id === req.ctx.tenantId,
    );
    return {
      data: {
        user,
        tenant_id: req.ctx.tenantId,
        tenant: tenant ? { id: tenant.id, name: tenant.name, logo: tenant.logo } : null,
        roles: req.ctx.roles,
        lang: await platform.userLang(req.ctx.userId!),
        token: { id: req.auth.tokenId, kind: req.auth.kind },
        ...(studioRole !== undefined && req.ctx.roles?.includes(studioRole)
          ? { studio: true }
          : {}),
        ...(req.ctx.roles?.includes(ADMIN_ROLE) ? { admin: true } : {}),
        ...(secondStep && req.auth.kind === 'session'
          ? {
              second_step: {
                available: secondStep.available,
                on: await secondStep.isOn(req.ctx.userId!),
                ...(req.auth.needsSecondStep ? { required: true } : {}),
              },
            }
          : {}),
        ...(mail && req.auth.kind === 'session' ? { mail: true } : {}),
      },
    };
  });

  // The user's UI language (D-116): one of the app's languages, or null to forget it.
  api.patch('/_auth/me', async (req) => {
    const b = req.body;
    const lang =
      b !== null && typeof b === 'object' ? (b as Record<string, unknown>)['lang'] : undefined;
    const allowed = languages;
    if (lang !== null && (typeof lang !== 'string' || !allowed.includes(lang)))
      throw new ApiError('lang', 'AP001', `lang must be one of ${allowed.join(', ')} or null`);
    await platform.setUserLang(req.ctx.userId!, lang);
    return { data: { lang } };
  });

  // `?all=true` adds those deactivated, for the names on old records (faz-20/02a).
  api.get<{ Querystring: { all?: string } }>('/_auth/members', async (req) => ({
    data: (await platform.membersOf(req.ctx.tenantId, req.query.all === 'true')).map((u) => ({
      id: u.id,
      email: u.email,
      full_name: u.full_name,
      ...(u.active ? {} : { active: false }),
    })),
  }));

  api.get('/_auth/keys', async (req) => ({
    data: await platform.listKeys(req.ctx.tenantId, req.ctx.userId!),
  }));

  api.post('/_auth/keys', async (req, reply) => {
    signedIn(req, 'keys', 'API keys');
    if (noKeys) throw new ApiError('keys', 'AP005', 'API keys are off in demo mode');
    const b = body(req);
    const roles = b['roles'];
    if (
      roles !== undefined &&
      (!Array.isArray(roles) || !roles.every((r) => typeof r === 'string'))
    ) {
      throw new ApiError('keys.roles', 'AP001', 'roles must be a list of role names');
    }
    const days = b['expires_in_days'];
    if (days !== undefined && !(typeof days === 'number' && days > 0)) {
      throw new ApiError(
        'keys.expires_in_days',
        'AP001',
        'expires_in_days must be a positive number',
      );
    }
    const own = req.ctx.roles ?? [];
    const asked = (roles as string[] | undefined) ?? own;
    const beyond = asked.filter((r) => !own.includes(r));
    if (beyond.length) {
      throw new ApiError('keys.roles', 'AU005', `this token lacks role(s) ${beyond.join(', ')}`);
    }
    const name = str(b['name']);
    if (b['agent'] !== undefined && typeof b['agent'] !== 'boolean')
      throw new ApiError('keys.agent', 'AP001', 'agent must be true or false');
    const agent = b['agent'] === true;
    const issued = await platform.issueToken(req.ctx.tenantId, req.ctx.userId!, {
      kind: 'api_key',
      roles: asked,
      ...(agent ? { agent } : {}),
      ...(name === undefined ? {} : { name }),
      ...(days === undefined ? {} : { ttlSeconds: Math.round((days as number) * 86400) }),
    });
    return reply.code(201).send({ data: { ...issued, name: name ?? null, roles: asked, agent } });
  });

  api.delete<{ Params: { id: string } }>('/_auth/keys/:id', async (req, reply) => {
    signedIn(req, 'keys', 'API keys');
    const ok =
      /^[0-9a-f-]{36}$/i.test(req.params.id) &&
      (await platform.revokeToken(req.params.id, {
        tenantId: req.ctx.tenantId,
        userId: req.ctx.userId!,
      }));
    if (!ok) throw new ApiError(`keys.${req.params.id}`, 'AP003', 'key not found');
    return reply.code(204).send();
  });
}
