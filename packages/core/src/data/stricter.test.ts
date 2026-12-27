// SPDX-License-Identifier: AGPL-3.0-or-later
/** A pattern on a text, and fields unique together (faz-31/05, D-306). */
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyMigration,
  countBrokenChecks,
  countTaken,
  createPgDb,
  createPlatform,
  createRecordService,
  importRows,
  parseCsv,
  formatImport,
  sampleData,
  seedBulk,
  testDb,
  toPhysical,
  type CsvRow,
  type Ctx,
  type Db,
  type RecordService,
} from '../index.js';

const spec = (more = '', code = '{ type: text }') => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: st\nroles: [desk]\n' },
    {
      path: 'objects/room.yaml',
      text: 'object: room\ntitle_field: name\nfields: { name: text }\npermissions: { desk: all }\n',
    },
    {
      path: 'objects/booking.yaml',
      text: `object: booking
fields:
  code: ${code}
  room: { type: link, to: room }
  day: { type: date }
  from_room: { type: text, fetch: room.name }
  lines: { type: table, fields: { part: { type: text, pattern: 'P\\d', pattern_message: Like P1 } } }
${more}permissions: { desk: all }
`,
    },
  ]);
  if (!r.model) throw new Error(JSON.stringify(r.diagnostics));
  return r.model;
};
const CODE = `{ type: text, pattern: '[A-Z]{2}-\\d{4}', pattern_message: { en: Like AB-1234, tr: AB-1234 gibi } }`;
const strict = spec('unique: [[room, day]]\n', CODE);

