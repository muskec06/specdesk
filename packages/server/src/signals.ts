// SPDX-License-Identifier: AGPL-3.0-or-later
/** Values of signals over the API (D-322): `POST /_signals` sends some, `GET /_signals` tells the newest. */
import { SIGNALS_AT_ONCE, type SignalHub } from '@specdesk/core';
import type { FastifyInstance } from 'fastify';
import { ApiError } from './errors.js';

export function signalRoutes(api: FastifyInstance, signals: SignalHub): void {
  api.post('/_signals', async (req, reply) => {
    const values = (req.body as { values?: unknown } | null)?.values;
    if (!Array.isArray(values))
      throw new ApiError(
        'values',
        'AP001',
        'values must be a list',
        '{"values": [{"signal": "...", "key": "...", "value": 1}]}',
      );
    if (values.length > SIGNALS_AT_ONCE)
      throw new ApiError(
        'values',
        'AP001',
        `${values.length} values at once; at most ${SIGNALS_AT_ONCE}`,
        'send them in several requests',
      );
    const { errors, ...data } = await signals.publish(req.ctx, values);
    // Nothing of it was of use: a source that only looks at the status finds out.
    if (errors.length && errors.length === values.length) reply.code(422);
    return { data, ...(errors.length ? { errors } : {}) };
  });

  api.get('/_signals', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const query = new URLSearchParams(req.url.split('?')[1] ?? '');
    const names = query.getAll('signal').flatMap((s) => s.split(','));
    // A key may have a comma in it: several are given one by one.
    const keys = query.getAll('key');
    return {
      data: await signals.read(req.ctx, {
        ...(names.length ? { signals: names } : {}),
        ...(keys.length ? { keys } : {}),
      }),
    };
  });
}
