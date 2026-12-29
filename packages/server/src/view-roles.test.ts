// SPDX-License-Identifier: AGPL-3.0-or-later
/** A view for some roles (faz-35/05, D-350): for the others its address says it is not there. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpec, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer } from './app.js';

const spec = loadSpec([
  { path: 'app.yaml', text: 'app: dairy\nroles: [master, crew]\n' },
  {
    path: 'objects/weighing.yaml',
    text: 'object: weighing\nfields: { cellar: text, loss: int }\npermissions: { master: all, crew: [read] }\n',
  },
  {
    path: 'views/weighing.yaml',
    text: `object: weighing
views:
  losses: { type: report, group_by: [cellar], measures: ['sum:loss'], roles: [master] }
  sheet: { type: print, sections: [{ fields: [cellar] }], roles: [master] }
`,
  },
]);
let db: Db;
let app: FastifyInstance;
let id = '';
const drawn: (string | undefined)[] = [];
const token: Record<string, string> = {};
beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  const model = spec.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  for (const role of ['master', 'crew']) {
    const u = await pf.createUser({ email: `${role}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    token[role] = (await pf.issueToken(t.id, u.id, { kind: 'session' })).token;
  }
  const svc = createRecordService(db, model);
  id = (await svc.insert({ tenantId: t.id }, 'weighing', { cellar: 'A', loss: 3 })).id;
  app = await createServer({
    db,
    model,
    pdf: (_db, _ctx, _object, _id, o) => {
      drawn.push(o.view);
      return Promise.resolve(new Uint8Array([1]));
    },
  });
}, 60_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

const get = async (who: string, url: string) => {
  const r = await app.inject({
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token[who]}` },
  });
  return [r.statusCode, /"code":"(\w+)"/.exec(r.body)?.[1]];
};

it('answers its roles and nobody else', async () => {
  for (const url of ['/_reports/weighing/losses', `/weighing/${id}/pdf/sheet`]) {
    expect(await get('master', url)).toEqual([200, undefined]);
    expect(await get('crew', url)).toEqual([404, 'AP003']);
  }
  expect(drawn).toEqual(['sheet']);
  // The records are theirs to read, and so is the plain print of them.
  expect(await get('crew', '/weighing')).toEqual([200, undefined]);
  expect(await get('crew', `/weighing/${id}/pdf`)).toEqual([200, undefined]);
});

it('is not in what the app of the others knows', async () => {
  const views = async (who: string) =>
    (
      await app.inject({
        url: '/api/v1/_spec',
        headers: { authorization: `Bearer ${token[who]}` },
      })
    )
      .json<SpecModel>()
      .views!.map((v) => v.name);
  expect(await views('master')).toEqual(['losses', 'sheet']);
  expect(await views('crew')).toEqual([]);
});
