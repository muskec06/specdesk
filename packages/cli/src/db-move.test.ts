// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records follow a changed spec with `db move` and `db apply` alone (faz-38/06). */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createPgliteDb,
  createPlatform,
  createRecordService,
  loadHooks,
  type Ctx,
} from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { run } from './index.js';

let root: string;
let dir: string;
let at: string[];
let ctx: Ctx;

/** The greenhouse: trays go through states, a bed counts those that grow, a label follows. */
const write = (states: string, steps: string, busy: string, more = '', views = '') => {
  mkdirSync(join(dir, 'objects'), { recursive: true });
  mkdirSync(join(dir, 'views'), { recursive: true });
  writeFileSync(join(dir, 'app.yaml'), 'app: greenhouse\nroles: [grower]\n');
  writeFileSync(
    join(dir, 'objects/bed.yaml'),
    `object: bed
title_field: name
fields:
  name: { type: text, required: true, unique: true }
  busy: { type: int, count: tray, where: status=${busy} }
permissions: { grower: all }
`,
  );
  writeFileSync(
    join(dir, 'objects/tray.yaml'),
    `object: tray
title_field: plant
fields:
  plant: { type: text, required: true }
  bed: { type: link, to: bed }
  status: { type: select, options: [${states}], default: sown, readonly: true }
  busy: { type: bool, computed: "status = '${busy}'" }
  pots: { type: table, fields: { size: { type: select, options: [${more ? 'big' : 'small, big'}] } } }
${more}permissions: { grower: all }
workflow: { field: status, transitions: { ${steps} } }
`,
  );
  writeFileSync(
    join(dir, 'objects/tag.yaml'),
    `object: tag
fields:
  tray: { type: link, to: tray }
  state: { type: select, options: [${states}], fetch: tray.status, live: true }
permissions: { grower: all }
`,
  );
  if (views) writeFileSync(join(dir, 'views/tray.yaml'), views);
};
const before = () =>
  write(
    'sown, growing, ready, sold',
    'grow: { from: sown, to: growing }, ripen: { from: growing, to: ready }, sell: { from: ready, to: sold }',
    'growing',
  );
const after = (more: string, views = '') =>
  write(
    'sown, checking, ready, sold',
    'look: { from: sown, to: checking }, pass: { from: checking, to: ready }, sell: { from: ready, to: sold }',
    'checking',
    more,
    views,
  );
const db = (...args: string[]) => run(['db', args[0]!, dir, ...args.slice(1), ...at]);
/** What the database says, by the service of the spec of now. */
async function look<T>(fn: (s: ReturnType<typeof createRecordService>) => Promise<T>): Promise<T> {
  const { model } = await loadSpecDir(dir);
  const conn = await createPgliteDb(at[1]);
  try {
    return await fn(createRecordService(conn, model!, { hooks: await loadHooks(dir, model!) }));
  } finally {
    await conn.close();
  }
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'sd-move-'));
  dir = join(root, 'app');
  at = ['--pglite', join(root, 'db')];
  before();
  const first = await db('apply');
  expect(first.stdout + first.stderr).toMatch(/applied/);
  const conn = await createPgliteDb(at[1]);
  try {
    const pf = createPlatform(conn);
    const t = await pf.createTenant('T');
    const u = await pf.createUser({ email: 'ada@x.test', full_name: 'Ada' });
    await pf.addMember(t.id, u.id, ['grower']);
    ctx = { tenantId: t.id, userId: u.id, roles: ['grower'] };
    const { model } = await loadSpecDir(dir);
    const s = createRecordService(conn, model!);
    const bed = await s.insert(ctx, 'bed', { name: 'North' });
    for (const plant of ['Basil', 'Mint', 'Mint', 'Sage']) {
      const tray = await s.insert(ctx, 'tray', {
        plant,
        bed: bed.id,
        pots: [{ size: 'small' }, { size: 'big' }],
      });
      await s.insert(ctx, 'tag', { tray: tray.id });
      if (plant !== 'Sage') await s.transition(ctx, 'tray', tray.id, 'grow', undefined);
    }
  } finally {
    await conn.close();
  }
}, 60_000);
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

