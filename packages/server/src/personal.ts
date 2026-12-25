// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Personal data (faz-26/03a, D-268): an admin who is signed in finds, takes out and erases what
 * is stored about somebody. Not for API keys, so not for agents (D-176). The words are sent in the body:
 * a name does not belong in the log of a proxy.
 */
import {
  ADMIN_ROLE,
  PERSONAL_LIMIT,
  PERSONAL_QUERY,
  type Eraser,
  type PersonalData,
  type PersonalRef,
} from '@specdesk/core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { body, signedIn } from './auth.js';
import { ApiError } from './errors.js';

export function personalRoutes(
  api: FastifyInstance,
  personal: PersonalData,
  eraser: Eraser,
  demo: boolean,
): void {
  const admin = (req: FastifyRequest) => {
    if (demo) throw new ApiError('personal', 'AP005', 'personal data is off in demo mode');
    if (!req.ctx.roles?.includes(ADMIN_ROLE))
      throw new ApiError('personal', 'AU006', `needs the ${ADMIN_ROLE} role`);
    signedIn(req, 'personal', 'personal data');
    return { tenantId: req.ctx.tenantId, userId: req.ctx.userId! };
  };
  const words = (b: Record<string, unknown>): string => {
    const q = b['q'];
    const n = typeof q === 'string' ? q.trim().length : 0;
    if (typeof q !== 'string' || n < PERSONAL_QUERY.min || n > PERSONAL_QUERY.max)
      throw new ApiError(
        'q',
        'AP001',
        `q has ${PERSONAL_QUERY.min} to ${PERSONAL_QUERY.max} letters`,
      );
    return q;
  };
  const refsOf = (b: Record<string, unknown>): PersonalRef[] => {
    const refs = b['records'];
    const ok = (r: unknown): r is PersonalRef =>
      r !== null &&
      typeof r === 'object' &&
      typeof (r as PersonalRef).object === 'string' &&
      typeof (r as PersonalRef).id === 'string' &&
      ['undefined', 'boolean'].includes(typeof (r as PersonalRef).proposal);
    if (!Array.isArray(refs) || refs.length > PERSONAL_LIMIT || !refs.every(ok))
      throw new ApiError(
        'records',
        'AP001',
        `records is a list of up to ${PERSONAL_LIMIT} { object, id }`,
      );
    return refs;
  };
  api.get('/_admin/personal', async (req) => {
    admin(req);
    return { data: { fields: personal.fields } };
  });
  api.post('/_admin/personal/find', async (req) => {
    const { tenantId } = admin(req);
    return { data: await personal.find(tenantId, words(body(req))) };
  });
  api.post('/_admin/personal/take-out', async (req, reply) => {
    const who = admin(req);
    const b = body(req);
    const q = words(b);
    const refs = refsOf(b);
    reply.header('cache-control', 'no-store');
    return { data: await personal.takeOut(who, q, refs) };
  });
  // Without `again` nothing is written: the answer tells what would go.
  api.post('/_admin/personal/erase', async (req) => {
    const who = admin(req);
    const b = body(req);
    const q = words(b);
    const refs = refsOf(b);
    if (b['again'] === undefined)
      return { data: await eraser.erase(who, q, refs, { preview: true }) };
    if (typeof b['again'] !== 'string' || b['again'].trim() !== q.trim())
      throw new ApiError('again', 'AP001', 'again must repeat q');
    return { data: await eraser.erase(who, q, refs) };
  });
}
