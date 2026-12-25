// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The second step of the sign-in (faz-26/01, D-266): a person sets it up and turns it off for
 * themselves with their password; an admin decides who must have it and helps somebody who lost
 * their device.
 */
import { ADMIN_ROLE, EVERYBODY, type People, type Platform, type SecondStep } from '@specdesk/core';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { body, signedIn, type LoginLimiter } from './auth.js';
import { ApiError } from './errors.js';

/** What a session may do before the second step its organisation asks for is set up. */
export const SET_UP_ROUTES = new Set([
  '/_auth/me',
  '/_auth/logout',
  '/_auth/second-step',
  '/_auth/second-step/confirm',
]);

/** Tries are counted per person, wherever they come from: the password is known by then. */
async function counted<T>(
  limiter: LoginLimiter,
  userId: string,
  reply: FastifyReply,
  run: () => Promise<T | undefined>,
): Promise<T> {
  const key = `code|${userId}`;
  const stop = async () => {
    const wait = await limiter.blockedFor(key);
    if (wait <= 0) return;
    reply.header('retry-after', String(wait));
    throw new ApiError('code', 'AU004', `too many wrong codes; retry in ${wait} s`);
  };
  await stop();
  // Counted before the code is looked at: many tries at the same time get no more than a few.
  await limiter.fail(key);
  await stop();
  const done = await run();
  if (done === undefined) throw new ApiError('code', 'AU016', 'the code is wrong or was used');
  await limiter.clear(key);
  return done;
}

/** Throws unless `code` is good for the person. */
export async function takeSecondStep(
  secondStep: SecondStep,
  limiter: LoginLimiter,
  userId: string,
  code: string | undefined,
  reply: FastifyReply,
): Promise<void> {
  if (!code?.trim()) throw new ApiError('code', 'AU015', 'this account has a second step');
  await counted(limiter, userId, reply, async () => {
    const got = await secondStep.check(userId, code);
    if (got === 'unreadable')
      throw new ApiError(
        'code',
        'AU016',
        'the SECRET_KEY of the server changed; use a recovery code',
      );
    return got === 'wrong' ? undefined : got;
  });
}

export function secondStepRoutes(
  api: FastifyInstance,
  secondStep: SecondStep,
  platform: Platform,
  people: People,
  limiter: LoginLimiter,
): void {
  const me = (req: FastifyRequest) => {
    signedIn(req, 'second_step', 'the second step');
    return { tenantId: req.ctx.tenantId, userId: req.ctx.userId! };
  };
  const admin = (req: FastifyRequest) => {
    if (!req.ctx.roles?.includes(ADMIN_ROLE))
      throw new ApiError('second_step', 'AU006', `needs the ${ADMIN_ROLE} role`);
    return me(req);
  };
  const text = (b: Record<string, unknown>, key: string): string => {
    const v = b[key];
    if (typeof v !== 'string' || !v || v.length > 1000)
      throw new ApiError(key, 'AP001', `${key} must be a text`);
    return v;
  };
  /** Asked again: whoever finds an open screen must not lock its owner out. */
  const password = async (
    req: FastifyRequest,
    reply: FastifyReply,
  ): Promise<{ id: string; email: string }> => {
    const user = (await platform.getUser(req.ctx.userId!))!;
    const key = `${user.email.toLowerCase()}|${req.ip}`;
    const wait = await limiter.blockedFor(key);
    if (wait > 0) {
      reply.header('retry-after', String(wait));
      throw new ApiError('password', 'AU004', `too many wrong passwords; retry in ${wait} s`);
    }
    if (!(await platform.checkPassword(user.email, text(body(req), 'password')))) {
      await limiter.fail(key);
      // Not 401: the session is good, and the app would sign the person out.
      throw new ApiError('password', 'AP001', 'the password is wrong');
    }
    return user;
  };

  api.get('/_auth/second-step', async (req) => {
    const who = me(req);
    const asked = await secondStep.policy(who.tenantId);
    const required = asked.some((r) => r === EVERYBODY || req.ctx.roles?.includes(r));
    return {
      data: {
        available: secondStep.available,
        ...(await secondStep.state(who.userId)),
        ...(required ? { required } : {}),
      },
    };
  });
  api.post('/_auth/second-step', async (req, reply) => {
    me(req);
    const user = await password(req, reply);
    reply.header('cache-control', 'no-store');
    return reply.code(201).send({ data: await secondStep.begin(user) });
  });
  api.post('/_auth/second-step/confirm', async (req, reply) => {
    const who = me(req);
    const code = text(body(req), 'code');
    reply.header('cache-control', 'no-store');
    const codes = await wrongCode(() =>
      counted(limiter, who.userId, reply, () => secondStep.confirm(who, code, req.auth.tokenId)),
    );
    return { data: { recovery_codes: codes } };
  });
  api.post('/_auth/second-step/recovery-codes', async (req, reply) => {
    const who = me(req);
    const code = text(body(req), 'code');
    await password(req, reply);
    await wrongCode(() => takeSecondStep(secondStep, limiter, who.userId, code, reply));
    reply.header('cache-control', 'no-store');
    return { data: { recovery_codes: await secondStep.renewCodes(who) } };
  });
  api.post('/_auth/second-step/off', async (req, reply) => {
    const who = me(req);
    const code = text(body(req), 'code');
    await password(req, reply);
    await wrongCode(() => takeSecondStep(secondStep, limiter, who.userId, code, reply));
    await secondStep.turnOff(who);
    return reply.code(204).send();
  });

  api.get('/_admin/second-step', async (req) => ({
    data: {
      available: secondStep.available,
      roles: await secondStep.policy(admin(req).tenantId),
    },
  }));
  api.put('/_admin/second-step', async (req) => {
    const who = admin(req);
    const roles = body(req)['roles'];
    const known = [...people.roles, EVERYBODY];
    if (!Array.isArray(roles) || !roles.every((r) => known.includes(r as string)))
      throw new ApiError('roles', 'AP001', `roles must be a list of ${known.join(', ')}`);
    return { data: { roles: await secondStep.setPolicy(who, roles as string[]) } };
  });
  api.delete<{ Params: { id: string } }>('/_admin/people/:id/second-step', async (req, reply) => {
    await secondStep.reset(admin(req), req.params.id);
    return reply.code(204).send();
  });
}

/** Somebody signed in who mistypes a code stays signed in: a 401 would end the session. */
async function wrongCode<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof ApiError && e.code === 'AU016')
      throw new ApiError('code', 'AP001', 'the code is wrong or was used');
    throw e;
  }
}