it('takes a state away with db move and db apply alone', async () => {
  after('  done: { type: bool }\n  soil: { type: text, default: peat }\n');
  const plan = await db('plan');
  expect(plan.code).toBe(1);
  expect(plan.stdout).toContain("tray.status MG014 3 records have 'growing'");
  expect(plan.stdout).toContain('specdesk db move');
  expect(plan.stdout).toContain(
    `! tray.soil: 4 records are empty, the default is for new ones; specdesk db move ${dir} tray.soil =peat --user <email> fills them`,
  );
  expect((await db('apply')).stdout).toContain('nothing applied');

  // Counted first; nothing is written by that.
  expect((await db('move', 'tray.status', 'growing=checking', '--dry-run')).stdout).toBe(
    "tray.status: 3 records 'growing' -> 'checking'\ndry run: nothing written",
  );
  expect((await db('plan')).stdout).toContain("3 records have 'growing'");

  const by = ['--user', 'ada@x.test'];
  expect((await db('move', 'tray.status', 'growing=checking', ...by)).stdout).toBe(
    "tray.status: 3 records 'growing' -> 'checking'\nmoved; the history of each record says so",
  );
  expect((await db('move', 'tray.pots.size', 'small=big', ...by)).stdout).toContain('4 records');
  const done = await db('apply');
  expect([done.code, done.stdout]).toEqual([0, expect.stringContaining('! tray.soil: 4 records')]);

  await look(async (s) => {
    const { rows } = await s.list(ctx, 'tray', {
      filters: [],
      sort: [],
      limit: 9,
      offset: 0,
    } as never);
    expect(rows.map((r) => [r['plant'], r['status'], r['busy']]).sort()).toEqual([
      ['Basil', 'checking', true],
      ['Mint', 'checking', true],
      ['Mint', 'checking', true],
      ['Sage', 'sown', false],
    ]);
    const basil = rows.find((r) => r['plant'] === 'Basil')!;
    const history = await s.history(ctx, 'tray', basil.id);
    expect(history.slice(0, 2)).toMatchObject([
      {
        user_id: ctx.userId,
        action: 'update',
        changes: { pots: [2, 2, [{ n: 1, was: { size: 'small' }, is: { size: 'big' } }]] },
      },
      { user_id: ctx.userId, action: 'update', changes: { status: ['growing', 'checking'] } },
    ]);
    // Formulas, counts and copies say what the new spec says.
    const beds = await s.list(ctx, 'bed', { filters: [], sort: [], limit: 9, offset: 0 } as never);
    expect(Number(beds.rows[0]!['busy'])).toBe(3);
    const tags = await s.list(ctx, 'tag', { filters: [], sort: [], limit: 9, offset: 0 } as never);
    expect(tags.rows.map((r) => r['state']).sort()).toEqual([
      'checking',
      'checking',
      'checking',
      'sown',
    ]);
    // It goes on from there.
    expect(await s.transition(ctx, 'tray', basil.id, 'pass', undefined)).toMatchObject({
      status: 'ready',
    });
  });
  expect((await db('plan')).stdout).toBe('no changes');
}, 60_000);

it('fills what is empty, and says why it should', async () => {
  const by = ['--user', 'ada@x.test'];
  expect((await db('move', 'tray.soil', '=peat', ...by)).stdout).toContain(
    "4 records empty -> 'peat'",
  );
  after(
    '  done: { type: bool }\n  soil: { type: text, default: peat }\n',
    'object: tray\nviews: { list: { type: list, columns: [plant], filter: done=false } }\n',
  );
  const told = (await db('plan')).stdout;
  expect(told).toContain(
    '! tray.done: 4 records are empty, a filter by =false does not find them;',
  );
  expect(told).toContain('default: false keeps new ones from it');
  expect((await db('move', 'tray.done', '=false', ...by)).stdout).toContain(
    "4 records empty -> 'false'",
  );
  expect((await db('plan')).stdout).toBe('no changes');
}, 60_000);

