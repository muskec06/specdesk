// SPDX-License-Identifier: AGPL-3.0-or-later
/** What people do around records: comments, assignments, watches, search, proposals, timelines. */
import {
  SEARCH_LIMIT,
  createOpenWatches,
  createStandIns,
  myApprovals,
  myWork,
  searchApp,
  type QueryIssue,
} from '@specdesk/core';
import { type FastifyInstance, type FastifyRequest } from 'fastify';
import { signedIn } from './auth.js';
import { ApiError, QueryError } from './errors.js';
import type { AppParts } from './route-parts.js';
import { bodyObject } from './route-parts.js';

export function workRoutes(
  api: FastifyInstance,
  { db, model, records, comments, assignments, proposals, timeline, object }: AppParts,
): void {
  // Comments on a record (faz-15/01a).
  type CommentParams = { object: string; id: string; comment: string };

  api.get<{ Params: { object: string; id: string } }>('/:object/:id/_comments', async (req) => {
    const def = object(req.params.object);
    return { data: await comments.list(req.ctx, def.name, req.params.id) };
  });

  api.post<{ Params: { object: string; id: string } }>(
    '/:object/:id/_comments',
    async (req, reply) => {
      const def = object(req.params.object);
      const c = await comments.add(req.ctx, def.name, req.params.id, bodyObject(req)['body']);
      return reply.code(201).send({ data: c });
    },
  );

  api.patch<{ Params: CommentParams }>('/:object/:id/_comments/:comment', async (req) => {
    const def = object(req.params.object);
    const p = req.params;
    return {
      data: await comments.edit(req.ctx, def.name, p.id, p.comment, bodyObject(req)['body']),
    };
  });

  api.delete<{ Params: CommentParams }>('/:object/:id/_comments/:comment', async (req, reply) => {
    const def = object(req.params.object);
    await comments.remove(req.ctx, def.name, req.params.id, req.params.comment);
    return reply.code(204).send();
  });

  // Assignments of a record (faz-15/02a).
  // What waits for the caller (faz-17/03): open assignments, proposals to decide.
  const watches = createOpenWatches(db, model);

  api.get('/_work', async (req) => ({
    data: await myWork(req.ctx, {
      assignments,
      proposals,
      watches,
      approvals: (ctx) => myApprovals(db, model, records, ctx),
    }),
  }));

  // Numbers past their limit (faz-31/07b): of a report, and silencing one for a time.
  api.get<{ Querystring: { object?: unknown; view?: unknown } }>('/_watches', async (req) => {
    const { object, view } = req.query;
    if (typeof object !== 'string' || typeof view !== 'string')
      throw new ApiError('view', 'AP001', 'name the report: ?object=&view=');
    return { data: await watches.list(req.ctx, { object, view }) };
  });

  const silence = async (req: FastifyRequest<{ Params: { id: string } }>, hours: unknown) => {
    // Others read who silenced it: a person does, not a key.
    signedIn(req, 'watch', 'who is told of a limit');
    return { data: await watches.silence(req.ctx, req.params.id, hours as number | null) };
  };

  api.put<{ Params: { id: string } }>('/_watches/:id/silence', (req) =>
    silence(req, bodyObject(req)['hours'] ?? 0),
  );

  api.delete<{ Params: { id: string } }>('/_watches/:id/silence', (req) => silence(req, null));

  // Who runs transitions for the caller while they are away (faz-24/03c). Naming somebody
  // hands over rights, so a key does not do it.
  const standIns = createStandIns(db, model);

  api.get('/_stand_in', async (req) => ({ data: await standIns.get(req.ctx) }));

  api.put('/_stand_in', async (req) => {
    signedIn(req, 'stand_in', 'who stands in for a person');
    return { data: await standIns.set(req.ctx, bodyObject(req)) };
  });

  api.delete('/_stand_in', async (req) => {
    signedIn(req, 'stand_in', 'who stands in for a person');
    return { data: await standIns.end(req.ctx) };
  });

  type AssignmentParams = { object: string; id: string; assignment: string };

  api.get<{ Params: { object: string; id: string } }>('/:object/:id/_assignments', async (req) => {
    const def = object(req.params.object);
    return { data: await assignments.list(req.ctx, def.name, req.params.id) };
  });

  api.post<{ Params: { object: string; id: string } }>(
    '/:object/:id/_assignments',
    async (req, reply) => {
      const def = object(req.params.object);
      const b = bodyObject(req);
      const a = await assignments.assign(req.ctx, def.name, req.params.id, {
        user: String(b['user'] ?? ''),
        ...(b['due_date'] === undefined ? {} : { due_date: b['due_date'] as string | null }),
      });
      return reply.code(201).send({ data: a });
    },
  );

  api.patch<{ Params: AssignmentParams }>('/:object/:id/_assignments/:assignment', async (req) => {
    const def = object(req.params.object);
    const b = bodyObject(req);
    const patch: { due_date?: string | null; done?: true } = {};
    if ('due_date' in b) patch.due_date = b['due_date'] as string | null;
    if ('done' in b) patch.done = b['done'] as true;
    const p = req.params;
    return { data: await assignments.update(req.ctx, def.name, p.id, p.assignment, patch) };
  });

  api.delete<{ Params: AssignmentParams }>(
    '/:object/:id/_assignments/:assignment',
    async (req, reply) => {
      const def = object(req.params.object);
      await assignments.remove(req.ctx, def.name, req.params.id, req.params.assignment);
      return reply.code(204).send();
    },
  );

  // Search across the app (faz-16/02): a few hits per readable object.
  api.get<{ Querystring: { q?: string; limit?: string } }>('/_search', async (req) => {
    const limit = req.query.limit === undefined ? undefined : Number(req.query.limit);
    if (
      limit !== undefined &&
      !(Number.isInteger(limit) && limit >= 1 && limit <= SEARCH_LIMIT.max)
    )
      throw new QueryError([
        {
          target: 'limit',
          code: 'QL005',
          message: `invalid limit '${req.query.limit}'`,
          hint: `limit 1..${SEARCH_LIMIT.max}`,
        },
      ]);
    const r = await searchApp(records, model, req.ctx, req.query.q ?? '', limit);
    if (r.length && 'code' in r[0]!) throw new QueryError(r as QueryIssue[]);
    return { data: r };
  });

  // Proposals (faz-15/05a): agents propose, people approve or reject.
  api.get<{
    Querystring: { object?: string; id?: string; status?: string; limit?: string };
  }>('/_proposals', async (req) => {
    const q = req.query;
    const status = q.status ?? 'open';
    if (!['open', 'approved', 'rejected', 'all'].includes(status))
      throw new ApiError('status', 'AP001', 'status must be open, approved, rejected or all');
    const limit = q.limit === undefined ? NaN : Number(q.limit);
    const data = await proposals.list(req.ctx, {
      status: status as 'open',
      ...(q.object ? { object: q.object } : {}),
      ...(q.id ? { id: q.id } : {}),
      ...(Number.isFinite(limit) ? { limit } : {}),
    });
    return { data };
  });

  api.post('/_proposals', async (req, reply) => {
    const b = bodyObject(req);
    const str = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : undefined);
    const p = await proposals.propose(req.ctx, {
      object: str('object') ?? '',
      operation: (str('operation') ?? '') as 'insert',
      reason: str('reason') ?? '',
      ...(str('id') ? { id: str('id')! } : {}),
      ...(str('transition') ? { transition: str('transition')! } : {}),
      ...(typeof b['version'] === 'number' ? { version: b['version'] } : {}),
      ...(b['values'] === undefined ? {} : { values: b['values'] as Record<string, unknown> }),
    });
    return reply.code(201).send({ data: p });
  });

  api.get<{ Params: { proposal: string } }>('/_proposals/:proposal', async (req) => ({
    data: await proposals.get(req.ctx, req.params.proposal),
  }));

  api.post<{ Params: { proposal: string } }>('/_proposals/:proposal/approve', async (req) => {
    // What leaves by email needs a signed-in person (D-264).
    if ((await proposals.get(req.ctx, req.params.proposal)).operation === 'send')
      signedIn(req, 'send', 'what leaves by email');
    const r = await proposals.approve(req.ctx, req.params.proposal);
    return { data: r.proposal };
  });

  api.post<{ Params: { proposal: string } }>('/_proposals/:proposal/reject', async (req) => {
    const b = req.body === undefined || req.body === null ? {} : bodyObject(req);
    return { data: await proposals.reject(req.ctx, req.params.proposal, b['note']) };
  });

  type TimelineQuery = { limit?: string; before?: string };

  const pageOpts = (q: TimelineQuery) => {
    const limit = q.limit === undefined ? NaN : Number(q.limit);
    return {
      ...(Number.isFinite(limit) ? { limit } : {}),
      ...(q.before ? { before: q.before } : {}),
    };
  };

  api.get<{ Params: { object: string }; Querystring: TimelineQuery }>(
    '/:object/_timeline',
    async (req) => {
      const def = object(req.params.object);
      return timeline.object(req.ctx, def.name, pageOpts(req.query));
    },
  );

  api.get<{ Params: { object: string; id: string }; Querystring: TimelineQuery }>(
    '/:object/:id/_timeline',
    async (req) => {
      const def = object(req.params.object);
      return timeline.record(req.ctx, def.name, req.params.id, pageOpts(req.query));
    },
  );
}
