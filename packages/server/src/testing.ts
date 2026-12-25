// SPDX-License-Identifier: AGPL-3.0-or-later
/** Helpers of the tests that look at every route (faz-27/03, 04). */
import type { FastifyInstance } from 'fastify';
import { API_PREFIX } from './constants.js';

/** `METHOD /path/:param` of every route, read from Fastify's own tree. */
export function routesOf(app: FastifyInstance): string[] {
  const out: string[] = [];
  const at: string[] = [];
  for (const line of app.printRoutes({ commonPrefix: false }).split('\n')) {
    const m = /^((?:[│ ] {3})*)[├└]── (\S+)(?: \((.*)\))?$/.exec(line);
    if (!m) continue;
    const depth = m[1]!.length / 4;
    at.length = depth;
    at.push(m[2]!);
    const path = at.join('');
    if (path.startsWith(`${API_PREFIX}/`))
      for (const method of (m[3] ?? '').split(', ').filter((x) => x && x !== 'HEAD'))
        out.push(`${method} ${path.slice(API_PREFIX.length)}`);
  }
  return out;
}
