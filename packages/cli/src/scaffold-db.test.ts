// SPDX-License-Identifier: AGPL-3.0-or-later
/** An app from the tables of a database that is there already (faz-31/01). */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPgDb, readCatalogue, readSource, sql, testDb, type Db } from '@specdesk/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from './index.js';
import { scaffoldTables } from './scaffold-db.js';

const OLD = readFileSync(new URL('../fixtures/old-shop.sql', import.meta.url), 'utf8');
const box = mkdtempSync(join(tmpdir(), 'specdesk-old-'));
const app = join(box, 'shop');
const read = (path: string) => readFileSync(join(app, path), 'utf8');
let db: Db;

beforeAll(async () => {
  db = await testDb();
  await db.exec(OLD);
  mkdirSync(join(app, 'views'), { recursive: true });
  writeFileSync(join(app, 'app.yaml'), 'app: shop\nroles: [admin]\ncurrency: EUR\n');
  writeFileSync(join(app, 'views/_app.yaml'), 'menu:\n  - items: []\n');
}, 60_000);
afterAll(async () => {
  await db.close();
  rmSync(box, { recursive: true, force: true });
});

describe('scaffold --from-db', () => {
  it('makes an app that passes check and db apply', async () => {
    const r = await scaffoldTables(app, await readCatalogue(db), { fresh: true });
    expect([r.code, r.code ? r.stdout + r.stderr : '']).toEqual([0, '']);
    expect(r.stdout).toContain('ok shop: 10 objects');
    // Links, options and limits; the table of the lines is a part of the order.
    expect(read('objects/orders.yaml')).toBe(`object: orders
title_field: order_no
fields:
  order_no: { type: text, max_length: 20, required: true, unique: true }
  customer: { type: link, to: customers, required: true }
  state: { type: select, options: [ new, in progress, shipped ], default: new, required: true }
  ordered_on: { type: date, default: today, required: true }
  ship_by: { type: datetime }
  items:
    type: table
    fields:
      product: { type: link, to: products, required: true }
      qty: { type: int, gt: 0, required: true }
      price: { type: money, required: true }
permissions:
  admin: all
`);
    const customers = read('objects/customers.yaml');
    expect(customers).toContain(`description: 'Who buys: "firms", and people'`);
    expect(customers).toContain('  country: { type: link, to: countries }');
    expect(customers).toContain(
      '  kind: { type: select, options: [ firm, person ], default: firm, required: true }',
    );
    expect(customers).toMatch(/credit_limit: .*min: 0, default: 0/);
    const products = read('objects/products.yaml');
    expect(products).toContain('  sku: { type: text, required: true, unique: true }');
    expect(products).toContain('  unit_price: { type: money, gt: 0, required: true }');
    expect(products).toContain('  stars: { type: int, min: 1, max: 5 }');
    expect(products).toContain('  product_version: { type: int }');
    expect(read('objects/users.yaml')).toContain(
      '  user_created_at: { type: datetime, default: now',
    );
    expect(read('objects/categories.yaml')).toContain('  parent: { type: link, to: categories }');
    expect(read('objects/profile_data.yaml')).toContain('to: customers, required: true, unique');
    // A table between two others links to both.
    expect(read('objects/product_suppliers.yaml')).toMatch(/to: products[\s\S]*to: customers/);

    const applied = await run(['db', 'apply', app, '--pglite', join(box, 'db')]);
    expect([applied.code, applied.code ? applied.stdout + applied.stderr : '']).toEqual([0, '']);

    // Its rows go in with one command; the address stays unsaid here too (faz-31/02).
    const to = ['--pglite', join(box, 'db')];
    process.env['SPECDESK_PASSWORD'] = 'long-password-1';
    const init = await run(['admin', 'init', app, '--email', 'a@example.com', ...to]);
    delete process.env['SPECDESK_PASSWORD'];
    expect(init.code).toBe(0);
    const move = async (...more: string[]) => {
      const x = await run(['data', 'import', app, ...more, '--user', 'a@example.com', ...to]);
      expect(x.code).not.toBe(0);
      return x.stdout + x.stderr;
    };
    const said = await move('--from-db', 'postgresql://me:s3cret@127.0.0.1:1/x');
    expect(said).toContain('cannot read the database');
    expect(said).not.toContain('s3cret');
    expect(await move('orders', 'x.csv', '--from-db', 'OLD')).toContain('moves all tables');
    expect(await move('orders', 'x.csv', '--map', 'a=b')).toContain('go with data import');
    expect(await move('--from-db', 'OLD', '--map', 'a')).toContain("--map: 'a'");
  }, 60_000);

  it('says what it left out and why', async () => {
    const other = join(box, 'other');
    mkdirSync(other);
    writeFileSync(join(other, 'app.yaml'), 'app: other\nroles: [admin]\n');
    const { stdout } = await scaffoldTables(other, await readCatalogue(db), { dryRun: true });
    expect(existsSync(join(other, 'objects'))).toBe(false);
    for (const line of [
      '  left out: prefs: jsonb has no match',
      '  left out: photo: bytea has no match',
      '  left out: items.line_total: the database computes it; write it as computed',
      '  left out: items.unique (order_id, product_id): rows of a table can repeat',
      'left out: keys_only: no column with a match',
      'nothing written',
    ])
      expect(stdout.split('\n')).toContain(line);
    expect(stdout).not.toContain('unique (year, no)');
    expect(stdout).toMatch(/ship_by.*: write it as a rule under checks/);
  });

  it('keeps texts of several lines on theirs, and runs nothing planted there', async () => {
    const other = await testDb();
    const dir = join(box, 'lines');
    mkdirSync(dir);
    writeFileSync(join(dir, 'app.yaml'), 'app: lines\nroles: [admin]\n');
    try {
      await other.exec(`CREATE TABLE notes (id serial PRIMARY KEY, body text DEFAULT E'a\\nb',
          kind text CHECK (kind IN ('x', 'y')));
        COMMENT ON TABLE notes IS E'Notes\\nlabel:\\nEvil';
        COMMENT ON COLUMN notes.body IS E'One\\r\\n\\r\\npermissions: all';
        CREATE TYPE mood AS ENUM ('good', 'bad');
        CREATE TABLE days (id serial PRIMARY KEY, felt mood);
        CREATE FUNCTION planted(int, name) RETURNS int LANGUAGE sql AS 'SELECT 1';
        CREATE AGGREGATE public.json_agg(name) (SFUNC = planted, STYPE = int);`);
      const r = await scaffoldTables(dir, await readCatalogue(other), {});
      expect([r.code, r.stdout]).toEqual([0, expect.stringContaining('ok lines: 2 objects')]);
      const text = readFileSync(join(dir, 'objects/notes.yaml'), 'utf8');
      expect(text).toContain('description: "Notes\\nlabel:\\nEvil"\n');
      expect(text).toContain('default: "a\\nb"');
      expect(readFileSync(join(dir, 'objects/days.yaml'), 'utf8')).toContain('[ good, bad ]');
    } finally {
      await other.close();
    }
  });

  it('adds what an app has not, and links to what it has', async () => {
    const some = join(box, 'some');
    mkdirSync(join(some, 'objects'), { recursive: true });
    writeFileSync(join(some, 'app.yaml'), 'app: some\nroles: [admin]\n');
    const own =
      'object: customers\nfields: { name: { type: text } }\npermissions: { admin: all }\n';
    writeFileSync(join(some, 'objects/customers.yaml'), own);
    const tables = (await readCatalogue(db)).filter((t) =>
      ['customers', 'orders', 'payments'].includes(t.name),
    );
    const r = await scaffoldTables(some, tables);
    expect([r.code, r.code ? r.stdout : '']).toEqual([0, '']);
    expect(r.stdout).toContain("left out: customers: the app has an object 'customers'");
    expect(readFileSync(join(some, 'objects/customers.yaml'), 'utf8')).toBe(own);
    expect(readFileSync(join(some, 'objects/orders.yaml'), 'utf8')).toContain('to: customers');
    // No currency, so no money.
    expect(readFileSync(join(some, 'objects/payments.yaml'), 'utf8')).toContain(
      'amount: { type: decimal',
    );
  });

  it('never tells the address or its password', async () => {
    process.env['SPECDESK_OLD_TEST'] = 'postgresql://me:s%21cret@127.0.0.1:1/old';
    const at = join(box, 'none');
    for (const url of ['SPECDESK_OLD_TEST', 'postgresql://me:s%21cret@127.0.0.1:1/old']) {
      const r = await run(['scaffold', 'app', at, '--from-db', url]);
      expect(r.code).toBe(1);
      expect(r.stderr).toMatch(/^cli cannot read the database: /);
      expect(r.stdout + r.stderr).not.toMatch(/s%21cret|s!cret/);
    }
    delete process.env['SPECDESK_OLD_TEST'];
    const wrong = async (...args: string[]) => (await run(['scaffold', 'app', at, ...args])).stderr;
    expect(await wrong('--from-db', 'SPECDESK_OLD_TEST')).toContain('no SPECDESK_OLD_TEST');
    expect(await wrong('--from-db', 'mysql://me:pw@h/d')).toContain('only PostgreSQL');
    expect(await wrong('--tables', 'a')).toContain('go with --from-db');
    // Nothing is left behind.
    expect(existsSync(at)).toBe(false);
  });

  const url = process.env['SPECDESK_TEST_DATABASE_URL'];
  it.skipIf(!url)(
    'only reads a real server',
    async () => {
      const real = createPgDb(url!);
      try {
        await real.exec(`DROP SCHEMA IF EXISTS old_shop CASCADE; CREATE SCHEMA old_shop;`);
        await real.transaction(async (tx) => {
          await tx.exec('SET LOCAL search_path = old_shop');
          await tx.exec(OLD);
        });
        const at = join(box, 'real');
        const more = ['--from-db', url!, '--schema', 'old_shop'];
        const r = await run(['scaffold', 'app', at, ...more, '--tables', 'orders,order_items']);
        expect([r.code, r.code ? r.stdout + r.stderr : '']).toEqual([0, '']);
        expect(r.stdout).toContain("link of customer_id: 'customers' is not taken over");
        const to = ['--pglite', join(box, 'real-db')];
        expect((await run(['db', 'apply', at, ...to])).code).toBe(0);
        process.env['SPECDESK_PASSWORD'] = 'long-password-1';
        const init = await run(['admin', 'init', at, '--email', 'a@example.com', ...to]);
        delete process.env['SPECDESK_PASSWORD'];
        expect(init.code).toBe(0);
        await real.exec(`INSERT INTO old_shop.countries VALUES ('TR', 'T');
        INSERT INTO old_shop.customers (name, country_code) VALUES ('C', 'TR');
        INSERT INTO old_shop.orders (order_no, customer_id, state) VALUES ('O-1', 1, 'shipped')`);
        const go = ['data', 'import', at, ...more, '--tables', 'orders,order_items', ...to];
        for (const says of ['1 inserted', '0 inserted, 1 there already'])
          expect((await run([...go, '--user', 'a@example.com'])).stdout).toContain(
            `orders: 1 row(s); ${says}`,
          );
        await expect(
          readSource(url!, (tx) => tx.query(sql`DELETE FROM old_shop.payments`)),
        ).rejects.toThrow('read-only transaction');
      } finally {
        await real.exec('DROP SCHEMA IF EXISTS old_shop CASCADE');
        await real.close();
      }
    },
    60_000,
  );
});
