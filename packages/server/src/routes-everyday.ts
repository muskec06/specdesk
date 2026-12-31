// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a person does with their own page: notices, saved filters. */
import { readableNotices, type SavedFilterInput } from '@specdesk/core';
import { type FastifyInstance } from 'fastify';
import type { AppParts } from './route-parts.js';
import { bodyObject, viewPart } from './route-parts.js';

export function everydayRoutes(
  api: FastifyInstance,
  { db, model, inbox, filters }: AppParts,
): void {
  // Saved list filters (D-053): the caller's own and the shared ones of an object.
  api.get<{ Querystring: { limit?: string; unread?: string } }>('/_notifications', async (req) => {
    const limit = Number(req.query.limit);
    const rows = await inbox.list(req.ctx, {
      ...(Number.isFinite(limit) && req.query.limit !== undefined ? { limit } : {}),
      unread: req.query.unread === 'true',
    });
    return { data: await readableNotices(db, model, req.ctx, rows) };
  });

  api.get('/_notifications/count', async (req) => ({
    data: { unread: await inbox.unread(req.ctx) },
  }));

  api.post('/_notifications/read-all', async (req) => ({
    data: { read: await inbox.markAllRead(req.ctx) },
  }));

  api.post<{ Params: { id: string } }>('/_notifications/:id/read', async (req, reply) => {
    await inbox.markRead(req.ctx, req.params.id);
    return reply.code(204).send();
  });

  api.get<{ Querystring: { object?: string } }>('/_views/filters', async (req) => ({
    data: await filters.list(req.ctx, String(req.query.object ?? '')),
  }));

  api.post('/_views/filters', async (req, reply) => {
    const b = bodyObject(req);
    const f = await filters.create(req.ctx, {
      object: String(b['object'] ?? ''),
      name: String(b['name'] ?? ''),
      query: String(b['query'] ?? ''),
      ...(b['shared'] === undefined ? {} : { shared: b['shared'] as boolean }),
      ...viewPart(b),
    });
    return reply.code(201).send({ data: f });
  });

  api.patch<{ Params: { id: string } }>('/_views/filters/:id', async (req) => {
    const b = bodyObject(req);
    const patch: Partial<Omit<SavedFilterInput, 'object'>> = viewPart(b);
    if (b['name'] !== undefined) patch.name = String(b['name']);
    if (b['query'] !== undefined) patch.query = String(b['query']);
    if (b['shared'] !== undefined) patch.shared = b['shared'] as boolean;
    return { data: await filters.update(req.ctx, req.params.id, patch) };
  });

  // A user's default list view (faz-16/03a): any filter they see, or none.
  api.post<{ Params: { id: string } }>('/_views/filters/:id/default', async (req) => ({
    data: await filters.setDefault(req.ctx, req.params.id),
  }));

  api.delete<{ Querystring: { object?: string } }>('/_views/default', async (req, reply) => {
    await filters.clearDefault(req.ctx, String(req.query.object ?? ''));
    return reply.code(204).send();
  });

  api.delete<{ Params: { id: string } }>('/_views/filters/:id', async (req, reply) => {
    await filters.remove(req.ctx, req.params.id);
    return reply.code(204).send();
  });
}
