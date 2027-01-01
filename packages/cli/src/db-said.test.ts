// SPDX-License-Identifier: AGPL-3.0-or-later
/** What `db plan` says of a change to an app in use (faz-41/02): the change of the acceptance run. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  countUnasked,
  createEmailRules,
  createKeeping,
  createPgliteDb,
  createPlatform,
  createRecordService,
  planMigration,
  toPhysical,
  type Ctx,
} from '@specdesk/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { run } from './index.js';
import { loadSpecDir } from '@specdesk/spec';

let root: string;
let dir: string;
let at: string[];
let ctx: Ctx;
let other: Ctx;

const BEFORE = {
  cost: 'cost: decimal',
  allergens: 'nuts, fish',
  grams: 'int',
  code: 'text',
  keep: '1 year',
  subject: 'New dish',
  rules: '',
};
const AFTER = {
  cost: 'price: { type: decimal, min: 5, renamed_from: cost }',
  allergens: 'peanut, tree_nut, fish',
  grams: '{ type: int, max: 500 }',
  code: "{ type: text, pattern: '[A-Z]{3}', pattern_message: Three letters }",
  keep: '2 years',
  subject: 'A new dish',
  rules: "rules: { code: { require_if: 'price[gt]=10' } }",
};
function write(o: typeof BEFORE): void {
  writeFileSync(
    join(dir, 'objects', 'dish.yaml'),
    `object: dish
naming: D-{###}
fields:
  name: text
  mail: { type: text, format: email }
  day: date
  ${o.cost}
  allergens: { type: multiselect, options: [${o.allergens}] }
  code: ${o.code}
  parts: { type: table, fields: { what: text, grams: ${o.grams} } }
permissions: { boss: all }
keep: { for: ${o.keep}, after: day, then: delete }
emails:
  made: { on: create, to: mail, subject: ${o.subject}, text: Look }
`,
  );
  writeFileSync(
    join(dir, 'views', 'dish.yaml'),
    `object: dish
views:
  form:
    type: form
    layout: [{ fields: [name, code] }]
    ${o.rules}
`,
  );
}
const cli = (...args: string[]) => run([...args, ...at]);
async function open<T>(
  fn: (db: Awaited<ReturnType<typeof createPgliteDb>>) => Promise<T>,
): Promise<T> {
  const db = await createPgliteDb(at[1]);
  try {
    return await fn(db);
  } finally {
    await db.close();
  }
}
const spec = async () => {
  const { model, diagnostics } = await loadSpecDir(dir);
  expect(diagnostics).toEqual([]);
  return model!;
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'sd-said-'));
  dir = join(root, 'bistro');
  at = ['--pglite', join(root, 'pg')];
  for (const d of ['objects', 'views']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'app.yaml'), 'app: bistro\nroles: [boss]\n');
  write(BEFORE);
  expect((await cli('db', 'apply', dir)).stdout).toMatch(/applied$/);
  const model = await spec();
  await open(async (db) => {
    const pf = createPlatform(db);
    const u = await pf.createUser({ email: 'ann@x.test' });
    const [t, o] = [await pf.createTenant('T'), await pf.createTenant('O')];
    for (const x of [t, o]) await pf.addMember(x.id, u.id, ['boss', 'admin']);
    ctx = { tenantId: t.id, userId: u.id, roles: ['boss', 'admin'] };
    other = { ...ctx, tenantId: o.id };
    const s = createRecordService(db, model);
    const parts = [
      { what: 'Bread', grams: 80 },
      { what: 'Oil', grams: 900 },
    ];
    await s.insert(ctx, 'dish', { name: 'Soup', cost: '12.00', allergens: ['nuts'], parts });
    await s.insert(ctx, 'dish', { name: 'Tea', cost: '3.00', code: 'tea' });
    await s.insert(ctx, 'dish', { name: 'Pie, warm', cost: '8.00', allergens: ['nuts', 'fish'] });
    await s.insert(other, 'dish', { name: 'Secret', cost: '1.00' });
    const emails = createEmailRules(db, model, true);
    const made = (await emails.list(t.id)).rules[0]!;
    await emails.set({ tenantId: t.id, userId: u.id }, 'dish', 'made', true, made.key);
    const keeping = createKeeping(db, model);
    const rule = (await keeping.list(t.id))[0]!.rule;
    await keeping.set({ tenantId: t.id, userId: u.id }, 'dish', true, rule);
  });
}, 60_000);
afterAll(() => rmSync(root, { recursive: true, force: true }));

it('brings the rows of a table with their record', async () => {
  const get = async (...a: string[]) => {
    const r = await cli(
      'data',
      'export',
      dir,
      'dish',
      '--user',
      'ann@x.test',
      '--tenant',
      ctx.tenantId,
      ...a,
    );
    expect(r.stderr).toBe('');
    return r.stdout;
  };
  expect(
    (await get('--lines', 'parts', '--columns', 'name,cost', '--filter', 'sort=name')).split(
      '\r\n',
    ),
  ).toEqual([
    'Record,Name,Cost,Parts: What,Parts: Grams',
    'D-003,"Pie, warm",8.000000,,',
    'D-001,Soup,12.000000,Bread,80',
    'D-001,Soup,12.000000,Oil,900',
    'D-002,Tea,3.000000,,',
  ]);
  expect(
    (
      await get(
        '--lines',
        'parts',
        '--names',
        '--columns',
        'parts.grams,name',
        '--filter',
        'name=Soup',
      )
    ).split('\r\n'),
  ).toEqual(['record_name,name,parts.grams', 'D-001,Soup,80', 'D-001,Soup,900']);
  const json = JSON.parse(
    await get('--lines', 'parts', '--format', 'json', '--columns', 'name', '--filter', 'sort=name'),
  ) as Record<string, unknown>[];
  expect(json.map((r) => r['parts'])).toEqual([
    [],
    [
      { what: 'Bread', grams: 80 },
      { what: 'Oil', grams: 900 },
    ],
    [],
  ]);
  const file = join(root, 'x.xlsx');
  expect(await get('--lines', 'parts', '--format', 'xlsx', '--out', file)).toBe(`wrote ${file}`);
  const no = await cli(
    'data',
    'export',
    dir,
    'dish',
    '--user',
    'ann@x.test',
    '--tenant',
    ctx.tenantId,
    '--lines',
    'name',
  );
  expect(no.stderr).toBe("dish.name DA002 'name' is no table of 'dish'\n  hint: tables: parts");
}, 60_000);

it('says in a dry run what would change in the rows of a table', async () => {
  const values = JSON.stringify({ parts: [{ what: 'Bread', grams: 90 }, { what: 'Salt' }] });
  const as = ['--user', 'ann@x.test', '--tenant', ctx.tenantId];
  const r = await cli(
    'data',
    'update',
    dir,
    'dish',
    'D-001',
    '--values',
    values,
    ...as,
    '--dry-run',
  );
  expect(r.stderr).toBe('');
  expect(r.stdout).toContain(
    '  parts[1] Bread: grams 80 -> 90\n  parts[2]: what Oil -> Salt, grams 900 -> -',
  );
}, 60_000);

it('copies the rows of a table too', async () => {
  const as = ['--user', 'ann@x.test', '--tenant', ctx.tenantId];
  const r = await cli('data', 'copy', dir, 'dish', 'D-001', ...as, '--dry-run');
  expect(r.stderr).toBe('');
  expect(r.stdout).toMatch(/^dry run: added dish \S+, a copy of D-001/);
  expect(r.stdout).toContain('  parts: 0 -> 2');
}, 60_000);

it('counts the records in the way, and says what stops', async () => {
  write(AFTER);
  const plan = await cli('db', 'plan', dir);
  expect(plan.code).toBe(1);
  const lines = plan.stdout.split('\n');
  for (const l of [
    'dish.price MG017 2 records have a value that is below min 5: D-001, D-002',
    'dish.parts.grams MG017 1 record has a value that is above max 500: D-001',
    "! dish: 1 record breaks the rule 'pattern of code', e.g. D-002; kept until one of its values changes",
    '! dish.code: 1 record is empty and the form requires it there (require_if), e.g. D-001; kept, and asked for at the next save in the form',
    `! email dish.made: it was on in 1 organisation and stops: its text changed; read it and turn it on again: specdesk admin emails ${dir} on dish.made --user <admin>`,
    `! keeping time of dish: it was on in 1 organisation and stops: its text changed; read it and turn it on again: specdesk admin keeping ${dir} on dish --user <admin>`,
  ])
    expect(lines).toContain(l);
  expect(plan.stdout).not.toMatch(/MG010|_chk/);
  expect((await cli('db', 'apply', dir)).stdout).toMatch(/MG017 [^]*nothing applied$/);

  // A studio is one organisation's.
  await open(async (db) => {
    const model = await spec();
    const own = await planMigration(db, toPhysical(model), { tenantId: other.tenantId });
    expect(own.refused.filter((r) => r.code === 'MG017').map((r) => r.message)).toEqual([
      '1 record has a value that is below min 5: D-001',
      '1 record of other organisations has a value that is below min 5',
      '1 record of other organisations has a value that is above max 500',
    ]);
    expect(await countUnasked(db, model, toPhysical(model))).toHaveLength(1);
  });
}, 60_000);

it('does it when they are put right; two moves of one field are one line of history', async () => {
  write(BEFORE);
  const model = await spec();
  await open(async (db) => {
    const s = createRecordService(db, model);
    for (const c of [ctx, other])
      for (const r of (await s.list(c, 'dish', {})).rows)
        await s.update(c, 'dish', r.id, {
          cost: '9.00',
          ...(r.record_name === 'D-001' ? { parts: [{ what: 'Oil', grams: 20 }] } : {}),
          version: r.version,
        });
    const soup = (await s.list(ctx, 'dish', { filter: { name: 'Soup' } })).rows[0]!;
    await s.update(ctx, 'dish', soup.id, { allergens: ['nuts', 'fish'], version: soup.version });
  });
  // Both options go: one record has the two of them.
  write({ ...AFTER, allergens: 'peanut, seafood' });
  const no = await cli('db', 'plan', dir, '--move', 'dish.allergens:nuts=peanut,milk=dairy');
  expect(no.stdout.split('\n')[0]).toBe(
    "dish.allergens MG015 no other field 'milk' in dish to set beside it; if it is an option, give it a move of its own: dish.allergens:milk=dairy",
  );
  const moves = ['--move', 'dish.allergens:nuts=peanut', '--move', 'dish.allergens:fish=seafood'];
  const done = await cli('db', 'apply', dir, ...moves, '--user', 'ann@x.test');
  expect([done.stderr, done.code]).toEqual(['', 0]);
  expect(done.stdout).toContain("dish.allergens: 2 records 'nuts' -> 'peanut'");
  expect(done.stdout).toContain("dish.allergens: 2 records 'fish' -> 'seafood'");
  expect(done.stdout).toContain('! email dish.made: it was on in 1 organisation and stops');
  await open(async (db) => {
    const s = createRecordService(db, await spec());
    const soup = (await s.list(ctx, 'dish', { filter: { name: 'Soup' } })).rows[0]!;
    expect(soup['allergens']).toEqual(['peanut', 'seafood']);
    const entries = await s.history(ctx, 'dish', soup.id);
    expect(entries.filter((e) => e.changes['allergens']).map((e) => e.changes)).toEqual([
      {
        allergens: [
          ['nuts', 'fish'],
          ['peanut', 'seafood'],
        ],
      },
      { allergens: [['nuts'], ['nuts', 'fish']] },
      expect.anything(),
    ]);
  });
  expect((await cli('db', 'verify')).code).toBe(0);
}, 60_000);
