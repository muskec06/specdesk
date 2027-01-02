// SPDX-License-Identifier: AGPL-3.0-or-later
/** The routes an app adds itself, in its API description (D-420). */
import { humanize, ROUTE_PREFIX, type Field, type RouteDef } from '@specdesk/spec';
import { valueSchema } from './openapi-objects.js';
import { type Json, ERRORS, bodyOf, json, nullable } from './openapi-parts.js';

const withDefault = (f: Field): Json => ({
  ...valueSchema(f, true),
  ...(f.default === undefined ? {} : { default: f.default }),
});

/** In an address every value is text; several choices are a list with commas. */
const param = (f: Field): Json => ({
  name: f.name,
  in: 'query',
  required: f.required && f.default === undefined,
  schema: withDefault(f),
  ...(f.type === 'multiselect' ? { style: 'form', explode: false } : {}),
});

export function routePaths(routes: readonly RouteDef[]): Json {
  const out: Json = {};
  for (const r of routes) {
    const properties = Object.fromEntries(
      r.gives.map((f) => {
        const s = valueSchema(f, false);
        return [f.name, f.required ? s : nullable(s)];
      }),
    );
    const row: Json = {
      type: 'object',
      required: r.gives.map((f) => f.name),
      additionalProperties: false,
      properties,
    };
    const must = r.takes.filter((f) => f.required && f.default === undefined).map((f) => f.name);
    const takes = Object.fromEntries(
      r.takes.map((f) => [f.name, f.required ? withDefault(f) : nullable(withDefault(f))]),
    );
    const body = bodyOf(takes, must);
    out[`${ROUTE_PREFIX}/${r.name}`] = {
      [r.method]: {
        operationId: `app_${r.name}`,
        summary: r.description ?? humanize(r.name),
        tags: ['app'],
        description: `For ${r.roles.join(', ')}`,
        ...(r.method === 'get'
          ? r.takes.length
            ? { parameters: r.takes.map(param) }
            : {}
          : { requestBody: must.length ? body : { ...body, required: false } }),
        responses: {
          '200': json({
            type: 'object',
            required: ['data'],
            properties: { data: r.many ? { type: 'array', items: row } : row },
          }),
          ...ERRORS,
        },
      },
    };
  }
  return out;
}
