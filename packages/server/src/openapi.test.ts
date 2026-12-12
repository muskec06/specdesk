// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadSpecDir } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { toOpenApi } from './openapi.js';

const GOLDEN = fileURLToPath(new URL('../fixtures/purchasing.openapi.json', import.meta.url));
const METHODS = ['get', 'post', 'patch', 'delete', 'put'];
const TYPES = new Set(['string', 'integer', 'number', 'boolean', 'object', 'array', 'null']);

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Structural checks of an OpenAPI 3.1 document; returns the problems found. */
function structuralIssues(doc: Json): string[] {
  const issues: string[] = [];
  if (doc['openapi'] !== '3.1.0') issues.push('openapi must be 3.1.0');
  const info = doc['info'] as Json | undefined;
  if (typeof info?.['title'] !== 'string' || typeof info['version'] !== 'string') {
    issues.push('info.title and info.version are required strings');
  }
  const ops = new Set<string>();
  const walk = (v: unknown, path: string): void => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}/${i}`));
    if (!isObj(v)) return;
    const r = v['$ref'];
    if (typeof r === 'string') {
      let target: unknown = doc;
      for (const seg of r.replace(/^#\//, '').split('/'))
        target = isObj(target) ? target[seg] : undefined;
      if (target === undefined) issues.push(`${path}: unresolved ${r}`);
    }
    const t = v['type'];
    if (path.includes('/schema') || path.includes('/schemas/')) {
      for (const x of [t].flat()) {
        if (x !== undefined && (typeof x !== 'string' || !TYPES.has(x))) {
          issues.push(`${path}: bad type ${String(x)}`);
        }
      }
    }
    for (const [k, x] of Object.entries(v)) walk(x, `${path}/${k}`);
  };
  for (const [p, item] of Object.entries(doc['paths'] as Json)) {
    if (!p.startsWith('/')) issues.push(`path ${p} must start with /`);
    const pathItem = item as Json;
    const declared = ((pathItem['parameters'] as Json[] | undefined) ?? []).map((x) => x['name']);
    for (const m of METHODS) {
      const op = pathItem[m] as Json | undefined;
      if (!op) continue;
      const id = op['operationId'] as string;
      if (ops.has(id)) issues.push(`duplicate operationId ${id}`);
      ops.add(id);
      if (!isObj(op['responses']) || !Object.keys(op['responses']).length) {
        issues.push(`${m} ${p}: no responses`);
      }
      const names = [
        ...declared,
        ...((op['parameters'] as Json[] | undefined) ?? []).map((x) => x['name']),
      ];
      for (const [, name] of p.matchAll(/\{(\w+)\}/g)) {
        if (!names.includes(name)) issues.push(`${m} ${p}: path parameter ${name} not declared`);
      }
    }
  }
  walk(doc, '#');
  return issues;
}

describe('toOpenApi', () => {
  it('describes the purchasing API (golden, structurally valid)', async () => {
    const r = await loadSpecDir(
      fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
    );
    const doc = toOpenApi(r.model!);
    expect(structuralIssues(doc)).toEqual([]);
    const text = JSON.stringify(doc, null, 2) + '\n';
    expect(JSON.stringify(toOpenApi(r.model!), null, 2) + '\n').toBe(text);
    if (process.env['UPDATE_GOLDEN'] === '1' || !existsSync(GOLDEN)) writeFileSync(GOLDEN, text);
    expect(text).toBe(readFileSync(GOLDEN, 'utf8'));

    const schemas = (doc['components'] as Json)['schemas'] as Record<string, Json>;
    expect(Object.keys(schemas)).toEqual(
      expect.arrayContaining([
        'PurchaseOrder',
        'PurchaseOrderInput',
        'PurchaseOrderPatch',
        'Errors',
      ]),
    );
    const po = schemas['PurchaseOrder']!['properties'] as Record<string, Json>;
    expect(po['approved_by']).toMatchObject({ format: 'uuid', 'x-link': 'user', readOnly: true });
    expect(po['status']).toMatchObject({ enum: expect.arrayContaining(['draft']) });
  });

  it('catches structural problems in its checker', () => {
    expect(
      structuralIssues({
        openapi: '3.0.0',
        info: {},
        paths: {
          '/x/{id}': { get: { operationId: 'a', responses: { '200': { $ref: '#/nope' } } } },
        },
      }),
    ).toEqual([
      'openapi must be 3.1.0',
      'info.title and info.version are required strings',
      'get /x/{id}: path parameter id not declared',
      '#/paths/~1x~1{id}/get/responses/200: unresolved #/nope'.replace('~1x~1{id}', '/x/{id}'),
    ]);
  });
});
