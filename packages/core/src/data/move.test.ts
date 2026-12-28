// SPDX-License-Identifier: AGPL-3.0-or-later
/** The rows of an old database in the app made from its tables (faz-31/02). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgDb } from '../db/pg.js';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db, Row } from '../db/types.js';
import { applyMigration } from '../migrate/index.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/index.js';
import { readCatalogue } from './catalogue.js';
import { formatMove, moveRows, movedId, type MoveOptions } from './move.js';
import { createRecordService, type Ctx } from './records.js';

const OLD = `
CREATE TABLE people (id serial PRIMARY KEY, name text NOT NULL, boss_id int REFERENCES people);
CREATE TABLE shops (code varchar(5) PRIMARY KEY, title text NOT NULL, owner_id int REFERENCES people);
CREATE TABLE products (id int PRIMARY KEY, name text NOT NULL, price numeric(10,2), weight real,
  kind text, added timestamp, seen timestamptz);
CREATE TABLE product_parts (product_id int NOT NULL REFERENCES products, n int, part_id int REFERENCES products,
  PRIMARY KEY (product_id, n));
CREATE TABLE sales (id serial PRIMARY KEY, sold_on date, shop_code varchar(5) NOT NULL REFERENCES shops,
  state text NOT NULL, paid char(1));
CREATE TABLE sale_items (sale_id int NOT NULL REFERENCES sales ON DELETE CASCADE, line int,
  product_id int NOT NULL REFERENCES products, qty int NOT NULL,
  twice int GENERATED ALWAYS AS (qty * 2) STORED, PRIMARY KEY (sale_id, line));
CREATE TABLE log (what text, n int);
INSERT INTO people VALUES (1, 'Ada', 3), (2, 'Bo', 1), (3, 'Cem', 3);
INSERT INTO shops VALUES ('N', 'North', 2), ('S', 'South', NULL);
INSERT INTO products VALUES (1, 'Bike', 1250.250, 12.3, 'Big', '2026-07-01 12:00:00.5', '2026-07-01 12:00:00+03'),
  (2, 'Wheel', NULL, 0.1, ' small ', NULL, NULL), (3, 'Spoke', 0.05, NULL, '', NULL, NULL);
INSERT INTO product_parts VALUES (1, 2, 3), (1, 1, 2), (2, 1, 3);
INSERT INTO sales VALUES (1, '2026-01-02', 'N', 'done', 'Y'), (2, NULL, 'S', 'open', 'N'), (3, '2026-02-03', 'N', 'open', NULL);
INSERT INTO sale_items VALUES (1, 2, 3, 40), (1, 1, 1, 1), (3, 1, 2, 2);
INSERT INTO log VALUES ('a', 1), ('a', 1), ('b', NULL);
`;
const spec = (sale = '', product = '') => {
  const { model, diagnostics } = loadSpec([
    {
      path: 'app.yaml',
      text: 'app: mv\ncurrency: EUR\ntimezone: Europe/Berlin\nroles: [office]\n',
    },
    ...Object.entries({
      people: 'name: { type: text, required: true }\n  boss: { type: link, to: people }',
      shops:
        'code: { type: text, unique: true }\n  title: { type: text }\n  owner: { type: link, to: people }',
      products: `name: { type: text }\n  price: { type: money }\n  weight: { type: decimal, scale: 2 }\n  kind: { type: select, options: [big, small] }\n  added: { type: datetime }\n  seen: { type: datetime }${product}\n  parts:\n    type: table\n    fields: { n: { type: int }, part: { type: link, to: products } }`,
      sales: `sold_on: { type: date }\n  shop: { type: link, to: shops, required: true }\n  state: { type: select, options: [open, done], readonly: true }\n  paid: { type: bool }${sale}\n  items:\n    type: table\n    fields: { line: { type: int }, product: { type: link, to: products }, qty: { type: int }, twice: { type: int, computed: qty * 2 } }`,
      log: 'what: { type: text }\n  n: { type: int }',
    }).map(([name, fields]) => ({
      path: `objects/${name}.yaml`,
      text: `object: ${name}\nfields:\n  ${fields}\npermissions: { office: all }\n${
        name === 'sales'
          ? 'workflow:\n  field: state\n  transitions: { finish: { from: open, to: done } }\n'
          : ''
      }`,
    })),
  ]);
  if (!model) throw new Error(JSON.stringify(diagnostics));
  return model;
};

let old: Db;
const open: Db[] = [];
beforeAll(async () => {
  old = await testDb();
  await old.exec(OLD);
}, 60_000);
afterAll(async () => {
  for (const d of [old, ...open]) await d.close();
});

async function app(model: SpecModel) {
  const db = await testDb();
  open.push(db);
  await applyMigration(db, toPhysical(model), { model });
  const ctx: Ctx = { tenantId: (await createPlatform(db).createTenant('T')).id, roles: ['office'] };
  const records = createRecordService(db, model);
  return {
    ctx,
    records,
    move: async (opts: MoveOptions = {}, only?: string[]) => {
      const tables = (await readCatalogue(old)).filter((t) => !only || only.includes(t.name));
      return old.transaction((from) =>
        moveRows(from, tables, db, model, (tx) => createRecordService(tx, model), ctx, opts),
      );
    },
    all: async (object: string) => (await records.list(ctx, object, { limit: 100 })).rows,
    id: (table: string, key: string) => movedId(ctx.tenantId, 'postgres/public', table, key),
    count: async (table: string) =>
      Number(
        (
          await db.query<Row & { n: unknown }>(sql`SELECT count(*) AS n FROM sd_core.audit
        WHERE object = ${table}`)
        )[0]!.n,
      ),
  };
}

describe('moving the rows of an old database', () => {
  it('keeps every row, its links and its values, and does nothing twice', async () => {
    const a = await app(spec());
    const dry = await a.move({ dryRun: true });
    expect([dry.ok, formatMove(dry)]).toEqual([true, expect.stringContaining('nothing written')]);
    expect(await a.all('people')).toHaveLength(0);

    const r = await a.move();
    expect(formatMove(r)).not.toMatch(/problem|not taken/);
    expect(Object.fromEntries(r.objects.map((o) => [o.object, [o.rows, o.inserted]]))).toEqual({
      people: [3, 3],
      shops: [2, 2],
      products: [3, 3],
      sales: [3, 3],
      log: [3, 3],
    });
    expect(dry.objects.map((o) => o.inserted)).toEqual(r.objects.map((o) => o.inserted));
    // A boss that comes later, and one of their own.
    const people = Object.fromEntries((await a.all('people')).map((p) => [p['name'], p]));
    expect(people['Ada']!['boss']).toBe(people['Cem']!.id);
    expect(people['Cem']!['boss']).toBe(people['Cem']!.id);
    expect(people['Bo']!['boss']).toBe(people['Ada']!.id);

    expect(formatMove(r)).toContain('sales: 3 row(s), 3 items; 3 inserted');
    // The time without a zone is that of Berlin, the one with a zone is what it is.
    const bike = (await a.records.get(a.ctx, 'products', a.id('products', '1')))!;
    expect(bike).toMatchObject({
      price: '1250.2500',
      weight: '12.30',
      kind: 'big',
      added: '2026-07-01T10:00:00.500Z',
      seen: '2026-07-01T09:00:00.000Z',
      parts: [
        { n: 1, part: a.id('products', '2') },
        { n: 2, part: a.id('products', '3') },
      ],
    });
    expect(await a.records.get(a.ctx, 'products', a.id('products', '3'))).toMatchObject({
      kind: null,
      parts: [],
    });
    // In the state it was, without a transition.
    expect(await a.records.get(a.ctx, 'sales', a.id('sales', '1'))).toMatchObject({
      sold_on: '2026-01-02',
      shop: a.id('shops', 'N'),
      state: 'done',
      paid: true,
      items: [
        { line: 1, product: a.id('products', '1'), qty: 1 },
        { line: 2, qty: 40 },
      ],
    });

    const entries = await a.count('people');
    await old.exec("INSERT INTO people VALUES (4, 'Deniz', 1)");
    try {
      const again = await a.move();
      expect(again.ok).toBe(true);
      expect(again.objects.map((o) => [o.object, o.inserted, o.there])).toContainEqual([
        'people',
        1,
        3,
      ]);
      expect(again.objects.filter((o) => o.inserted)).toHaveLength(1);
      expect(await a.count('people')).toBe(entries + 1);
    } finally {
      await old.exec('DELETE FROM people WHERE id = 4');
    }
    // What somebody deleted stays deleted.
    await a.records.remove(a.ctx, 'log', (await a.all('log'))[0]!.id);
    await a.move();
    expect(await a.all('log')).toHaveLength(2);
  }, 60_000);

  it('writes an object whole or not at all, and names the row', async () => {
    const a = await app(spec('', '\n  sku: { type: text, required: true }'));
    const r = await a.move();
    expect(r.ok).toBe(false);
    const text = formatMove(r);
    expect(text).toContain("products:1 sku DV001 'sku' is required");
    expect(text).toContain('products: 3 problem(s), nothing written');
    expect(text).toContain('sales: not tried, products has problems');
    expect(await a.all('products')).toHaveLength(0);
    expect(await a.all('shops')).toHaveLength(2);
    // The dry run says the same.
    const b = await app(spec('', '\n  sku: { type: text, required: true }'));
    expect((await b.move({ dryRun: true })).objects.map((o) => o.issues)).toEqual(
      r.objects.map((o) => o.issues),
    );
  }, 60_000);

  it('names values that do not fit by their column', async () => {
    const a = await app(spec());
    await old.exec(
      "INSERT INTO products VALUES (9, 'X', 'NaN', NULL, 'huge', '0044-03-15 BC', NULL)",
    );
    await old.exec('INSERT INTO sale_items VALUES (2, 1, 9, 1)');
    try {
      const text = formatMove(await a.move());
      expect(text).toContain("products:9 price IM003 'NaN' is not a number");
      expect(text).toContain("products:9 kind IM003 'huge' is not an option (big, small)");
      expect(text).toMatch(/products:9 added IM003 .*BC' is not a time/);
    } finally {
      await old.exec(
        'DELETE FROM sale_items WHERE product_id = 9; DELETE FROM products WHERE id = 9',
      );
    }
  }, 60_000);

  it('follows names people changed, and tells what nothing takes', async () => {
    const a = await app(spec());
    const r = await a.move({ names: { 'people.name': '', 'log.what': 'n', log: 'log' } }, [
      'people',
      'log',
      'sales',
    ]);
    expect(r.left).toContainEqual({ what: 'people.name', why: 'left out as asked' });
    expect(r.left).toContainEqual({
      what: 'sales.shop_code',
      why: "no field 'shop_code'",
    });
    // The name was required.
    expect(r.objects.find((o) => o.object === 'people')!.issues[0]).toMatchObject({
      row: '1',
      column: 'name',
      code: 'DV001',
    });
  }, 60_000);

  it('gives the same id for the same row only', () => {
    const id = movedId('t', 'a/public', 'x', '1');
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(movedId('t', 'a/public', 'x', '1')).toBe(id);
    for (const other of [
      movedId('u', 'a/public', 'x', '1'),
      movedId('t', 'b/public', 'x', '1'),
      movedId('t', 'a/public', 'y', '1'),
      movedId('t', 'a/public', 'x', '2'),
    ])
      expect(other).not.toBe(id);
  });

  const url = process.env['SPECDESK_TEST_DATABASE_URL'];
  it.skipIf(!url)(
    'works over a cursor of a real server',
    async () => {
      const real = createPgDb(url!);
      try {
        await real.exec('DROP SCHEMA IF EXISTS old_move CASCADE; CREATE SCHEMA old_move');
        await real.transaction(async (tx) => {
          await tx.exec('SET LOCAL search_path = old_move');
          await tx.exec(OLD);
          await tx.exec("INSERT INTO log SELECT 'row', g FROM generate_series(1, 1200) g");
        });
        const model = spec();
        const db = await testDb();
        open.push(db);
        await applyMigration(db, toPhysical(model), { model });
        const ctx: Ctx = { tenantId: (await createPlatform(db).createTenant('T')).id };
        const go = () =>
          real.transaction(async (from) =>
            moveRows(
              from,
              await readCatalogue(from, 'old_move'),
              db,
              model,
              (tx) => createRecordService(tx, model),
              ctx,
              {
                schema: 'old_move',
              },
            ),
          );
        const first = await go();
        expect(formatMove(first)).toContain('log: 1203 row(s); 1203 inserted');
        expect(formatMove(await go())).toContain(
          'log: 1203 row(s); 0 inserted, 1203 there already',
        );
      } finally {
        await real.exec('DROP SCHEMA IF EXISTS old_move CASCADE');
        await real.close();
      }
    },
    60_000,
  );
});
