// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records that come back (faz-23/03): the rhythm of a record, and what repeats of an object. */
import type { Ctx, RepeatInput, Repeats } from '@specdesk/core';
import type { ObjectDef } from '@specdesk/spec';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { body, signedIn } from './auth.js';
import { ApiError } from './errors.js';

type One = { Params: { object: string; id: string } };

export function repeatRoutes(
  api: FastifyInstance,
  repeats: Repeats,
  object: (name: string) => ObjectDef,
): void {
  /** A leaked key, or an agent, must not set up records that go on being made (D-176). */
  const person = (req: FastifyRequest): Ctx => {
    signedIn(req, 'repeat', 'what repeats');
    return req.ctx;
  };
  api.get<{ Params: { object: string } }>('/:object/_repeats', async (req) => ({
    data: await repeats.list(req.ctx, object(req.params.object).name),
  }));
  api.get<One>('/:object/:id/_repeat', async (req) => ({
    data: await repeats.get(req.ctx, object(req.params.object).name, req.params.id),
  }));
  api.put<One>('/:object/:id/_repeat', async (req) => {
    const ctx = person(req);
    const def = object(req.params.object);
    const b = body(req);
    const skip = b['skip'] ?? [];
    const ends = b['ends_on'] ?? null;
    if (typeof b['every'] !== 'string')
      throw new ApiError('every', 'AP001', 'every must be a text');
    if (typeof b['next_on'] !== 'string')
      throw new ApiError('next_on', 'AP001', 'next_on must be a date YYYY-MM-DD');
    if (ends !== null && typeof ends !== 'string')
      throw new ApiError('ends_on', 'AP001', 'ends_on must be a date YYYY-MM-DD or null');
    if (!Array.isArray(skip) || !skip.every((x) => typeof x === 'string'))
      throw new ApiError('skip', 'AP001', 'skip must be a list of field names');
    const input: RepeatInput = {
      every: b['every'] as RepeatInput['every'],
      step: (b['step'] ?? 1) as number,
      next_on: b['next_on'],
      ends_on: ends,
      skip: [...new Set(skip as string[])],
    };
    return { data: await repeats.set(ctx, def.name, req.params.id, input) };
  });
  api.delete<One>('/:object/:id/_repeat', async (req, reply) => {
    await repeats.remove(person(req), object(req.params.object).name, req.params.id);
    return reply.code(204).send();
  });
}
