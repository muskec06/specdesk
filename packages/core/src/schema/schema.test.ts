// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadSpec, loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql, ident } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { ensurePlatformSchema } from '../platform/schema.js';
import { toDdl } from './ddl.js';
import { pgName, toPhysical } from './physical.js';

const EXAMPLE = fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url));
const GOLDEN = fileURLToPath(new URL('../../fixtures/purchasing.sql', import.meta.url));

async function purchasing(): Promise<SpecModel> {
  const r = await loadSpecDir(EXAMPLE);
  if (!r.model) throw new Error(`example has diagnostics: ${r.diagnostics.length}`);
  return r.model;
}

describe('toPhysical', () => {
  it('maps fields to columns and table fields to child tables', async () => {
    const p = toPhysical(await purchasing());
    expect(p.schema).toBe('app_purchasing');
    expect(p.tables.map((t) => t.name)).toEqual([
      'contact',
      'item',
      'purchase_order',
      'purchase_order__lines',
      'purchase_request',
      'purchase_request__lines',
      'supplier',
    ]);
    const po = p.tables.find((t) => t.name === 'purchase_order')!;
    const col = (n: string) => po.columns.find((c) => c.name === n)!;
    expect(col('supplier')).toMatchObject({
      type: 'uuid',
      nullable: false,
      references: { table: 'supplier' },
    });
    expect(col('grand_total')).toMatchObject({ type: 'numeric(18,4)', nullable: true });
    expect(col('status').check?.expr).toMatch(/^"status" IN \('draft', /);
    const lines = p.tables.find((t) => t.name === 'purchase_order__lines')!;
    expect(lines.parent).toEqual({ table: 'purchase_order', field: 'lines' });
    expect(lines.columns.find((c) => c.name === 'tax_rate')?.type).toBe('numeric(5,2)');
  });

  it('is deterministic', async () => {
    const m = await purchasing();
    expect(JSON.stringify(toPhysical(m))).toBe(JSON.stringify(toPhysical(m)));
  });

  it('escapes quotes in select options', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: q\n' },
      {
        path: 'objects/x.yaml',
        text: `object: x\nfields:\n  s: { type: select, options: ["it's"] }\n`,
      },
    ]);
    const t = toPhysical(r.model!).tables[0]!;
    expect(t.columns.at(-1)?.check?.expr).toBe(`"s" IN ('it''s')`);
  });

  it('shortens long database names with a stable hash', () => {
    const long = pgName('a'.repeat(40), 'b'.repeat(30), 'chk');
    expect(long).toHaveLength(63);
    expect(long).toBe(pgName('a'.repeat(40), 'b'.repeat(30), 'chk'));
    expect(pgName('item', 'code', 'uq')).toBe('item_code_uq');
  });
});

describe('toDdl', () => {
  it('matches the golden SQL for examples/purchasing', async () => {
    const text = toDdl(toPhysical(await purchasing())).join('\n\n') + '\n';
    if (process.env['UPDATE_GOLDEN'] === '1' || !existsSync(GOLDEN)) writeFileSync(GOLDEN, text);
    expect(text).toBe(readFileSync(GOLDEN, 'utf8'));
  });
});

describe('DDL on PGlite', () => {
  let db: Db;
  const T = '00000000-0000-7000-8000-000000000001';
  const S = '00000000-0000-7000-8000-0000000000a1';

  beforeAll(async () => {
    db = await testDb();
    await ensurePlatformSchema(db); // links to: user reference sd_core.users
    for (const stmt of toDdl(toPhysical(await purchasing()))) await db.exec(stmt);
  });
  afterAll(() => db.close());

  it('creates every table', async () => {
    const rows = await db.query<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = ${'app_purchasing'} order by 1`,
    );
    expect(rows).toHaveLength(7);
  });

  it('enforces checks, foreign keys and unique names', async () => {
    const sup = ident('app_purchasing', 'supplier');
    const insert = (id: string, name: string, days: number) =>
      db.query(
        sql`insert into ${sup} (id, tenant_id, record_name, supplier_name, payment_terms_days)
            values (${id}, ${T}, ${name}, ${name}, ${days})`,
      );
    await insert(S, 'SUP-00001', 30);
    await expect(insert('00000000-0000-7000-8000-0000000000a2', 'SUP-00002', 400)).rejects.toThrow(
      /supplier_payment_terms_days_chk/,
    );
    await expect(insert('00000000-0000-7000-8000-0000000000a3', 'SUP-00001', 10)).rejects.toThrow(
      /supplier_record_name_uq/,
    );
    const po = ident('app_purchasing', 'purchase_order');
    await expect(
      db.query(sql`insert into ${po} (id, tenant_id, record_name, supplier, order_date)
        values (${'00000000-0000-7000-8000-0000000000b1'}, ${T}, ${'PO-1'}, ${'00000000-0000-7000-8000-0000000000ff'}, ${'2026-12-12'})`),
    ).rejects.toThrow(/purchase_order_supplier_fk/);
  });
});
