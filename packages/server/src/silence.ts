// SPDX-License-Identifier: AGPL-3.0-or-later
/** Silencing the alerts of live values, of a record or a key: who did, until when, and to change it. */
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
  // By the names their source gave (D-357); of records it is only told which (D-364).
  if (model.app.signals?.length) {
    api.get('/_silences', async (req) => ({ data: await silence.keys(req.ctx) }));
    api.put<{ Params: { signal: string } }>('/_silences/:signal', async (req) => {
      signedIn(req, 'signal', 'who is told of live values');
      const { keys, hours } = body(req);
      const names = Array.isArray(keys) ? (keys as string[]) : [];
      const until = hours === undefined ? 0 : (hours as number | null);
      return { data: await silence.setKeys(req.ctx, req.params.signal, names, until) };
    });
  }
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
