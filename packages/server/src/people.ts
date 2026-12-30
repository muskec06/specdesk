// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * People routes (faz-20/02a, D-215): /_admin/people for the admin role, and the public routes
 * behind a one-time password link. A link's secret is sent in request bodies only, so it is in
 * no log, history or referrer.
 */
import { ADMIN_ROLE, type People } from '@specdesk/core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { body, signedIn, type LoginLimiter } from './auth.js';
import { ApiError } from './errors.js';

export interface PeopleRouteOptions {
  /** People, links and email are off in a demo. */
  demo: boolean;
  passwordLogin: boolean;
  /** Counts "forgot password" requests, and clears the failures after a reset. */
  limiter: LoginLimiter;
  onError: (e: unknown) => void;
  /** Those the app names; a new person may get one from the start. */
  languages: readonly string[];
}

export function peopleRoutes(api: FastifyInstance, people: People, opts: PeopleRouteOptions): void {
  const { limiter } = opts;
  const on = () => {
    if (opts.demo) throw new ApiError('people', 'AP005', 'people are off in demo mode');
  };
  const admin = (req: FastifyRequest) => {
    on();
    if (!req.ctx.roles?.includes(ADMIN_ROLE))
      throw new ApiError('people', 'AU006', `needs the ${ADMIN_ROLE} role`);
  };
  /** Changes need a sign-in: a leaked key must not make itself an account that outlives it. */
  const person = (req: FastifyRequest) => {
    admin(req);
    signedIn(req, 'people', 'people');
    return { tenantId: req.ctx.tenantId, userId: req.ctx.userId };
  };
  const text = (b: Record<string, unknown>, key: string): string => {
    const v = b[key];
    if (typeof v !== 'string' || !v.trim() || v.length > 320)
      throw new ApiError(key, 'AP001', `${key} must be a text`);
    return v;
  };
  const language = (v: unknown): string => {
    if (typeof v !== 'string' || !opts.languages.includes(v))
      throw new ApiError('lang', 'AP001', `'lang' must be one of ${opts.languages.join(', ')}`);
    return v;
  };
  const roleList = (v: unknown): string[] => {
    if (!Array.isArray(v) || !v.every((r) => typeof r === 'string'))
      throw new ApiError('roles', 'AP001', 'roles must be a list of role names');
    return v;
  };
  type One = { Params: { id: string } };

  api.get('/_admin/people', async (req) => {
    admin(req);
    return {
      data: await people.list(req.ctx.tenantId),
      roles: people.roles,
      links: opts.passwordLogin,
    };
  });
  api.post('/_admin/people', async (req, reply) => {
    const who = person(req);
    const b = body(req);
    const added = await people.add(who, {
      email: text(b, 'email'),
      ...(b['full_name'] === undefined || b['full_name'] === ''
        ? {}
        : { full_name: text(b, 'full_name') }),
      roles: roleList(b['roles']),
      ...(b['lang'] === undefined ? {} : { lang: language(b['lang']) }),
    });
    reply.header('cache-control', 'no-store');
    return reply.code(201).send({ data: added });
  });
  api.patch<One>('/_admin/people/:id', async (req) => {
    const who = person(req);
    const b = body(req);
    const extra = Object.keys(b).find((k) => k !== 'roles' && k !== 'active');
    if (extra) throw new ApiError(extra, 'AP001', 'only roles and active can change');
    if (b['active'] !== undefined && typeof b['active'] !== 'boolean')
      throw new ApiError('active', 'AP001', 'active must be true or false');
    return {
      data: await people.update(who, req.params.id, {
        ...(b['roles'] === undefined ? {} : { roles: roleList(b['roles']) }),
        ...(b['active'] === undefined ? {} : { active: b['active'] as boolean }),
      }),
    };
  });
  api.post<One>('/_admin/people/:id/link', async (req, reply) => {
    const who = person(req);
    reply.header('cache-control', 'no-store');
    return { data: await people.link(who, req.params.id) };
  });
  api.get<One>('/_admin/people/:id/history', async (req) => {
    admin(req);
    return { data: await people.history(req.ctx.tenantId, req.params.id) };
  });

  /** Emails being queued; the server waits for them before it closes. */
  const pending = new Set<Promise<void>>();
  api.addHook('onClose', async () => {
    await Promise.all(pending);
  });
  // The answer is the same, and as quick, whether or not the account exists.
  api.post('/_auth/forgot', async (req, reply) => {
    on();
    if (!opts.passwordLogin)
      throw new ApiError('forgot', 'AU008', 'password sign-in is off; use the identity provider');
    const email = text(body(req), 'email').trim().toLowerCase();
    const key = `forgot|${email}`;
    const wait = await limiter.blockedFor(key);
    if (wait > 0) {
      reply.header('retry-after', String(wait));
      throw new ApiError('forgot', 'AU004', `too many requests; retry in ${wait} s`);
    }
    await limiter.fail(key);
    const work = people
      .forgot(email)
      .catch(opts.onError)
      .finally(() => pending.delete(work));
    pending.add(work);
    return reply.code(202).send({ data: { accepted: true } });
  });
  api.post('/_auth/link', async (req) => {
    on();
    return { data: await people.openLink(text(body(req), 'token')) };
  });
  api.post('/_auth/password', async (req) => {
    on();
    const b = body(req);
    const password = b['password'];
    if (typeof password !== 'string')
      throw new ApiError('password', 'AP001', 'password must be a text');
    const done = await people.setPassword(text(b, 'token'), password);
    // Somebody who forgot it has probably just failed to sign in a few times.
    await limiter.clear(`${done.email.toLowerCase()}|${req.ip}`);
    return { data: done };
  });
}
