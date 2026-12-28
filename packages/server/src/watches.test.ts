// SPDX-License-Identifier: AGPL-3.0-or-later
/** Numbers past their limit over HTTP: who sees them, and who may silence one (faz-31/07b). */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  lookAtWatches,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer } from './app.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: st\nroles: [buyer, clerk, guest]\n' },
  {
    path: 'objects/move.yaml',
    text: 'object: move\nfields:\n  item: { type: text, required: true }\n  qty: { type: int, required: true }\npermissions: { buyer: all, clerk: [read], guest: { ops: [read], only: own } }\n',
  },
  {
    path: 'views/move.yaml',
    text: "object: move\nviews:\n  stock:\n    type: report\n    group_by: [item]\n    measures: [{ measure: 'sum:qty', marks: { danger: '<10' }, watch: { to: buyer } }]\n",
  },
]).model!;

let db: Db;
let app: FastifyInstance;
const token: Record<string, string> = {};
beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  for (const [who, role] of [
    ['ann', 'buyer'],
    ['bob', 'buyer'],
    ['dee', 'clerk'],
    ['gus', 'guest'],
  ] as const) {
    const u = await pf.createUser({ email: `${who}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    token[who] = (await pf.issueToken(t.id, u.id, { kind: 'session' })).token;
    if (who === 'ann') token['key'] = (await pf.issueToken(t.id, u.id, { kind: 'api_key' })).token;
  }
  await createRecordService(db, model).insert({ tenantId: t.id }, 'move', { item: 'Bolt', qty: 4 });
  await lookAtWatches(db, model, new Date());
  app = await createServer({ db, model });
}, 60_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = async (who: string, method: 'GET' | 'PUT' | 'DELETE', url: string, body?: object) => {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token[who]}` },
    ...(body ? { payload: body } : {}),
  });
  const json = r.json<{ data?: unknown; errors?: { code: string }[] }>();
  return { status: r.statusCode, data: json.data as never, code: json.errors?.[0]?.code };
};
type Item = { id: string; keys: string[]; told: boolean; muted_by: { email: string } | null };
const LIST = '/_watches?object=move&view=stock';

it('is listed for who reads the whole report and silenced by who is told', async () => {
  const [w] = (await call('ann', 'GET', LIST)).data as Item[];
  expect(w).toMatchObject({ keys: ['Bolt'], tone: 'danger', value: '4', told: true });
  expect((await call('dee', 'GET', LIST)).data).toMatchObject([{ told: false }]);
  // Somebody with own rows only sees a report of their own; the common number is not theirs.
  expect((await call('gus', 'GET', LIST)).data).toEqual([]);
  expect((await call('ann', 'GET', '/_watches?object=move')).code).toBe('AP001');

  const at = `/_watches/${w!.id}/silence`;
  expect(await call('dee', 'PUT', at, { hours: 24 })).toMatchObject({ status: 404, code: 'PL052' });
  expect(await call('key', 'PUT', at, { hours: 24 })).toMatchObject({ code: 'AU014' });
  for (const hours of [0, 1.5, 721, '24', null])
    expect(await call('ann', 'PUT', at, { hours })).toMatchObject({ status: 422, code: 'PL051' });
  expect((await call('ann', 'PUT', '/_watches/nope/silence', { hours: 1 })).status).toBe(404);
  expect((await call('ann', 'PUT', at, { hours: 24 })).status).toBe(200);
  const work = (await call('bob', 'GET', '/_work')).data as { watches: Item[] };
  expect(work.watches[0]!.muted_by).toMatchObject({ email: 'ann@x.test' });
  expect((await call('bob', 'DELETE', at)).data).toMatchObject({ muted_until: null });
});
