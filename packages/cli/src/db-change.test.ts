// SPDX-License-Identifier: AGPL-3.0-or-later
/** A state that becomes a tick and a new required field: one plan and one apply (faz-39/03). */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPgliteDb, createPlatform, createRecordService, type Ctx } from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { run } from './index.js';

let root = '';
let dir = '';
let at: string[] = [];
let ctx: Ctx;

const write = (options: string, more = '') => {
  mkdirSync(join(dir, 'objects'), { recursive: true });
  writeFileSync(join(dir, 'app.yaml'), 'app: bikes\nroles: [bench]\nlanguages: [en, tr]\n');
  writeFileSync(
    join(dir, 'objects/repair.yaml'),
    `object: repair
title_field: bike
fields:
  bike: { type: text, required: true }
  status: { type: select, options: [${options}], default: fresh }
${more}permissions: { bench: all }
`,
  );
  writeFileSync(
    join(dir, 'objects/tag.yaml'),
    `object: tag
fields:
  repair: { type: link, to: repair }
  state: { type: select, options: [${options}], fetch: repair.status, live: true }
permissions: { bench: all }
`,
  );
};
const WAITING = '{ value: waiting, label: { en: Waiting for parts, tr: Parça bekliyor } }';
const MORE = `  parts_due: { type: bool, default: false }
  shop: { type: text, required: true }
`;
const db = (sub: string, ...args: string[]) => run(['db', sub, dir, ...args, ...at]);

async function look<T>(fn: (s: ReturnType<typeof createRecordService>) => Promise<T>): Promise<T> {
  const { model, diagnostics } = await loadSpecDir(dir);
  expect(diagnostics).toEqual([]);
  const conn = await createPgliteDb(at[1]);
  try {
    return await fn(createRecordService(conn, model!));
  } finally {
    await conn.close();
  }
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'sd-change-'));
  dir = join(root, 'bikes');
  at = ['--pglite', join(root, 'pg')];
  write(`fresh, ${WAITING}, in_work`);
  expect((await db('apply')).code).toBe(0);
  const conn = await createPgliteDb(at[1]);
  const pf = createPlatform(conn);
  const t = await pf.createTenant('T');
  const u = await pf.createUser({ email: 'ann@x.test' });
  await pf.addMember(t.id, u.id, ['bench']);
  ctx = { tenantId: t.id, userId: u.id, roles: ['bench'] };
  await conn.close();
  await look(async (s) => {
    for (const [bike, status] of [
      ['Red', 'waiting'],
      ['Blue', 'waiting'],
      ['Green', 'waiting'],
      ['White', 'fresh'],
    ] as const) {
      const r = await s.insert(ctx, 'repair', { bike, status });
      await s.insert(ctx, 'tag', { repair: r.id });
    }
  });
}, 60_000);
afterAll(() => rmSync(root, { recursive: true, force: true }));

const CHANGE = [
  '--move',
  'repair.status:waiting=in_work,parts_due=true',
  '--fill',
  'repair.shop=Main street',
];

it('tells what the records lack, changes them in one go, and the history says so', async () => {
  write('fresh, in_work', MORE);
  const plan = await db('plan');
  expect(plan.code).toBe(1);
  expect(plan.stdout).toContain(
    'repair.shop MG016 4 records have no value, and it is required now\n  hint: specdesk db apply <dir> --fill',
  );
  expect(plan.stdout).toContain("repair.status MG014 3 records have 'waiting'");
  expect((await db('apply')).stdout).toContain('nothing applied');

  const tried = await db('plan', ...CHANGE);
  expect(tried).toMatchObject({ code: 0, stderr: '' });
  const lines = [
    "repair.status: 3 records 'waiting' -> 'in_work', parts_due 'true'",
    "repair.shop: 4 records empty -> 'Main street'",
  ];
  for (const l of lines) expect(tried.stdout.split('\n')).toContain(l);
  // The try left everything as it was.
  expect((await db('plan')).stdout).toBe(plan.stdout);

  expect((await db('apply', ...CHANGE)).stderr).toMatch(/pass --user/);
  const done = await db('apply', ...CHANGE, '--user', 'ann@x.test');
  expect(done).toMatchObject({ code: 0, stderr: '' });
  for (const l of lines) expect(done.stdout.split('\n')).toContain(l);
  expect(done.stdout).toContain(
    '! repair.parts_due: 1 record is empty, the default is for new ones; specdesk db move ' +
      `${dir} repair.parts_due =false --user <email> fills them`,
  );
  expect((await db('plan')).stdout).toBe('no changes');

  await look(async (s) => {
    const { rows } = await s.list(ctx, 'repair', { sort: [{ field: 'bike', dir: 'asc' }] });
    expect(rows.map((r) => [r['bike'], r['status'], r['parts_due'], r['shop']])).toEqual([
      ['Blue', 'in_work', true, 'Main street'],
      ['Green', 'in_work', true, 'Main street'],
      ['Red', 'in_work', true, 'Main street'],
      ['White', 'fresh', null, 'Main street'],
    ]);
    const tags = await s.list(ctx, 'tag', {});
    expect(tags.rows.map((r) => r['state']).sort()).toEqual([
      'fresh',
      'in_work',
      'in_work',
      'in_work',
    ]);
    const entries = await s.history(ctx, 'repair', rows[0]!.id);
    expect(entries.map((e) => e.changes)).toEqual(
      expect.arrayContaining([
        { status: ['waiting', 'in_work'], parts_due: [null, true] },
        { shop: [null, 'Main street'] },
      ]),
    );
    // What the state was called, in both languages.
    expect(entries.find((e) => e.changes?.['status']?.[1] === 'in_work')?.names).toEqual({
      options: { status: { waiting: { en: 'Waiting for parts', tr: 'Parça bekliyor' } } },
    });
  });
}, 60_000);

it('refuses what cannot be, and changes nothing', async () => {
  const no = async (...a: string[]) => {
    const r = await db('apply', ...a, '--user', 'ann@x.test');
    expect(r.code).not.toBe(0);
    return (r.stderr || r.stdout).split('\n')[0];
  };
  expect(await no('--move', 'repair.status')).toMatch(/^cli --move takes/);
  expect(await no('--fill', 'shop')).toMatch(/^cli --fill takes/);
  expect(await no('--fill', 'repair.status=lost')).toMatch(/^repair\.status MG015 'lost'/);
  expect(await no('--move', 'repair.status:gone=fresh,nope=1')).toBe(
    "repair.status MG015 no other field 'nope' in repair to set beside it; if it is an option, give it a move of its own: repair.status:nope=1",
  );
  expect(
    (await run(['db', 'move', dir, 'repair.status', 'a=fresh', '--fill', 'x.y=1', ...at])).stderr,
  ).toMatch(/--move and --fill go with/);
}, 60_000);

it('keeps the label a person wrote when the spec forgets it', async () => {
  write('fresh, waiting, in_work', MORE);
  expect((await db('apply')).code).toBe(0);
  write('fresh, in_work', MORE);
  expect((await db('apply')).code).toBe(0);
  await look(async (s) => {
    const { rows } = await s.list(ctx, 'repair', { filter: { bike: 'Red' } } as never);
    const entries = await s.history(ctx, 'repair', rows[0]!.id);
    expect(JSON.stringify(entries.map((e) => e.names))).toContain('Parça bekliyor');
  });
}, 60_000);
