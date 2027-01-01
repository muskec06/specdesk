// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rules between fields at every way in (faz-29/01, D-283). */
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ident, sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import { uuidv7 } from './uuid.js';
import type { Db } from '../db/types.js';
import { applyMigration, countBrokenChecks } from '../migrate/index.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/index.js';
import { importRows, parseCsv, type CsvRow } from './import.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { sampleData } from './sample.js';
import { seedBulk } from './seed.js';
import type { ValidationError } from './validate.js';

const spec = (checks: string) => {
  const { model, diagnostics } = loadSpec([
    { path: 'app.yaml', text: 'app: ck\nroles: [office, desk]\nlanguages: [tr, en]\n' },
    {
      path: 'objects/session.yaml',
      text: `object: session
naming: S-{####}
fields:
  starts_at: { type: datetime, required: true }
  ends_at: datetime
  room: text
  seats: { type: int, min: 1, max: 9 }
  least: { type: int, min: 1, max: 9, read: [office] }
  state: { type: select, options: [draft, open], required: true, readonly: true }
permissions: { office: all, desk: all }
workflow:
  field: state
  transitions:
    open: { from: draft, to: open, roles: [office] }
${checks}`,
    },
  ]);
  expect(diagnostics).toEqual([]);
  return model!;
};
const model = spec(`checks:
  end_after_start: { must: ends_at >= starts_at, message: { tr: Başlamadan bitemez, en: It cannot end before it starts } }
  room_when_open: { must: "state != 'open' or room != null", message: { tr: Salon gerekli, en: An open one needs a room }, field: room }
  enough: { must: least <= seats, message: { tr: Yer az, en: Too few seats } }
`);

const TABLE = ident(toPhysical(model).schema, 'session');
let db: Db;
let svc: RecordService;
let ctx: Ctx;
beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(spec('')));
  const pf = createPlatform(db);
  const tenantId = (await pf.createTenant('T')).id;
  const user = await pf.createUser({ email: 'o@x.test' });
  await pf.addMember(tenantId, user.id, ['office']);
  ctx = { tenantId, userId: user.id, roles: ['office'] };
  svc = createRecordService(db, model);
});
afterAll(() => db.close());

const issues = (p: Promise<unknown>) =>
  p.then(
    () => 'saved',
    (e: ValidationError) => e.issues.map((i) => `${i.target} ${i.code} ${i.message}`),
  );
const at = (h: number) => `2027-03-01T0${h}:00:00.000Z`;

