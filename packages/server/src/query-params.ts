// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * No parameter in vain (D-415): a route refuses a query parameter it does not know, before it reads
 * the body. What it knows is what the API description says of it.
 */
import { didYouMean, type SpecModel } from '@specdesk/spec';
import type { FastifyRequest } from 'fastify';
import { API_PREFIX } from './constants.js';
import { ApiError } from './errors.js';
import { toOpenApi } from './openapi.js';

interface Param {
  name: string;
  in: string;
  schema?: { type?: unknown };
}
type Json = Record<string, unknown>;

/** They take the fields of an object, and say themselves what is no field. */
const BY_FIELD = new Set([
  'GET /:object',
  'GET /:object/_aggregate',
  'GET /:object/_deleted',
  'GET /:object/_tree/:field',
  'GET /_reports/:object/:view',
]);
const BY_OTHERS = new Set([
  // An identity provider adds what it likes (RFC 6749, 4.1.2).
  'GET /_auth/oidc/callback',
  // Handed on to the app of an unsaved spec, which asks the same of its own routes.
  'GET /_studio/sandbox/:id/*',
]);
/** Routes of the studio are in no description: it is no API of the app. */
const STUDIO: Record<string, Param[]> = {
  'GET /_studio/file': [{ name: 'path', in: 'query' }],
};

/** `/item/{id}/_pdf` and `/:object/:id/_pdf` in one form. */
const shape = (path: string): string => path.replace(/\{\w+\}|:\w+/g, '*');

/** What each route takes in its query, by `METHOD /shape`. */
export function queryParams(model: SpecModel): Map<string, Map<string, Param>> {
  const doc = toOpenApi(model);
  const names = new Set(model.objects.map((o) => o.name));
  const out = new Map<string, Map<string, Param>>();
  const add = (key: string, params: readonly Param[]) => {
    const own = out.get(key) ?? new Map<string, Param>();
    for (const p of params) if (p.in === 'query') own.set(p.name, p);
    out.set(key, own);
  };
  const whole = (p: Json): Param =>
    typeof p['$ref'] === 'string'
      ? (p['$ref']
          .slice(2)
          .split('/')
          .reduce((at, k) => at[k] as Json, doc) as unknown as Param)
      : (p as unknown as Param);
  for (const [path, item] of Object.entries(doc['paths'] as Record<string, Json>)) {
    const [, first = '', ...rest] = path.split('/');
    const at = shape(names.has(first) ? ['', '*', ...rest].join('/') : path);
    const common = (item['parameters'] ?? []) as Json[];
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      const op = item[method] as Json | undefined;
      if (op)
        add(
          `${method.toUpperCase()} ${at}`,
          [...common, ...((op['parameters'] ?? []) as Json[])].map(whole),
        );
    }
  }
  for (const [key, params] of Object.entries(STUDIO)) add(key, params);
  return out;
}

const YES: Record<string, string> = { true: 'true', 1: 'true', false: 'false', 0: 'false' };

/** The check of a request; it reads the description once, when the first parameter comes. */
export function queryGuard(model: SpecModel): (req: FastifyRequest) => void {
  let known: ReturnType<typeof queryParams> | undefined;
  return (req) => {
    const query = req.query as Record<string, string>;
    const given = Object.keys(query);
    const route = req.routeOptions.url?.slice(API_PREFIX.length);
    if (!given.length || route === undefined) return;
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    if (BY_FIELD.has(`${method} ${route}`) || BY_OTHERS.has(`${method} ${route}`)) return;
    known ??= queryParams(model);
    const params = known.get(`${method} ${shape(route)}`) ?? new Map<string, Param>();
    const names = [...params.keys()];
    for (const name of given) {
      const p = params.get(name);
      if (!p) {
        const near = names.length ? didYouMean(name, names) : undefined;
        throw new ApiError(
          name.slice(0, 100),
          'AP010',
          `unknown parameter '${name.slice(0, 100)}'; nothing was done`,
          [near, names.length ? `there are: ${names.join(', ')}` : 'this route takes none']
            .filter(Boolean)
            .join('; '),
        );
      }
      if (p.schema?.type !== 'boolean') continue;
      const yes = YES[query[name]!];
      if (yes === undefined)
        throw new ApiError(
          name,
          'AP010',
          `'${name}' is true or false, not '${query[name]!.slice(0, 100)}'; nothing was done`,
          `${name}=true or ${name}=false`,
        );
      query[name] = yes;
    }
  };
}
