// SPDX-License-Identifier: AGPL-3.0-or-later
/** Copies with `live: true` say what their source says, whatever happens to it (D-284). */
import { auditMisfits } from './audit-chain.js';
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgDb } from '../db/pg.js';
import { testDb } from '../db/testing.js';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { HookFn } from '../hooks/index.js';
import type { LiveEvent } from '../live/live.js';
import { applyMigration } from '../migrate/index.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/index.js';
import { createEraser } from './erase.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';

const FOLLOW = `  course_name: { type: text, fetch: session.course.name, live: true }
  starts: { type: datetime, fetch: session.starts, live: true }
  fee: { type: money, fetch: session.fee, live: true }
  total: { type: money, computed: fee * people, max: 1000 }
`;
const spec = (follow = FOLLOW, half = 'price / 2') => {
  const { model, diagnostics } = loadSpec([
    { path: 'app.yaml', text: 'app: cp\ncurrency: EUR\nroles: [office, desk]\n' },
    {
      path: 'objects/course.yaml',
      text: `object: course
fields:
  name: { type: text, required: true }
  price: { type: money, default: 10 }
  half: { type: money, computed: ${half} }
permissions: { office: all }
`,
    },
    {
      path: 'objects/session.yaml',
      text: `object: session
fields:
  course: { type: link, to: course }
  title: { type: text, fetch: course.name, live: true }
  was: { type: text, fetch: course.name }
  half: { type: money, fetch: course.half, live: true }
  starts: datetime
  fee: { type: money, default: 5 }
  taken: { type: int, count: booking }
  income: { type: money, sum: booking.total }
  here: { type: int, count: booking, where: course_name=Yoga }
permissions: { office: all }
`,
    },
    {
      path: 'objects/booking.yaml',
      text: `object: booking
naming: B-{####}
fields:
  session: { type: link, to: session }
  people: { type: int, default: 1 }
${follow}  status: { type: select, options: [asked, held, closed], default: asked, readonly: true }
permissions: { office: all, desk: { ops: [read], where: course_name=Yoga } }
workflow:
  field: status
  locked: [closed]
  transitions:
    hold: { from: asked, to: held, roles: [office] }
    close: { from: [asked, held], to: closed, roles: [office] }
    reopen: { from: closed, to: asked, roles: [office] }
`,
    },
    {
      path: 'objects/person.yaml',
      text: `object: person
fields: { name: { type: text, required: true, personal: true }, note: text }
permissions: { office: all }
`,
    },
    {
      path: 'objects/visit.yaml',
      text: `object: visit
fields:
  person: { type: link, to: person }
  who: { type: text, fetch: person.name, live: true, personal: true }
  day: date
  state: { type: select, options: [open, shut], default: open, readonly: true }
permissions: { office: all }
workflow:
  field: state
  locked: [shut]
  transitions:
    shut: { from: open, to: shut, roles: [office] }
    open: { from: shut, to: open, roles: [office] }
`,
    },
  ]);
  expect(diagnostics).toEqual([]);
  return model!;
};

// The nightly runs this on PostgreSQL too, where saves really happen at the same moment.
const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];
let dbs = 0;
async function open(): Promise<[Db, () => Promise<void>]> {
  if (!PG_URL) {
    const own = await testDb();
    return [own, () => own.close()];
  }
  const name = `specdesk_copies_${Date.now()}_${dbs++}`;
  const root = createPgDb(PG_URL);
  await root.exec(`CREATE DATABASE ${name}`);
  const own = createPgDb(PG_URL.replace(/\/[^/]*$/, `/${name}`));
  return [
    own,
    async () => {
      await own.close();
      await root.exec(`DROP DATABASE ${name}`);
      await root.close();
    },
  ];
}

const model = spec();
const physical = toPhysical(model);
let db: Db;
let close: () => Promise<void>;
let svc: RecordService;
let ctx: Ctx;
beforeAll(async () => {
  [db, close] = await open();
  await applyMigration(db, physical, { model });
  const pf = createPlatform(db);
  const tenantId = (await pf.createTenant('T')).id;
  const user = await pf.createUser({ email: 'o@x.test' });
  await pf.addMember(tenantId, user.id, ['office']);
  ctx = { tenantId, userId: user.id, roles: ['office'] };
  svc = createRecordService(db, model);
});
afterAll(async () => {
  expect(await auditMisfits(db)).toEqual([]);
  await close();
});

