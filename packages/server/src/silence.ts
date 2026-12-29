// SPDX-License-Identifier: AGPL-3.0-or-later
/** Silencing the alerts of a record's live values (D-345): who did, until when, and to change it. */
import { createSignalSilence, type Db } from '@specdesk/core';
import type { ObjectDef, SpecModel } from '@specdesk/spec';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { body, signedIn } from './auth.js';

type One = { Params: { object: string; id: string } };

export function silenceRoutes(
  api: FastifyInstance,
  db: Db,
  model: SpecModel,
  object: (name: string) => ObjectDef,
): void {
  const silence = createSignalSilence(db, model);
  api.get<One>('/:object/:id/_silence', async (req) => ({
    data: (await silence.get(req.ctx, object(req.params.object).name, req.params.id)) ?? null,
  }));
  const set = async (req: FastifyRequest<One>, hours: unknown) => {
    // Others read who silenced it: a person does, not a key and not an agent.
    signedIn(req, 'record', 'who is told of live values');
    const { name } = object(req.params.object);
    return { data: await silence.set(req.ctx, name, req.params.id, hours as number | null) };
  };
  api.put<One>('/:object/:id/_silence', (req) => set(req, body(req)['hours'] ?? 0));
  api.delete<One>('/:object/:id/_silence', (req) => set(req, null));
}