it('refuses what it cannot do, and writes nothing', async () => {
  const no = async (...args: string[]) => {
    const r = await db('move', ...args, '--user', 'ada@x.test');
    expect(r.code).not.toBe(0);
    return (r.stdout + r.stderr).split('\n')[0];
  };
  expect(await no('tray.status', 'ready=sold')).toBe(
    "tray.status MG015 'ready' is still an option; only what the spec lacks is moved",
  );
  expect(await no('tray.status', 'growing=lost')).toMatch(
    /^tray\.status MG015 'lost' is not an option/,
  );
  expect(await no('tray.busy', '=true')).toBe('tray.busy MG015 it is computed');
  expect(await no('tag.state', 'growing=sown')).toMatch(
    /^tag\.state MG015 it follows tray\.status/,
  );
  expect(await no('tray.nope', 'a=b')).toMatch(/^tray\.nope MG015 no field/);
  expect(await no('tray.plant', 'a=b')).toMatch(/has no options that go/);
  expect(await no('tray.status', 'growing')).toMatch(/^cli db move needs/);
  expect((await db('move', 'tray.status', 'a=sown')).stderr).toContain('pass --user <email>');
  expect((await db('move', 'tray.status', 'a=sown', '--user', 'no@x.test')).stderr).toContain(
    'PL004',
  );
  expect((await db('plan', '--dry-run')).stderr).toContain('go with db move');
}, 60_000);

it('data update without a change makes no version; render finds by title', async () => {
  const update = (values: object) =>
    run([
      'data',
      'update',
      dir,
      'tray',
      'Basil',
      '--values',
      JSON.stringify(values),
      '--user',
      'ada@x.test',
      ...at,
    ]);
  const versions = () =>
    look(async (s) => {
      const { rows } = await s.list(ctx, 'tray', {
        filters: [],
        sort: [],
        limit: 9,
        offset: 0,
      } as never);
      const r = rows.find((x) => x['plant'] === 'Basil')!;
      return [r.version, (await s.history(ctx, 'tray', r.id)).length];
    });
  const was = await versions();
  expect((await update({ soil: 'peat', bed: 'North' })).stdout).toMatch(
    /^nothing to change: tray /,
  );
  expect(await versions()).toEqual(was);
  expect((await update({ soil: 'sand' })).stdout).toMatch(/^updated tray /);
  expect(await versions()).toEqual([Number(was[0]) + 1, Number(was[1]) + 1]);

  const show = (route: string) =>
    run(['render', '--text', dir, route, '--user', 'ada@x.test', ...at]);
  expect((await show('/tray/Basil')).stdout).toContain('sand');
  expect((await show('/bed/North')).stdout).toContain('North');
  const two = await show('/tray/Mint');
  expect([two.code, two.stdout]).toEqual([1, expect.stringContaining('is not one alone')]);
  expect((await show('/tray/Moss')).stderr).toContain(
    'the number, title or unique value of a record',
  );
}, 60_000);

it('says in a line that the database is behind, and what a new required field needs', async () => {
  after('  soil: { type: text, required: true }\n  done: { type: bool }\n  note: text\n');
  const user = ['--user', 'ada@x.test', ...at];
  const r = await run([
    ...'data update'.split(' '),
    dir,
    'tray',
    'Basil',
    '--values',
    '{"note":"a"}',
    ...user,
  ]);
  expect([r.code, r.stderr.split('\n')]).toEqual([
    1,
    [
      expect.stringMatching(
        /^the database is behind the spec: .*column tray\.soil required and 1 more; nothing written$/,
      ),
      `  hint: specdesk db apply ${dir} with the same database, then again`,
    ],
  ]);
  after('  soil: text\n  done: { type: bool }\n  shop: { type: text, required: true }\n');
  const no = await db('apply');
  expect(no.stdout + no.stderr).toContain('--fill <object>.<field>=<value> --user <email>');
}, 60_000);

it('renders in the language of the person, unless told another', async () => {
  after('  soil: text\n  done: { type: bool }\n');
  const conn = await createPgliteDb(at[1]);
  await createPlatform(conn).setUserLang(ctx.userId!, 'tr');
  await conn.close();
  const show = (...lang: string[]) =>
    run(['render', '--text', dir, '/tray/Basil', '--user', 'ada@x.test', ...at, ...lang]);
  const mine = (await show()).stdout;
  expect(mine).toBe((await show('--lang', 'tr')).stdout);
  expect(mine).not.toBe((await show('--lang', 'en')).stdout);
}, 60_000);