describe('rules between fields', () => {
  it('refuse a new record and a change, in the words of the app, at their field', async () => {
    const no = ['session.ends_at DV029 Başlamadan bitemez'];
    expect(await issues(svc.insert(ctx, 'session', { starts_at: at(9), ends_at: at(8) }))).toEqual(
      no,
    );
    const s = await svc.insert(ctx, 'session', { starts_at: at(8), ends_at: at(9) });
    expect(
      await issues(
        svc.update(ctx, 'session', s.id, { starts_at: '2027-03-02T08:00:00Z', version: 1 }),
      ),
    ).toEqual(no);
    expect((await svc.get(ctx, 'session', s.id))!.version).toBe(1);
    expect(await issues(svc.insert(ctx, 'session', { starts_at: at(9) }))).toBe('saved');
  });

  it('are asked by a transition too', async () => {
    const s = await svc.insert(ctx, 'session', { starts_at: at(8) });
    expect(await issues(svc.transition(ctx, 'session', s.id, 'open', 1))).toEqual([
      'session.room DV029 Salon gerekli',
    ]);
    await svc.update(ctx, 'session', s.id, { room: 'A', version: 1 });
    expect(await issues(svc.transition(ctx, 'session', s.id, 'open', 2))).toBe('saved');
  });

  it('name no field the person may not read', async () => {
    const s = await svc.insert(ctx, 'session', { starts_at: at(8), seats: 5, least: 4 });
    const desk: Ctx = { ...ctx, roles: ['desk'] };
    expect(await issues(svc.update(desk, 'session', s.id, { seats: 3, version: 1 }))).toEqual([
      'session DV029 Yer az',
    ]);
  });

  it('are asked when a count or a copy that follows changes (faz-29/05)', async () => {
    const { model: m, diagnostics } = loadSpec([
      { path: 'app.yaml', text: 'app: cr\nroles: [office, desk]\n' },
      {
        path: 'objects/hall.yaml',
        text: `object: hall
naming: H-{#}
fields:
  size: int
  taken: { type: int, count: seat, read: [office] }
checks: { fits: { must: taken <= size, message: The hall is full } }
permissions: { office: all, desk: [read] }
`,
      },
      {
        path: 'objects/seat.yaml',
        text: `object: seat
naming: S-{#}
fields:
  hall: { type: link, to: hall }
  row: int
  size: { type: int, fetch: hall.size, live: true }
checks: { inside: { must: row <= size, message: No such row } }
permissions: { office: all, desk: [create] }
`,
      },
    ]);
    expect(diagnostics).toEqual([]);
    await applyMigration(db, toPhysical(m!), { model: m! });
    const s = createRecordService(db, m!);
    const hall = await s.insert(ctx, 'hall', { size: 2 });
    const seat = await s.insert(ctx, 'seat', { hall: hall.id, row: 2 });
    expect(await issues(s.update(ctx, 'hall', hall.id, { size: 1, version: 1 }))).toEqual([
      'hall.size DV028 S-1 does not allow it: No such row',
    ]);
    await s.insert(ctx, 'seat', { hall: hall.id });
    expect(await issues(s.insert(ctx, 'seat', { hall: hall.id }))).toEqual([
      'seat.hall DV028 H-1 does not allow it: The hall is full',
    ]);
    expect(await issues(s.insert({ ...ctx, roles: ['desk'] }, 'seat', { hall: hall.id }))).toEqual([
      'seat.hall DV028 a linked record does not allow it',
    ]);
    // A hall that is over already may get emptier, step by step.
    await db.query(sql`UPDATE app_cr.hall SET size = 0`);
    await s.remove(ctx, 'seat', seat.id, seat.version);
    expect((await s.get(ctx, 'hall', hall.id))!['taken']).toBe(1);
  });

  it('leave a record from before the rule alone until one of its values changes', async () => {
    const s = await svc.insert(ctx, 'session', { starts_at: at(8), ends_at: at(9) });
    await db.query(sql`UPDATE ${TABLE} SET ends_at = ${at(7)} WHERE id = ${s.id}`);
    expect(await countBrokenChecks(db, model, toPhysical(model))).toEqual([
      { object: 'session', check: 'end_after_start', count: 1, example: s.record_name },
    ]);
    // The studio asks for one object and its own organisation, and for the newest records only.
    const ask = (only: Parameters<typeof countBrokenChecks>[3]) =>
      countBrokenChecks(db, model, toPhysical(model), only);
    expect(await ask({ object: 'session', tenantId: ctx.tenantId, max: 20_000 })).toHaveLength(1);
    expect(await ask({ tenantId: uuidv7() })).toEqual([]);
    expect(await ask({ object: 'other' })).toEqual([]);
    expect(await ask({ max: 1 })).toMatchObject([{ count: 1, more: true }]);
    expect(await issues(svc.update(ctx, 'session', s.id, { room: 'B', version: 1 }))).toBe('saved');
    expect(await issues(svc.update(ctx, 'session', s.id, { ends_at: at(6), version: 2 }))).toEqual([
      'session.ends_at DV029 Başlamadan bitemez',
    ]);
  });

  it('refuse a file with a broken row, by its line', async () => {
    const r = await importRows(
      db,
      model,
      (tx) => createRecordService(tx, model),
      ctx,
      'session',
      parseCsv(`starts_at,ends_at\n${at(8)},${at(9)}\n${at(8)},${at(7)}\n`) as CsvRow[],
    );
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toContain('Başlamadan bitemez');
  });

  it('are kept by generated records', async () => {
    await db.query(sql`DELETE FROM ${TABLE}`);
    await sampleData(svc, model, ctx, { perObject: 12 });
    await seedBulk(db, svc, model, ctx, 'session', { count: 60 });
    expect(await countBrokenChecks(db, model, toPhysical(model))).toEqual([]);
  });
});

it('a value worked out of the record itself says its limit, not the name of a rule', async () => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: tours\n' },
    {
      path: 'objects/tour.yaml',
      text: `object: tour
fields:
  seats: int
  taken: int
  left: { type: int, computed: seats - taken, min: 0, read: [chief] }
permissions: { chief: all, desk: [read, create, update] }
`,
    },
  ]);
  const own = await testDb();
  await applyMigration(own, toPhysical(r.model!));
  const tours = createRecordService(own, r.model!);
  const as = (role: string): Ctx => ({
    tenantId: '01920000-0000-7000-8000-0000000000aa',
    roles: [role],
  });
  const t = await tours.insert(as('chief'), 'tour', { seats: 12, taken: 5 });
  const less = (role: string) => tours.update(as(role), 'tour', t.id, { seats: 3, version: 1 });
  await expect(less('chief')).rejects.toThrow(
    "tour.left DV028 'left' must be at least 0, not -2 (now 7)",
  );
  await expect(less('desk')).rejects.toThrow(
    'tour DV028 a value worked out of these is over its limit',
  );
  await expect(tours.insert(as('chief'), 'tour', { seats: 1, taken: 5 })).rejects.toThrow(
    "'left' must be at least 0, not -4",
  );
});