const add = (o: string, v: Record<string, unknown>) => svc.insert(ctx, o, v);
const get = async (o: string, id: string) => (await svc.get(ctx, o, id))!;
const set = async (o: string, id: string, v: Record<string, unknown>) =>
  svc.update(ctx, o, id, { ...v, version: (await get(o, id)).version });
const setup = async (name = 'Yoga') => {
  const course = await add('course', { name });
  const session = await add('session', {
    course: course.id,
    starts: '2027-01-02T10:00:00.123456Z',
  });
  const booking = await add('booking', { session: session.id, people: 2 });
  return { course, session, booking };
};

describe('copies that follow', () => {
  it('a new record has them, and nobody types them', async () => {
    const { booking } = await setup();
    expect(booking).toMatchObject({ course_name: 'Yoga', fee: '5.0000', total: '10.0000' });
    expect(new Date(booking['starts'] as string).toISOString()).toBe('2027-01-02T10:00:00.123Z');
    await expect(add('booking', { course_name: 'x' })).rejects.toThrow('DV009');
    await expect(set('booking', booking.id, { fee: 1 })).rejects.toThrow('DV009');
  });

  it('a new name reaches both objects, a plain copy stays', async () => {
    const { course, session, booking } = await setup();
    await set('course', course.id, { name: 'Pilates', price: 30 });
    const s = await get('session', session.id);
    expect(s).toMatchObject({
      title: 'Pilates',
      was: 'Yoga',
      half: '15.0000',
      version: 1,
      here: 0,
    });
    const b = await get('booking', booking.id);
    expect(b).toMatchObject({ course_name: 'Pilates', version: 1 });
    expect(b['updated_at']).toEqual(booking['updated_at']);
    expect(await svc.history(ctx, 'booking', booking.id)).toHaveLength(1);
  });

  it('formulas and sums over a copy follow too; a limit in the way refuses the save', async () => {
    const { session, booking } = await setup();
    await set('session', session.id, { fee: 20 });
    expect(await get('booking', booking.id)).toMatchObject({ fee: '20.0000', total: '40.0000' });
    expect(await get('session', session.id)).toMatchObject({ income: '40.0000', taken: 1 });
    const no = set('session', session.id, { fee: 600 });
    await expect(no).rejects.toThrow(
      `DV028 ${booking['record_name'] as string} does not allow it: 'total' must be at most 1000`,
    );
    expect(await get('session', session.id)).toMatchObject({ fee: '20.0000', income: '40.0000' });
  });

  it('another link, here or on the way, brings the new values; none empties them', async () => {
    const { session, booking } = await setup();
    const other = await setup('Chess');
    await set('session', session.id, { course: other.course.id });
    expect(await get('booking', booking.id)).toMatchObject({ course_name: 'Chess' });
    await set('session', session.id, { course: null });
    expect(await get('booking', booking.id)).toMatchObject({ course_name: null, fee: '5.0000' });
    await set('booking', booking.id, { session: other.session.id });
    expect(await get('booking', booking.id)).toMatchObject({ course_name: 'Chess' });
    await set('booking', booking.id, { session: null });
    expect(await get('booking', booking.id)).toMatchObject({
      course_name: null,
      starts: null,
      total: null,
    });
  });

  it('a locked record keeps what it says until it is opened again', async () => {
    const { course, booking } = await setup();
    await svc.transition(ctx, 'booking', booking.id, 'close', undefined);
    await set('course', course.id, { name: 'Later' });
    expect(await get('booking', booking.id)).toMatchObject({ course_name: 'Yoga' });
    await svc.transition(ctx, 'booking', booking.id, 'reopen', undefined);
    expect(await get('booking', booking.id)).toMatchObject({ course_name: 'Later' });
  });

  it('one in the trash follows as well', async () => {
    const { course, booking } = await setup();
    await svc.remove(ctx, 'booking', booking.id, booking.version);
    await set('course', course.id, { name: 'Meanwhile' });
    await svc.restore(ctx, 'booking', booking.id);
    expect(await get('booking', booking.id)).toMatchObject({ course_name: 'Meanwhile' });
  });

  it('a hook sets the link, not the copy', async () => {
    const { session } = await setup('Hooked');
    const fn = (...[, doc]: Parameters<HookFn>) => {
      doc['session'] = session.id;
      doc['course_name'] = 'typed';
    };
    const hooks = new Map([['booking', { before_save: [{ name: 'h', fn }] }]]);
    const withHooks = createRecordService(db, model, { hooks });
    const b = await withHooks.insert(ctx, 'booking', { people: 3 });
    expect(b).toMatchObject({ course_name: 'Hooked', total: '15.0000' });
  });

  it('those who may see a changed record hear of it', async () => {
    const { course, booking } = await setup();
    const heard: LiveEvent[] = [];
    const stop = await db.listen!('specdesk_live', (p) => heard.push(JSON.parse(p) as LiveEvent));
    await set('course', course.id, { name: 'Judo' });
    await new Promise((r) => setTimeout(r, 50));
    await stop();
    expect(heard.find((e) => e.id === booking.id)).toMatchObject({
      object: 'booking',
      action: 'recount',
      by: null,
      owner: ctx.userId,
      rows: [{ course_name: 'Judo' }, { course_name: 'Yoga' }],
    });
  });

  it('saves at the same moment leave no old name behind', async () => {
    const { course, session } = await setup('Start');
    const done = await Promise.allSettled(
      Array.from({ length: 24 }, (_, i) =>
        i % 6 === 5
          ? svc.update(ctx, 'course', course.id, { name: `N${i}`, version: 0 }, { latest: true })
          : add('booking', { session: session.id }),
      ),
    );
    // One of two that wait for each other may be told to try again.
    for (const r of done) if (r.status === 'rejected') expect(String(r.reason)).toContain('DA004');
    expect(done.filter((r) => r.status === 'fulfilled').length).toBeGreaterThan(18);
    const { name } = await get('course', course.id);
    const list = await svc.list(ctx, 'booking', { filter: { session: session.id }, limit: 100 });
    expect(new Set(list.rows.map((b) => b['course_name']))).toEqual(new Set([name]));
    expect(await get('session', session.id)).toMatchObject({ title: name, taken: list.total });
  });

  // Needs two connections (the nightly run has them). Without a copy or count of its own the group
  // does not hold the course it moves to.
  it.skipIf(!PG_URL)(
    'a group moved to a course while that gets its name: its pupils have the new one',
    async () => {
      const file = (name: string, fields: string) => ({
        path: `objects/${name}.yaml`,
        text: `object: ${name}\nfields:\n${fields}permissions: { office: all }\n`,
      });
      const far = loadSpec([
        { path: 'app.yaml', text: 'app: cr\nroles: [office]\n' },
        file('course', '  name: text\n'),
        file('team', '  course: { type: link, to: course }\n'),
        file(
          'pupil',
          '  team: { type: link, to: team }\n  learns: { type: text, fetch: team.course.name, live: true }\n',
        ),
      ]).model!;
      await applyMigration(db, toPhysical(far), { model: far });
      const all = createRecordService(db, far);
      const [from, to] = [
        await all.insert(ctx, 'course', { name: 'Old' }),
        await all.insert(ctx, 'course', { name: 'Before' }),
      ];
      const team = await all.insert(ctx, 'team', { course: from.id });
      const pupil = await all.insert(ctx, 'pupil', { team: team.id });
      let moved: Promise<unknown> | undefined;
      await db.transaction(async (tx) => {
        await createRecordService(tx, far).update(ctx, 'course', to.id, {
          name: 'After',
          version: 1,
        });
        moved = all.update(ctx, 'team', team.id, { course: to.id, version: 1 });
        await new Promise((r) => setTimeout(r, 300));
      });
      await moved;
      expect((await all.get(ctx, 'pupil', pupil.id))!['learns']).toBe('After');
    },
  );

  it('ten thousand bookings have the new name within one save', async () => {
    const { course, session } = await setup('Big');
    await db.query(sql`INSERT INTO app_cp.booking (id, tenant_id, record_name, session, people, course_name, fee, total)
      SELECT gen_random_uuid(), ${ctx.tenantId}, 'X-' || n, ${session.id}, 1, 'Big', 5, 5
      FROM generate_series(1, 10000) n`);
    const heard: string[] = [];
    const stop = await db.listen!('specdesk_live', (p) => heard.push(p));
    const t = Date.now();
    await set('course', course.id, { name: 'Bigger' });
    const took = Date.now() - t;
    await stop();
    const [n] = await db.query(sql`SELECT count(*)::int AS n FROM app_cp.booking
      WHERE course_name = 'Bigger' AND session = ${session.id}`);
    expect(n).toEqual({ n: 10_001 });
    expect(heard.length).toBeLessThan(80);
    expect(took).toBeLessThan(15_000);
  }, 30_000);
});

