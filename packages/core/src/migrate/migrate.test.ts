// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpec, loadSpecDir } from '@specdesk/spec';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ident, join, sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { toPhysical, type PhysicalSchema } from '../schema/physical.js';
import { countLost } from './empty.js';
import { isWidening, planText } from './diff.js';
import { MigrationError, applyMigration, planMigration, readSnapshot } from './store.js';

const TENANT = '00000000-0000-7000-8000-000000000001';
const uuid = (n: number): string => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

/** Physical schema of a small app: `objects` maps file stem → YAML body. */
function schema(objects: Record<string, string>): PhysicalSchema {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: shop\ncurrency: EUR\n' },
    ...Object.entries(objects).map(([name, text]) => ({ path: `objects/${name}.yaml`, text })),
  ]);
  if (!r.model)
    throw new Error(r.diagnostics.map((d) => `${d.file}:${d.line} ${d.message}`).join('\n'));
  return toPhysical(r.model);
}

const ITEM =
  'object: item\nfields:\n  code: { type: text, required: true }\n  qty: { type: decimal, precision: 18, scale: 3 }\n';

let db: Db;
beforeAll(async () => {
  db = await testDb();
});
afterAll(() => db.close());
// One database per file (PGlite starts in ~1 s); each test starts from empty schemas.
afterEach(() =>
  db.exec(
    'DROP SCHEMA IF EXISTS app_shop CASCADE; DROP SCHEMA IF EXISTS app_purchasing CASCADE; DROP SCHEMA IF EXISTS sd_meta CASCADE;',
  ),
);

async function insertItem(n: number, extra: Record<string, unknown> = {}): Promise<void> {
  const cols = ['id', 'tenant_id', 'record_name', 'code', ...Object.keys(extra)];
  const vals = [uuid(n), TENANT, `I-${n}`, `C${n}`, ...Object.values(extra)];
  await db.query(
    sql`INSERT INTO ${ident('app_shop', 'item')} (${join(cols.map((c) => ident(c)))}) VALUES (${join(vals)})`,
  );
}

const items = (cols = 'code') =>
  db.query(
    sql`SELECT ${ident(...cols.split('.'))} AS v FROM ${ident('app_shop', 'item')} ORDER BY 1`,
  );

describe('migrations on an empty database', () => {
  it('creates the purchasing example and then has nothing left to do', async () => {
    const r = await loadSpecDir(
      fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)),
    );
    const p = toPhysical(r.model!);
    const plan = await applyMigration(db, p);
    expect(planText(plan)).toEqual([
      '+ schema app_purchasing',
      '+ table contact',
      '+ table item',
      '+ table purchase_order',
      '+ table purchase_order__lines',
      '+ table purchase_request',
      '+ table purchase_request__lines',
      '+ table supplier',
    ]);
    expect((await planMigration(db, p)).ops).toEqual([]);
    const snap = await readSnapshot(db, 'app_purchasing');
    expect(snap?.tables.map((t) => t.name)).toEqual(p.tables.map((t) => t.name));
    expect(JSON.stringify(snap)).not.toMatch(/"(fill|renamedFrom)"/);
  });
});

describe('what random specs found (faz-38/04)', () => {
  const names = async () =>
    (
      await db.query<{ n: string }>(
        sql`SELECT indexname AS n FROM pg_indexes WHERE schemaname = 'app_shop' ORDER BY 1`,
      )
    ).map((r) => r.n);

  it('a type no value can be read as makes the column anew, when that is allowed', async () => {
    const of = (type: string) =>
      schema({
        item: `object: item\nfields:\n  code: text\n  at: { type: ${type}, unique: true }\n`,
      });
    await applyMigration(db, of('date'));
    await insertItem(1, { at: '2026-01-02' });
    await expect(applyMigration(db, of('int'))).rejects.toThrow(
      'item.at MG003 date cannot become int8: all values would be lost',
    );
    const plan = await planMigration(db, of('int'));
    expect(planText(plan)).toEqual([]);
    expect(planText(await applyMigration(db, of('int'), { allowDestructive: true }))).toEqual([
      '- column item.at (date cannot become int8)',
      '+ column item.at int8',
    ]);
    expect(await names()).toContain('item_at_uq');
    expect(await items('at')).toEqual([{ v: null }]);
    expect((await planMigration(db, of('int'))).ops).toEqual([]);
  });

  it('a new object may have the old name of a renamed one', async () => {
    const thing = ITEM.replace('object: item', 'object: thing\nrenamed_from: item');
    await applyMigration(db, schema({ item: ITEM }));
    await applyMigration(db, schema({ thing }));
    expect(await names()).toContain('thing_pkey');
    // As a database that was migrated before this was mended.
    await db.exec('ALTER TABLE app_shop.thing RENAME CONSTRAINT thing_pkey TO item_pkey');
    await applyMigration(db, schema({ thing, item: ITEM }));
    expect(await names()).toEqual(expect.arrayContaining(['thing_pkey', 'item_pkey']));
  });

  it('a renamed object may have a rule with the name of one that goes', async () => {
    const text = 'object: a\nfields:\n  b_x: { type: text, max_length: 20 }\n';
    const next = 'object: a_b\nrenamed_from: a\nfields:\n';
    await applyMigration(db, schema({ a: text }));
    // `a_b_x_chk`: of `b_x` in `a` before, of `x` in `a_b` now; the first stays, or goes.
    const both = '  b_x: { type: text, max_length: 20 }\n  x: { type: int, min: 1 }\n';
    await applyMigration(db, schema({ a_b: next + both }));
    expect((await planMigration(db, schema({ a_b: next + both }))).ops).toEqual([]);
    await db.exec('DROP SCHEMA app_shop CASCADE; DROP SCHEMA sd_meta CASCADE;');
    await applyMigration(db, schema({ a: text }));
    const one = schema({ a_b: `${next}  x: { type: int, min: 1 }\n` });
    await applyMigration(db, one, { allowDestructive: true });
    expect((await planMigration(db, one)).ops).toEqual([]);
  });

  it('two objects whose indexes would have one name both get theirs', async () => {
    const record = 'object: item_record\nfields: { name: { type: text, unique: true } }\n';
    await applyMigration(db, schema({ item_record: record }));
    await applyMigration(db, schema({ item: ITEM, item_record: record }));
    const like = (await names()).filter((n) => n.startsWith('item_record_name_uq'));
    expect(like).toHaveLength(2);
    expect((await planMigration(db, schema({ item: ITEM, item_record: record }))).ops).toEqual([]);
  });
});

