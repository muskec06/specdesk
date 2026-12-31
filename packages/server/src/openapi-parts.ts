// SPDX-License-Identifier: AGPL-3.0-or-later
/** Pieces every part of the API description uses: references, answers, errors, parameters. */
import type { Field } from '@specdesk/spec';

export type Json = Record<string, unknown>;

/** PascalCase schema name: purchase_order → PurchaseOrder. */
export function pascal(name: string): string {
  return name.replace(/(^|_)([a-z0-9])/g, (_m, _s: string, c: string) => c.toUpperCase());
}

export const ref = (name: string): Json => ({ $ref: `#/components/schemas/${name}` });

export function text(f: Field): string {
  return f.label['en'] ?? Object.values(f.label)[0] ?? f.name;
}

export const nullable = (s: Json): Json => {
  const t = s['type'];
  return { ...s, type: Array.isArray(t) ? [...t, 'null'] : [t, 'null'] };
};

export const errorResponse = (description: string): Json => ({
  description,
  content: { 'application/json': { schema: ref('Errors') } },
});

export const ERRORS: Json = {
  '400': { $ref: '#/components/responses/BadRequest' },
  '401': { $ref: '#/components/responses/Unauthorized' },
  '403': { $ref: '#/components/responses/Forbidden' },
  '404': { $ref: '#/components/responses/NotFound' },
  '422': { $ref: '#/components/responses/Unprocessable' },
};

export const json = (schema: Json, description = 'OK'): Json => ({
  description,
  content: { 'application/json': { schema } },
});

export const ID_PARAM: Json = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};

export const IF_MATCH: Json = {
  name: 'If-Match',
  in: 'header',
  required: false,
  description: 'Record version, e.g. "3" (instead of version in the body)',
  schema: { type: 'string' },
};

export const IDEMPOTENCY_KEY: Json = {
  name: 'Idempotency-Key',
  in: 'header',
  required: false,
  description: 'A UUID, becomes the id: the same one again answers with the record it made',
  schema: { type: 'string', format: 'uuid' },
};

export const dataOf = (name: string): Json => ({
  type: 'object',
  required: ['data'],
  properties: { data: ref(name) },
});

export const PROPOSAL_PARAM: Json = {
  name: 'proposal',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};

export const bodyOf = (properties: Record<string, Json>, required: string[]): Json => ({
  required: true,
  content: {
    'application/json': {
      schema: { type: 'object', ...(required.length ? { required } : {}), properties },
    },
  },
});
