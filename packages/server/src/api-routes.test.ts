// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The API description is whole (faz-27/03): every route the server has is described, and nothing
 * is described that the server does not have.
 */
import { applyMigration, memoryStore, testDb, toPhysical } from '@specdesk/core';
import { loadSpec, loadSpecDir } from '@specdesk/spec';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createServer } from './app.js';
import { toOpenApi } from './openapi.js';
import { routesOf } from './testing.js';

/** What the examples do not use. */
const WHOLE = loadSpec([
  {
    path: 'app.yaml',
    text: "app: whole\nroles: [clerk]\nsignals: { heat: { type: int, of: place, write: [clerk], alerts: [{ when: '>1', to: clerk }] } }\nroutes:\n  peek: { method: get, roles: [clerk], takes: { day: date }, gives: { name: text }, many: true }\n  put_in: { method: post, roles: [clerk], takes: { sure: bool }, gives: { id: { type: link, to: place } } }\n",
  },
  {
    path: 'objects/place.yaml',
    text: `object: place
fields:
  name: { type: text }
  within: { type: link, to: place }
permissions: { clerk: all }
`,
  },
  { path: 'hooks/_routes.ts', text: 'export const peek = 1;\nexport const put_in = 1;\n' },
  {
    path: 'views/place.yaml',
    text: 'object: place\nviews:\n  all: { type: tree, parent: within }\n',
  },
]);

/** The route a described path reaches: fixed words win over parameters, like in the router. */
function reached(routes: string[], method: string, path: string): string | undefined {
  const parts = path.replace(/\{\w+\}/g, '1').split('/');
  return routes
    .filter((r) => {
      const [m, p] = r.split(' ') as [string, string];
      const own = p.split('/');
      return (
        m === method &&
        own.length === parts.length &&
        own.every((s, i) => s.startsWith(':') || s === parts[i])
      );
    })
    .sort((a, b) => a.split(':').length - b.split(':').length)[0];
}

describe('the API description', () => {
  it('has every route and only those', async () => {
    const described = new Set<string>();
    let routes: string[] = [];
    const dead: string[] = [];
    const examples = await Promise.all(
      ['helpdesk', 'purchasing'].map((name) =>
        loadSpecDir(fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url))),
      ),
    );
    for (const model of [...examples, WHOLE].map((r) => r.model!)) {
      const db = await testDb();
      await applyMigration(db, toPhysical(model), { model });
      const file = () => Promise.resolve(new Uint8Array());
      const app = await createServer({
        db,
        model,
        files: memoryStore(),
        secretKey: 'a key for this test only, 32 characters',
        pdf: file as never,
        reportFile: file as never,
        takeOut: { app: () => [], specdesk: '0' },
      });
      await app.ready();
      routes = routesOf(app);
      expect(routes.length).toBeGreaterThan(90);
      for (const [path, item] of Object.entries(toOpenApi(model)['paths'] as object))
        for (const m of ['get', 'post', 'put', 'patch', 'delete'].filter((x) => x in item)) {
          const route = reached(routes, m.toUpperCase(), path);
          if (route) described.add(route);
          else dead.push(`${m.toUpperCase()} ${path}`);
        }
      await app.close();
      await db.close();
    }
    // Sign-in elsewhere and sending by email are there when the host sets them up.
    const optional = /oidc|_send$/;
    expect(dead.filter((d) => !optional.test(d))).toEqual([]);
    expect(routes.filter((r) => !described.has(r))).toEqual([]);
  }, 60_000);
});