describe('migrations of an existing schema', () => {
  beforeEach(async () => {
    await applyMigration(db, schema({ item: ITEM }));
    await insertItem(1);
  });

  it('adds a required field and fills existing rows from its default', async () => {
    const next = schema({
      item: ITEM + '  unit: { type: select, options: [pcs, kg], default: pcs, required: true }\n',
    });
    const plan = await applyMigration(db, next);
    expect(planText(plan)).toEqual(['+ column item.unit text']);
    expect(await items('unit')).toEqual([{ v: 'pcs' }]);
    await expect(insertItem(2, { unit: 'box' })).rejects.toThrow(/item_unit_chk/);
  });

  it('adds an object with a link to an existing one', async () => {
    const plan = await applyMigration(
      db,
      schema({
        item: ITEM,
        stock:
          'object: stock\nfields:\n  item: { type: link, to: item }\n  lines: { type: table, fields: { n: int } }\n',
      }),
    );
    expect(planText(plan)).toEqual(['+ table stock', '+ table stock__lines']);
  });

  it('renames a field and an object with renamed_from and keeps the data', async () => {
    const renamed =
      'object: article\nrenamed_from: item\nfields:\n  sku: { type: text, required: true, renamed_from: code }\n  qty: { type: decimal, precision: 18, scale: 3 }\n';
    const plan = await applyMigration(db, schema({ article: renamed }));
    expect(planText(plan)).toEqual(['~ table item -> article', '~ column article.code -> sku']);
    const rows = await db.query(sql`SELECT sku FROM ${ident('app_shop', 'article')}`);
    expect(rows).toEqual([{ sku: 'C1' }]);
    // renamed_from may stay in the spec: the next plan is empty.
    expect((await planMigration(db, schema({ article: renamed }))).ops).toEqual([]);
  });

  it('refuses to drop a field unless destructive changes are allowed', async () => {
    const next = schema({
      item: 'object: item\nfields:\n  code: { type: text, required: true }\n',
    });
    const plan = await planMigration(db, next);
    expect(plan.refused.map((i) => i.code)).toEqual(['MG002']);
    await expect(applyMigration(db, next)).rejects.toThrow(
      /item\.qty MG002 column 'qty' is not in the spec/,
    );
    expect(await items('qty')).toEqual([{ v: null }]);
    // Empty ones lose nothing.
    expect(await countLost(db, next)).toEqual([]);
    await db.query(sql`UPDATE ${ident('app_shop', 'item')} SET qty = 2`);
    expect(await countLost(db, next)).toEqual([{ path: 'item.qty', count: 1 }]);
    expect(await countLost(db, schema({}))).toEqual([{ path: 'item', count: 1 }]);

    const done = await applyMigration(db, next, { allowDestructive: true });
    expect(planText(done)).toEqual(['- column item.qty']);
  });

  it('widens a type freely and refuses a narrowing one', async () => {
    const wider = schema({
      item: ITEM.replace('scale: 3', 'scale: 6').replace('precision: 18', 'precision: 21'),
    });
    expect(planText(await applyMigration(db, wider))).toEqual([
      '~ column item.qty type numeric(18,3) -> numeric(21,6)',
    ]);
    const narrower = schema({
      item: ITEM.replace('{ type: decimal, precision: 18, scale: 3 }', 'int'),
    });
    expect((await planMigration(db, narrower)).refused.map((i) => i.code)).toEqual(['MG003']);
  });

  it('replaces a changed rule and reports it', async () => {
    const next = schema({
      item: ITEM.replace('required: true }', 'required: true, max_length: 10 }'),
    });
    expect(planText(await applyMigration(db, next))).toEqual([
      '~ rule item.code: char_length("code") <= 10',
    ]);
  });

  it('rolls back everything when a statement fails', async () => {
    const short = ITEM.replace('required: true }', 'required: true, max_length: 1 }');
    const next = schema({ item: short + '  extra: { type: text }\n' });
    const err = await applyMigration(db, next).catch((e: unknown) => e);
    expect((err as MigrationError).issues[0]).toMatchObject({
      target: 'item.code',
      code: 'MG017',
    });
    // Nobody counts what is no number: the database says it.
    const number = schema({
      item: ITEM.replace(/code: .*/, 'code: { type: int, required: true }') + '  extra: text\n',
    });
    const raw = await applyMigration(db, number, { allowDestructive: true }).catch(
      (e: unknown) => e,
    );
    expect((raw as MigrationError).issues[0]).toMatchObject({ code: 'MG010' });
    expect((await planMigration(db, next)).ops.map((o) => o.summary)).toContain(
      '+ column item.extra text',
    );
  });

  it('refuses a new required field that records have no value for', async () => {
    const next = schema({ item: ITEM + '  note: { type: text, required: true }\n' });
    const err = await applyMigration(db, next).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MigrationError);
    expect((err as MigrationError).issues[0]).toMatchObject({
      target: 'item.note',
      code: 'MG016',
    });
    const cols = await db.query(
      sql`SELECT column_name FROM information_schema.columns WHERE table_schema = 'app_shop' AND column_name = 'note'`,
    );
    expect(cols).toEqual([]);
    expect((await planMigration(db, next)).ops).toHaveLength(1);
    // A studio is one organisation's: records of others are told as theirs.
    const other = { tenantId: '00000000-0000-7000-8000-00000000abcd' };
    expect((await planMigration(db, next, other)).refused.map((r) => r.message)).toEqual([
      expect.stringMatching(
        /^\d+ records? of other organisations ha(s|ve) no value, and it is required now$/,
      ),
    ]);
  });
});

