// SPDX-License-Identifier: AGPL-3.0-or-later
/** One record: made, read, changed, taken away, brought back, and its steps. */
import type { FastifyInstance } from 'fastify';
import { signedIn } from './auth.js';
import { ApiError } from './errors.js';
import type { AppParts } from './route-parts.js';
import { bodyObject, notFound, sendDoc, splitParts, versionOf } from './route-parts.js';

export function recordRoutes(api: FastifyInstance, { records, withParts, object }: AppParts): void {
  api.post<{ Params: { object: string } }>('/:object', async (req, reply) => {
    const def = object(req.params.object);
    // The same key again answers with the record it made (D-256).
    const key = req.headers['idempotency-key'];
    const { input, parts } = splitParts(bodyObject(req), def.name);
    const opts = typeof key === 'string' ? { key } : {};
    const doc = parts
      ? await withParts.insert(req.ctx, def.name, input, parts, opts)
      : await records.insert(req.ctx, def.name, input, opts);
    return sendDoc(reply, doc, 201);
  });

  api.get<{ Params: { object: string; id: string } }>('/:object/:id', async (req, reply) => {
    const def = object(req.params.object);
    const doc = await records.get(req.ctx, def.name, req.params.id);
    if (!doc) throw notFound(def.name, req.params.id);
    return sendDoc(reply, doc);
  });

  api.patch<{ Params: { object: string; id: string } }>('/:object/:id', async (req, reply) => {
    const def = object(req.params.object);
    const body = bodyObject(req);
    const version = versionOf(req, body);
    if (version === undefined) {
      throw new ApiError(`${def.name}.version`, 'AP002', 'PATCH needs the record version');
    }
    const { input, parts } = splitParts(body, def.name);
    const patch = Object.fromEntries(Object.entries(input).filter(([k]) => k !== 'version'));
    const same = (req.query as Record<string, unknown>)['same'];
    if (same !== undefined && same !== 'keep')
      throw new ApiError(`${def.name}.same`, 'AP001', "same takes 'keep'");
    if (same && parts) throw new ApiError(`${def.name}.same`, 'AP001', 'same takes no _parts');
    const doc = parts
      ? await withParts.update(req.ctx, def.name, req.params.id, { ...patch, version }, parts)
      : await records.update(
          req.ctx,
          def.name,
          req.params.id,
          { ...patch, version },
          same ? { keepSame: true } : {},
        );
    return sendDoc(reply, doc);
  });

  api.delete<{ Params: { object: string; id: string } }>('/:object/:id', async (req, reply) => {
    const def = object(req.params.object);
    await records.remove(req.ctx, def.name, req.params.id, versionOf(req, {}));
    return reply.code(204).send();
  });

  api.post<{ Params: { object: string; id: string } }>(
    '/:object/:id/_restore',
    async (req, reply) => {
      const def = object(req.params.object);
      return sendDoc(reply, await records.restore(req.ctx, def.name, req.params.id));
    },
  );

  api.get<{ Params: { object: string; id: string } }>('/:object/:id/_transitions', async (req) => {
    const def = object(req.params.object);
    return { data: await records.transitions(req.ctx, def.name, req.params.id) };
  });

  api.post<{ Params: { object: string; id: string; name: string } }>(
    '/:object/:id/_transition/:name',
    async (req, reply) => {
      const def = object(req.params.object);
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};
      const version = versionOf(req, body);
      if (version === undefined)
        throw new ApiError(`${def.name}.version`, 'AP002', 'a transition needs the record version');
      const { values } = body;
      if (values !== undefined && (typeof values !== 'object' || !values || Array.isArray(values)))
        throw new ApiError(`${def.name}.values`, 'AP002', 'values is an object of field values');
      if (body['for'] !== undefined)
        signedIn(req, `${def.name}.for`, 'something on behalf of a person');
      const doc = await records.transition(
        req.ctx,
        def.name,
        req.params.id,
        req.params.name,
        version,
        {
          ...(values === undefined ? {} : { values: values as Record<string, unknown> }),
          ...(body['for'] === undefined ? {} : { for: String(body['for']) }),
        },
      );
      return sendDoc(reply, doc);
    },
  );

  // A corrected record in place of a closed one (D-250).
  api.post<{ Params: { object: string; id: string } }>(
    '/:object/:id/_amend',
    async (req, reply) => {
      const def = object(req.params.object);
      const body = req.body === undefined || req.body === null ? {} : bodyObject(req);
      const version = versionOf(req, body);
      if (version === undefined)
        throw new ApiError(`${def.name}.version`, 'AP002', 'a correction needs the record version');
      const { values } = body;
      if (values !== undefined && (typeof values !== 'object' || !values || Array.isArray(values)))
        throw new ApiError(`${def.name}.values`, 'AP002', 'values is an object of field values');
      const doc = await records.amend(
        req.ctx,
        def.name,
        req.params.id,
        version,
        values === undefined ? {} : { values: values as Record<string, unknown> },
      );
      return sendDoc(reply, doc, 201);
    },
  );

  api.get<{ Params: { object: string; id: string }; Querystring: { limit?: string } }>(
    '/:object/:id/history',
    async (req) => {
      const def = object(req.params.object);
      const limit = req.query.limit === undefined ? undefined : Number(req.query.limit);
      const data = await records.history(
        req.ctx,
        def.name,
        req.params.id,
        limit === undefined || Number.isNaN(limit) ? {} : { limit },
      );
      return { data };
    },
  );
}
