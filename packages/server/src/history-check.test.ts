// SPDX-License-Identifier: AGPL-3.0-or-later
/** A history changed by SQL is told the next morning (faz-35/07, D-352). */
import {
  applyMigration,
  createJobRunner,
  testDb,
  createPlatform,
  createRecordService,
  historyJob,
  sql,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer } from './app.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: chain\nroles: [admin, r]\n' },
  {
    path: 'objects/note.yaml',
    text: 'object: note\nfields:\n  title: { type: text }\npermissions: { r: all }\n',
  },
]).model!;

let db: Db;
let app: FastifyInstance;
const token: Record<string, string> = {};
let tenantId = '';
let other = '';
const notes: string[] = [];

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  tenantId = (await pf.createTenant('A')).id;
  other = (await pf.createTenant('B')).id;
  for (const [name, tenant, roles] of [
    ['ada', tenantId, ['admin']],
    ['rob', tenantId, ['r']],
    ['bea', other, ['admin']],
  ] as const) {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(tenant, u.id, [...roles]);
    token[name] = (await pf.issueToken(tenant, u.id, { kind: 'api_key' })).token;
  }
  const svc = createRecordService(db, model);
  for (const title of ['one', 'two', 'three']) {
    const n = await svc.insert({ tenantId }, 'note', { title });
    await svc.update({ tenantId }, 'note', n.id, { title: `${title}!`, version: 1 });
    notes.push(n.id);
  }
  await svc.insert({ tenantId: other }, 'note', { title: 'theirs' });
  app = await createServer({ db, model });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const get = async (who: string) => {
  const r = await app.inject({
    url: '/api/v1/_admin/history',
    headers: { authorization: `Bearer ${token[who]!}` },
  });
  return { status: r.statusCode, ...(r.json() as { data?: unknown }) };
};
const notices = async () =>
  (
    await db.query<{ email: string; title: string; link: string }>(
      sql`SELECT u.email, n.title, n.link FROM sd_core.notifications n
        JOIN sd_core.users u ON u.id = n.user_id ORDER BY n.created_at, n.id`,
    )
  ).map((n) => `${n.email.split('@')[0]!}: ${n.title} -> ${n.link}`);

it('looks every night, and tells admins once of what is new', async () => {
  let now = new Date('2027-03-01T12:00:00Z');
  const jobs = createJobRunner({
    db,
    model,
    jobs: new Map(),
    system: [historyJob(db, 'chain')],
    clock: () => now,
  });
  await jobs.tick();
  expect(await get('ada')).toEqual({ status: 200, data: null });
  expect((await get('rob')).status).toBe(403);

  const morning = async (day: number) => {
    now = new Date(Date.UTC(2027, 2, day, 6));
    const runs = await jobs.tick();
    expect(runs.map((r) => r.status)).toEqual(['ok']);
  };
  await morning(2);
  expect((await get('ada')).data).toEqual({
    checked_at: '2027-03-02T06:00:00.000Z',
    records: 3,
    misfits: 0,
    found: [],
  });
  expect(await notices()).toEqual([]);

  // Somebody makes it look as if "two" had always been called something else.
  await db.query(sql`UPDATE sd_core.audit SET changes = '{"title":[null,"2"]}'::jsonb
    WHERE record_id = ${notes[1]!} AND seq = 1`);
  await morning(3);
  expect((await get('ada')).data).toMatchObject({
    records: 3,
    misfits: 1,
    found: [{ object: 'note', record_id: notes[1], fault: 'changed' }],
  });
  const first =
    'ada: The history of 1 record(s) was changed in the database, outside of the app -> /admin/organisation';
  expect(await notices()).toEqual([first]);
  expect((await get('bea')).data).toMatchObject({ records: 1, misfits: 0 });

  // Known already: not again, until another one does not fit.
  await morning(4);
  expect(await notices()).toEqual([first]);
  await db.query(sql`DELETE FROM sd_core.audit WHERE record_id = ${notes[2]!}`);
  await morning(5);
  expect((await get('ada')).data).toMatchObject({ misfits: 2 });
  expect(await notices()).toEqual([first, first]);
  expect(((await get('ada')).data as { found: unknown[] }).found.at(-1)).toMatchObject({
    record_id: notes[2],
    fault: 'end',
    at: null,
  });
});