// The nightly runs this on PostgreSQL too, where saves really happen at the same moment.
const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];
let dbs = 0;
async function open(): Promise<[Db, () => Promise<void>]> {
  if (!PG_URL) {
    const own = await testDb();
    return [own, () => own.close()];
  }
  const name = `specdesk_stricter_${Date.now()}_${dbs++}`;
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
async function start(
  model = strict,
): Promise<{ db: Db; svc: RecordService; ctx: Ctx; room: string; close: () => Promise<void> }> {
  const [db, close] = await open();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const tenantId = (await pf.createTenant('T')).id;
  const user = await pf.createUser({ email: 'a@x.test', full_name: 'A', password: 'password-1' });
  await pf.addMember(tenantId, user.id, ['desk']);
  const ctx: Ctx = { tenantId, userId: user.id, roles: ['desk'] };
  const svc = createRecordService(db, model);
  const room = (await svc.insert(ctx, 'room', { name: 'North' })).id;
  return { db, svc, ctx, room, close };
}
const rows = (text: string): CsvRow[] => {
  const r = parseCsv(text);
  if (!Array.isArray(r)) throw r;
  return r;
};
const no = (p: Promise<unknown>) =>
  p.then(
    () => 'saved',
    (e: Error) => e.message,
  );

describe('on every way in', () => {
  let s: Awaited<ReturnType<typeof start>>;
  beforeAll(async () => {
    s = await start();
  });
  afterAll(() => s.close());

  it('refuses a text that does not fit, also in a row', async () => {
    const { svc, ctx } = s;
    expect(await no(svc.insert(ctx, 'booking', { code: 'ab-1', lines: [{ part: 'x' }] }))).toBe(
      'booking.code DV030 Like AB-1234\nbooking.lines[0].part DV030 Like P1',
    );
    const ok = await svc.insert(ctx, 'booking', { code: 'AB-1234', lines: [{ part: 'P1' }] });
    expect(await no(svc.update(ctx, 'booking', ok.id, { code: 'AB-12345', version: 1 }))).toBe(
      'booking.code DV030 Like AB-1234',
    );
    expect((await svc.update(ctx, 'booking', ok.id, { code: null, version: 1 })).code).toBeNull();
  });

  it('refuses the same values together, not one of them, nor an empty one', async () => {
    const { svc, ctx, room } = s;
    const first = await svc.insert(ctx, 'booking', { room, day: '2027-01-01' });
    const again = { room, day: '2027-01-01' };
    expect(await no(svc.insert(ctx, 'booking', again))).toBe(
      "booking.room DA014 values of 'room, day' are already used together",
    );
    await svc.insert(ctx, 'booking', { room, day: '2027-01-02' });
    await svc.insert(ctx, 'booking', { room });
    await svc.insert(ctx, 'booking', { room });
    // A deleted one is not in the way; it cannot come back while another has its values.
    await svc.remove(ctx, 'booking', first.id, 1);
    const next = await svc.insert(ctx, 'booking', again);
    expect(await no(svc.restore(ctx, 'booking', first.id))).toBe(
      `booking.room DV023 a value is now used by ${next.record_name}`,
    );
    await svc.remove(ctx, 'booking', next.id, 1);
    expect(await no(svc.restore(ctx, 'booking', first.id))).toBe('saved');
  });

  it('says both of a file, by its line', async () => {
    const { db, ctx } = s;
    const r = await importRows(
      db,
      strict,
      (tx) => createRecordService(tx, strict),
      ctx,
      'booking',
      rows(
        'code,room,day\nAB-0001,North,2027-03-01\nzz,North,2027-03-02\nAB-0002,North,2027-03-01\n',
      ),
    );
    const said = formatImport(r, 'b.csv');
    expect(said).toMatch(/b\.csv:3 code DV030/);
    expect(said).toMatch(/b\.csv:4 room DA014/);
  });

  it('one of two writers at once gets the place', async () => {
    const { svc, ctx, room } = s;
    for (let day = 10; day < 20; day++) {
      const got = await Promise.all(
        [1, 2, 3].map(() => no(svc.insert(ctx, 'booking', { room, day: `2027-02-${day}` }))),
      );
      expect(got.filter((x) => x === 'saved')).toHaveLength(1);
      expect(got.filter((x) => x.includes('DA014'))).toHaveLength(2);
    }
  });
});

describe('sample data', () => {
  it('fits the pattern and is unique together', async () => {
    const s = await start();
    try {
      const made = await sampleData(s.svc, strict, s.ctx, { perObject: 12 });
      expect(made.get('booking')!.length).toBe(12);
      const codes = made.get('booking')!.flatMap((d) => (d.code as string | null) ?? []);
      expect(codes.length).toBeGreaterThan(3);
      for (const c of codes) expect(c).toMatch(/^[A-Z]{2}-\d{4}$/);
      await seedBulk(s.db, s.svc, strict, s.ctx, 'booking', { count: 300 });
    } finally {
      await s.close();
    }
  });
});

describe('records from before', () => {
  it('are counted and named; an index waits for them, a pattern does not', async () => {
    const s = await start(spec());
    try {
      const { db, svc, ctx, room } = s;
      const names: string[] = [];
      for (const [day, code] of [
        ['2027-01-01', 'old'],
        ['2027-01-01', 'AB-1111'],
        ['2027-01-02', 'AB-2222'],
      ])
        names.push((await svc.insert(ctx, 'booking', { room, day, code })).record_name);
      const next = toPhysical(strict);
      expect(await countTaken(db, next)).toEqual([
        { object: 'booking', fields: ['room', 'day'], count: 2, example: names.slice(0, 2) },
      ]);
      expect(await no(applyMigration(db, next, { model: strict }))).toBe(
        `booking MG013 2 records have the same room, day as another one, e.g. ${names[0]} and ${names[1]}\n  hint: correct or delete one of them, then apply again; nothing was changed`,
      );
      const [row] = (await svc.list(ctx, 'booking', {})).rows.filter(
        (r) => r.record_name === names[1],
      );
      await svc.update(ctx, 'booking', row!.id, { day: '2027-01-05', version: 1 });
      expect(await countBrokenChecks(db, strict, next)).toMatchObject([
        { check: 'pattern of code', count: 1, example: names[0] },
      ]);
      await applyMigration(db, next, { model: strict });
      expect(await countTaken(db, next)).toEqual([]);
      // Another field of the old one can change.
      const old = (await svc.list(ctx, 'booking', {})).rows.find((r) => r.code === 'old')!;
      const now = createRecordService(db, strict);
      expect(await no(now.update(ctx, 'booking', old.id, { day: '2027-01-09', version: 1 }))).toBe(
        'saved',
      );
    } finally {
      await s.close();
    }
  });
});