describe('erasing a person', () => {
  const erased = async (o: string, id: string) =>
    createEraser(db, model).eraseRecord(ctx.tenantId, o, id, () => Promise.resolve(true));

  it('at the source takes the copies along', async () => {
    const p = await add('person', { name: 'Ada Lovelace' });
    const v = await add('visit', { person: p.id });
    expect(v['who']).toBe('Ada Lovelace');
    const shut = await add('visit', { person: p.id });
    await svc.transition(ctx, 'visit', shut.id, 'shut', undefined);
    await erased('person', p.id);
    const after = (await get('visit', v.id))['who'];
    expect(after).toBe((await get('person', p.id))['name']);
    expect(after).not.toContain('Ada');
    expect((await get('visit', shut.id))['who']).toBe(after);
    // Nor does the history of the visits, which the keeping job never looks at (faz-29/05).
    const old = await db.query(sql`SELECT changes FROM sd_core.audit
      WHERE object = 'visit' AND record_id = ANY(${[v.id, shut.id]}::uuid[])`);
    expect(old.length).toBeGreaterThan(2);
    expect(JSON.stringify(old)).not.toContain('Ada');
  });

  it('at a closed copy stays when it is opened again; another person follows', async () => {
    const p = await add('person', { name: 'Mary Somerville' });
    const v = await add('visit', { person: p.id });
    await svc.transition(ctx, 'visit', v.id, 'shut', undefined);
    await erased('visit', v.id);
    await svc.transition(ctx, 'visit', v.id, 'open', undefined);
    expect((await get('visit', v.id))['who']).toBeNull();
    const other = await add('person', { name: 'Emmy' });
    await set('visit', v.id, { person: other.id });
    await set('person', other.id, { name: 'Emmy Noether' });
    expect((await get('visit', v.id))['who']).toBe('Emmy Noether');
  });

  it('at the copy stays: the source does not bring the name back', async () => {
    const p = await add('person', { name: 'Grace Hopper' });
    const [old, young] = [
      await add('visit', { person: p.id }),
      await add('visit', { person: p.id }),
    ];
    await erased('visit', old.id);
    await set('person', p.id, { name: 'Grace B. Hopper' });
    expect((await get('visit', old.id))['who']).toBeNull();
    expect((await get('visit', young.id))['who']).toBe('Grace B. Hopper');
  });
});

