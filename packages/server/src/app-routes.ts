// SPDX-License-Identifier: AGPL-3.0-or-later
/** The routes an app adds itself (D-420), at /_app/<name>: functions of hooks/_routes.ts. */
import { DataError, runRoute, type AskSender, type Routes } from '@specdesk/core';
import { ROUTE_PREFIX, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { API_PREFIX } from './constants.js';
import { ApiError } from './errors.js';
import { bodyObject, type AppParts } from './route-parts.js';

/** Who may not call a route is told so before its parameters are looked at. */
export function routeGate(model: SpecModel): (req: FastifyRequest) => void {
  const at = `${API_PREFIX}${ROUTE_PREFIX}/`;
  const routes = new Map(model.app.routes?.map((r) => [`${at}${r.name}`, r]));
  return (req) => {
    const path = req.url.split('?')[0]!;
    if (!path.startsWith(at)) return;
    const roles = req.ctx.roles ?? [];
    const r = routes.get(path);
    // `/:object/:id` would take it, and speak of an object nobody meant.
    if (r?.method !== req.method.toLowerCase().replace('head', 'get')) {
      const named = r?.roles.some((x) => roles.includes(x));
      throw new ApiError(
        path.slice(API_PREFIX.length, API_PREFIX.length + 100),
        'AP003',
        named ? `${r!.name} is asked with ${r!.method.toUpperCase()}` : 'the app has no such route',
        'GET /api/v1/openapi.json has the routes you may call',
      );
    }
    if (!r.roles.some((x) => roles.includes(x)))
      throw new DataError(
        r.name,
        'PE001',
        `${roles.join(', ') || 'no role'} cannot call ${r.name}`,
        {
          hint: `allowed roles: ${r.roles.join(', ')}`,
        },
      );
    // What its function reads and writes is not for a list of objects to say.
    if (req.ctx.limits)
      throw new DataError(r.name, 'PE002', `this key may not call ${r.name}`, {
        hint: 'it is limited to some objects; a route of the app needs a key with roles alone',
      });
  };
}

export function appRoutes(
  api: FastifyInstance,
  {
    db,
    model,
    notifier,
    recordsOn,
  }: AppParts & { recordsOn: (tx: AppParts['db']) => AppParts['records'] },
  functions: Routes | undefined,
  /** Brings their questions to other servers (D-422). */
  send?: AskSender,
): void {
  for (const route of model.app.routes ?? [])
    api.route({
      method: route.method === 'get' ? 'GET' : 'POST',
      url: `${ROUTE_PREFIX}/${route.name}`,
      handler: async (req) => {
        const fn = functions?.get(route.name);
        if (!fn) throw new ApiError(route.name, 'AP011', `${route.name} has no function here`);
        const raw =
          route.method === 'get'
            ? (req.query as Record<string, unknown>)
            : req.body == null
              ? {}
              : bodyObject(req);
        const ctx = { ...req.ctx, roles: req.ctx.roles ?? [] };
        return {
          data: await runRoute({
            ...{ db, model, route, fn, ctx, raw, records: recordsOn, notifier },
            ...(send ? { send } : {}),
          }),
        };
      },
    });
}
