// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The second reference app (faz-9/08b): examples/inventory, built by an agent through MCP.
 * It checks, renders and runs its rules on a real database; purchasing stays the main fixture.
 */
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  createPgliteDb,
  createPlatform,
  createRecordService,
  loadHooks,
  lookAtWatches,
  runReport,
  sql,
  uuidv7,
} from '@specdesk/core';
import type { ReportViewDef } from '@specdesk/spec';
import { loadSpecDir } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';
import { watchWords } from './watch-words.js';

const APP = resolve(import.meta.dirname, '../../../examples/inventory');
const FIXTURES = resolve(import.meta.dirname, '../fixtures/render-inventory');
const UPDATE = process.env['UPDATE_GOLDEN'] === '1';

const CASES: [string, string][] = [
  ['nav', '/'],
  ['dashboard', '/p/overview'],
  ['move-new', '/stock_move/new'],
  ['balance-in', '/stock_move/views/balance_in'],
  ['in-by-item', '/stock_move/views/stock_in_by_item'],
  ['places', '/warehouse/views/places'],
  ['balance', '/stock_move/views/stock_balance'],
  ['move-studio', '/studio/object/stock_move'],
];

describe('examples/inventory', () => {
  it('checks clean', async () => {
    const r = await run(['check', APP]);
    expect(r.stdout).toBe('ok inventory: 4 objects, 24 fields, 5 views, 1 page');
  });

  it.each(CASES)(
    'renders %s',
    async (name, route) => {
      const r = await run(['render', '--text', APP, route]);
      expect(r.stderr).toBe('');
      const file = join(FIXTURES, `${name}.txt`);
      const text = r.stdout + '\n';
      if (UPDATE || !existsSync(file)) writeFileSync(file, text);
      expect(text).toBe(readFileSync(file, 'utf8'));
    },
    30_000,
  );

  it('migrates and runs a receipt through its workflow; its rules guard transfers', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-inventory-')), 'pg');
    expect((await run(['db', 'apply', APP, '--pglite', data])).code).toBe(0);
    const tenant = (await run(['admin', 'create-tenant', 'Depot', '--pglite', data])).stdout.split(
      ' ',
    )[1]!;
    const pg = await createPgliteDb(data);
    try {
      const model = (await loadSpecDir(APP)).model!;
      const svc = createRecordService(pg, model, { hooks: await loadHooks(APP, model) });
      const ctx = { tenantId: tenant, userId: uuidv7(), roles: ['storekeeper', 'manager'] };
      const main = await svc.insert(ctx, 'warehouse', { code: 'W1', name: 'Main' });
      const bolt = await svc.insert(ctx, 'item', { sku: 'B-10', name: 'Bolt', unit: 'pcs' });
      const move = await svc.insert(ctx, 'stock_move', {
        kind: 'receipt',
        to_warehouse: main.id,
        lines: [
          { item: bolt.id, quantity: '5' },
          { item: bolt.id, quantity: '2.5' },
        ],
      });
      expect(move['status']).toBe('draft');
      expect(Number(move['total_qty'])).toBe(7.5);
      const sent = await svc.transition(ctx, 'stock_move', move.id, 'submit', move.version);
      const done = await svc.transition(ctx, 'stock_move', move.id, 'approve', sent.version);
      expect(done['status']).toBe('done');

      // 7.5 is less than ten: the managers are told, by warehouse and item (faz-31/07a).
      const platform = createPlatform(pg);
      const boss = await platform.createUser({ email: 'boss@depot.test' });
      await platform.addMember(tenant, boss.id, ['manager']);
      expect(await lookAtWatches(pg, model, new Date(), { say: watchWords(() => model) })).toBe(1);
      const [notice] = await pg.query<{ title: string }>(
        sql`SELECT title FROM sd_core.notifications WHERE user_id = ${boss.id} AND object = 'stock_move'
          ORDER BY created_at DESC LIMIT 1`,
      );
      expect(notice!.title).toBe('Warning: Stock balance · Main, Bolt: 7.5 (limit <10)');

      // Child-row report (faz-10/01): the lines of done moves, per warehouse and item.
      const def = model.objects.find((o) => o.name === 'stock_move')!;
      const view = model.views!.find((v) => v.name === 'stock_in_by_item') as ReportViewDef;
      const report = async (q = '') => {
        const r = await runReport(svc, ctx, def, view, new URLSearchParams(q));
        if (Array.isArray(r)) throw new Error(JSON.stringify(r));
        return r;
      };
      const all = await report();
      expect(all.rows.map((r) => [r.keys, Number(r.values[0])])).toEqual([
        [[main.id, bolt.id], 7.5],
      ]);
      expect(Number(all.totals![0])).toBe(7.5);
      expect(Number((await report('lines.quantity[gte]=3')).rows[0]!.values[0])).toBe(5);
      const other = { ...ctx, tenantId: uuidv7() };
      expect((await runReport(svc, other, def, view)) as { rows: unknown[] }).toMatchObject({
        rows: [],
      });

      await expect(
        svc.insert(ctx, 'stock_move', {
          kind: 'transfer',
          from_warehouse: main.id,
          to_warehouse: main.id,
          lines: [{ item: bolt.id, quantity: '1' }],
        }),
      ).rejects.toThrow(/DV029 Source and destination must differ/);
      await expect(
        svc.insert(ctx, 'stock_move', { kind: 'issue', lines: [{ item: bolt.id, quantity: '1' }] }),
      ).rejects.toThrow(/from_warehouse DV029 An issue or transfer/);

      // Stock balance (faz-10/02): a transfer counts once per side, issues negative.
      const side = await svc.insert(ctx, 'warehouse', { code: 'W2', name: 'Side' });
      const finish = async (doc: Record<string, unknown>) => {
        const m = await svc.insert(ctx, 'stock_move', doc);
        const s = await svc.transition(ctx, 'stock_move', m.id, 'submit', m.version);
        await svc.transition(ctx, 'stock_move', m.id, 'approve', s.version);
      };
      await finish({
        kind: 'transfer',
        from_warehouse: main.id,
        to_warehouse: side.id,
        lines: [{ item: bolt.id, quantity: '2' }],
      });
      await finish({
        kind: 'issue',
        from_warehouse: side.id,
        lines: [{ item: bolt.id, quantity: '1' }],
      });
      // Links by key and a transition on the latest version (faz-10/03).
      const keyed = await svc.insert(ctx, 'stock_move', {
        kind: 'receipt',
        to_warehouse: 'w2',
        lines: [{ item: ' Bolt ', quantity: '1' }],
      });
      expect([keyed['to_warehouse'], (keyed['lines'] as { item: string }[])[0]!.item]).toEqual([
        side.id,
        bolt.id,
      ]);
      await svc.insert(ctx, 'item', { sku: 'B-11', name: 'Bolt' });
      await expect(
        svc.insert(ctx, 'stock_move', {
          kind: 'receipt',
          to_warehouse: 'W9',
          lines: [{ item: 'Bolt', quantity: '1' }],
        }),
      ).rejects.toMatchObject({
        issues: [
          { target: 'stock_move.to_warehouse', code: 'DV019' },
          { target: 'stock_move.lines[0].item', code: 'DV020' },
        ],
      });
      const sub = await svc.transition(ctx, 'stock_move', keyed.id, 'submit', undefined);
      expect(sub['status']).toBe('submitted');

      const balance = model.views!.find((v) => v.name === 'stock_balance') as ReportViewDef;
      const b = await runReport(svc, ctx, def, balance);
      if (Array.isArray(b)) throw new Error(JSON.stringify(b));
      const num = (x: unknown) => (x === null ? null : Number(x));
      expect(b.rows.map((r) => [r.keys, r.values.map(num)])).toEqual([
        [
          [main.id, bolt.id],
          [7.5, null, -2, 5.5],
        ],
        [
          [side.id, bolt.id],
          [null, -1, 2, 1],
        ],
      ]);
      expect(b.totals!.map(num)).toEqual([7.5, -1, 0, 6.5]);
    } finally {
      await pg.close();
    }
  }, 60_000);
});