it('a new field, a copy that starts to follow and a new formula at the source are filled', async () => {
  const other = await testDb();
  const old = spec(
    '  course_name: { type: text, fetch: session.course.name }\n  fee: { type: money, fetch: session.fee }\n  total: { type: money, computed: fee * people }\n',
  );
  await applyMigration(other, toPhysical(old), { model: old });
  const tenantId = (await createPlatform(other).createTenant('T')).id;
  const c: Ctx = { tenantId };
  const one = createRecordService(other, old);
  const course = await one.insert(c, 'course', { name: 'Yoga' });
  const session = await one.insert(c, 'session', {
    course: course.id,
    starts: '2027-01-02T10:00:00Z',
  });
  const open = await one.insert(c, 'booking', { session: session.id });
  const shut = await one.insert(c, 'booking', { session: session.id });
  await one.transition(c, 'booking', shut.id, 'close', undefined);
  await one.update(c, 'course', course.id, { name: 'New', version: 1 });
  const next = spec(FOLLOW, 'price / 4');
  await applyMigration(other, toPhysical(next), { model: next });
  const two = createRecordService(other, next);
  expect(await two.get(c, 'booking', open.id)).toMatchObject({ course_name: 'New' });
  const kept = await two.get(c, 'booking', shut.id);
  expect(kept).toMatchObject({ course_name: 'Yoga' });
  expect(kept!['starts']).not.toBeNull();
  expect(await two.get(c, 'session', session.id)).toMatchObject({ half: '2.5000', here: 1 });
  await other.close();
}, 30_000);