describe('isWidening', () => {
  it.each([
    ['numeric(18,3)', 'numeric(18,4)', false],
    ['numeric(18,3)', 'numeric(19,4)', true],
    ['int8', 'numeric(18,6)', false],
    ['int8', 'numeric(25,6)', true],
    ['int8', 'text', true],
    ['text', 'int8', false],
    ['date', 'timestamptz', true],
  ])('%s -> %s is %s', (a, b, expected) => {
    expect(isWidening(a, b)).toBe(expected);
  });
});

describe('recomputing stored computed values', () => {
  const spec = (extra: string) => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: shop\ncurrency: EUR\n' },
      {
        path: 'objects/item.yaml',
        text: `${ITEM}  price: money\n  lines:\n    type: table\n    fields:\n      n: int\n${extra}`,
      },
    ]);
    if (!r.model) throw new Error(r.diagnostics.map((d) => d.message).join('\n'));
    return { model: r.model, physical: toPhysical(r.model) };
  };

  it('adds a recompute step for new and changed expressions and fills stored values', async () => {
    const v1 = spec('');
    await applyMigration(db, v1.physical, { model: v1.model });
    await insertItem(1, { qty: '2', price: '1.50' });
    await insertItem(2, { qty: null, price: '3' });
    await db.query(
      sql`INSERT INTO ${ident('app_shop', 'item__lines')} (id, tenant_id, parent_id, idx, n) VALUES (${uuid(10)}, ${TENANT}, ${uuid(1)}, 0, 4), (${uuid(11)}, ${TENANT}, ${uuid(1)}, 1, 5)`,
    );

    const v2 = spec(
      '      twice: { type: int, computed: "n * 2" }\n  total: { type: money, computed: "qty * price" }\n  rows: { type: int, computed: "count(lines)" }\n  sum2: { type: int, computed: "sum(lines.twice)" }\n',
    );
    expect(planText(await planMigration(db, v2.physical))).toEqual([
      '+ column item.total numeric(18,4)',
      '+ column item.rows int8',
      '+ column item.sum2 int8',
      '+ column item__lines.twice int8',
      '= recompute item (total, rows, sum2, lines.twice)',
    ]);
    await expect(applyMigration(db, v2.physical)).rejects.toThrow(MigrationError);
    await applyMigration(db, v2.physical, { model: v2.model });
    expect(await items('total')).toEqual([{ v: '3.0000' }, { v: null }]);
    expect(await items('sum2')).toEqual([{ v: 0 }, { v: 18 }]);
    expect(planText(await planMigration(db, v2.physical))).toEqual([]);

    const v3 = spec(
      '      twice: { type: int, computed: "n * 2" }\n  total: { type: money, computed: "coalesce(qty, 1) * price" }\n  rows: { type: int, computed: "count(lines)" }\n  sum2: { type: int, computed: "sum(lines.twice)" }\n',
    );
    expect(planText(await planMigration(db, v3.physical))).toEqual(['= recompute item (total)']);
    await applyMigration(db, v3.physical, { model: v3.model });
    expect(await items('total')).toEqual([{ v: '3.0000' }, { v: '3.0000' }]);
  });
});
