// SPDX-License-Identifier: AGPL-3.0-or-later
/** Review of phase 35: older values, notices of the platform, silencing (D-195, D-345, D-352). */
import { loadSpec, modelFor } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { createSignalSilence } from '../live/silence.js';
import { applyMigration } from '../migrate/store.js';
import { createInbox } from '../notify/inbox.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { parseAggregate } from './aggregate.js';
import { checkHistories } from './history-check.js';
import { readableNotices } from './notices.js';
import { parseQuery } from './query.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';

const model = loadSpec([
  {
    path: 'app.yaml',
    text: `app: rr
roles: [admin, reader, lead, light, chief, sensor]
signals:
  noise: { type: decimal, of: article, read: [light, chief], write: [sensor], alerts: [{ when: '>80', to: light }] }
  gas: { type: decimal, of: article, read: [chief], write: [sensor], alerts: [{ when: '>80', to: chief }] }
`,
  },
  {
    path: 'objects/article.yaml',
    text: `object: article
title_field: title
fields:
  title: { type: text, required: true }
  status: { type: select, options: [draft, rejected, published], default: draft, readonly: true }
workflow:
  field: status
  final: [published]
  transitions:
    reject: { from: draft, to: rejected, roles: [lead] }
    redo: { from: rejected, to: draft, roles: [lead] }
    publish: { from: draft, to: published, roles: [lead] }
permissions:
  reader: { ops: [read], where: status=published }
  light: [read]
  sensor: [read]
  chief: [read]
  lead: all
`,
  },
]).model!;

let db: Db;
let svc: RecordService;
let a = '';
const who: Record<string, Ctx> = {};
beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  for (const role of ['admin', 'reader', 'lead', 'light', 'chief']) {
    const u = await pf.createUser({ email: `${role}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    who[role] = { tenantId: t.id, userId: u.id, roles: [role] };
  }
  svc = createRecordService(db, model);
  const lead = who['lead']!;
  const one = await svc.insert(lead, 'article', { title: 'A' });
  const two = await svc.insert(lead, 'article', { title: 'B' });
  a = one.id;
  let v = one.version;
  for (const step of ['reject', 'redo', 'publish'])
    v = (await svc.transition(lead, 'article', a, step, v)).version;
  await svc.transition(lead, 'article', two.id, 'publish', two.version);
});
afterAll(() => db.close());

it('asks the history only of records whose history the reader sees', async () => {
  const ask = async (role: string, q: string) => {
    const ctx = who[role]!;
    const def = modelFor(model, ctx.roles!).objects[0]!;
    const p = parseQuery(def, new URLSearchParams(q), ctx);
    if (Array.isArray(p)) throw new Error(p[0]!.message);
    return (await svc.list(ctx, 'article', p)).rows.map((r) => r['title']).sort();
  };
  expect(await ask('lead', 'status[was]=rejected')).toEqual(['A']);
  expect(await ask('lead', 'status[never]=rejected')).toEqual(['B']);
  // Published ones are all the reader knows of: not that one of them was sent back once.
  expect(await ask('reader', 'status[was]=rejected')).toEqual([]);
  expect(await ask('reader', 'status[never]=rejected')).toEqual(['A', 'B']);
  expect(await ask('reader', 'status[was]=published')).toEqual(['A', 'B']);

  const reached = async (role: string) => {
    const ctx = who[role]!;
    const def = modelFor(model, ctx.roles!).objects[0]!;
    const p = parseAggregate(def, new URLSearchParams('_reached=status'), ctx, model.objects);
    if (Array.isArray(p)) throw new Error(p[0]!.message);
    return Object.fromEntries(
      (await svc.aggregate(ctx, 'article', p)).map((r) => [r.key, r.values[0]]),
    );
  };
  expect(await reached('lead')).toEqual({ draft: 2, rejected: 1, published: 2 });
  expect(await reached('reader')).toEqual({ published: 2 });
});

it('silences nothing that the person does not see', async () => {
  const silence = createSignalSilence(db, model);
  // `light` is told of the noise, but does not know that there is gas.
  expect(await silence.get(who['light']!, 'article', a)).toMatchObject({ told: false });
  await expect(silence.set(who['light']!, 'article', a, 4)).rejects.toThrow(/PL052/);
  expect(await silence.set(who['chief']!, 'article', a, 4)).toMatchObject({ told: true });
});

it('tells an admin without a role in the app that the history was changed', async () => {
  const at = new Date();
  expect(await checkHistories(db, 'rr', at)).toBe(0);
  const change = (seq: number) =>
    db.query(sql`UPDATE sd_core.audit SET changes = '{"title":["x","y"]}'
      WHERE record_id = ${a} AND seq = ${seq}`);
  await change(3);
  expect(await checkHistories(db, 'rr', at)).toBe(1);
  expect(await checkHistories(db, 'rr', at)).toBe(0);
  // An earlier entry of the same record is news again.
  await change(2);
  expect(await checkHistories(db, 'rr', at)).toBe(1);
  const admin = who['admin']!;
  const seen = await readableNotices(db, model, admin, await createInbox(db).list(admin));
  expect(seen.map((n) => n.title)).toEqual([
    expect.stringContaining('was changed in the database'),
    expect.stringContaining('was changed in the database'),
  ]);
});
