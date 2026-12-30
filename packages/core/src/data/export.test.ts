// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import { applyMigration, toPhysical } from '../index.js';
import { createPlatform } from '../platform/index.js';
import { exportRows } from './export.js';
import { formatImport, importFile } from './import.js';
import { createRecordService } from './records.js';

it('reads fewer rows at a time when they are long, and every one of them once', async () => {
  const { model } = loadSpec([
    { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
    {
      path: 'objects/note.yaml',
      text: 'object: note\nfields: { no: int, text: longtext }\npermissions: { r: all }\n',
    },
  ]);
  const db = await testDb();
  await applyMigration(db, toPhysical(model!), { model: model! });
  const records = createRecordService(db, model!);
  const ctx = { tenantId: (await createPlatform(db).createTenant('A')).id, roles: ['r'] };
  for (let no = 0; no < 9; no++)
    await records.insert(ctx, 'note', { no, text: 'x'.repeat(1_000_000) });
  const opts = { format: 'json' as const, batch: 4 };
  const parts: string[] = [];
  for await (const p of exportRows(records, model!, ctx, 'note', {}, opts)) parts.push(p);
  // Four, then two at a time, and the end.
  expect(parts.map((p) => Math.round(p.length / 1_000_000))).toEqual([4, 2, 2, 1, 0]);
  // The newest first, as in a list.
  const rows = JSON.parse(parts.join('')) as { no: number }[];
  expect(rows.map((r) => r.no)).toEqual([8, 7, 6, 5, 4, 3, 2, 1, 0]);
  await db.close();
}, 60_000);

it('writes amounts with the places of their currency, and an import reads them back (faz-37/03)', async () => {
  const { model, diagnostics } = loadSpec([
    {
      path: 'app.yaml',
      text: 'app: a\nroles: [r]\ncurrency: JPY\ncurrencies: [EUR, KWD]\nrates: rate\n',
    },
    {
      path: 'objects/rate.yaml',
      text: `object: rate
fields:
  currency: { type: select, options: [EUR, KWD], required: true }
  date: { type: date, required: true }
  rate: { type: decimal, required: true }
permissions: { r: all }
`,
    },
    {
      path: 'objects/bill.yaml',
      text: `object: bill
fields:
  no: { type: text, unique: true }
  cur: { type: select, options: [JPY, EUR, KWD] }
  total: { type: money }
  fee: { type: money, currency: app }
currency: { field: cur }
permissions: { r: all }
`,
    },
  ]);
  expect(diagnostics).toEqual([]);
  const db = await testDb();
  await applyMigration(db, toPhysical(model!), { model: model! });
  const records = createRecordService(db, model!);
  const ctx = { tenantId: (await createPlatform(db).createTenant('A')).id, roles: ['r'] };
  for (const [no, cur, total] of [
    ['1', 'JPY', '1250'],
    ['2', 'EUR', '1250.5'],
    ['3', 'KWD', '1.25'],
    ['4', 'EUR', '1.234'],
    ['5', null, '-7'],
  ])
    await records.insert(ctx, 'bill', { no, cur, total, fee: '10' });
  let text = '';
  const opts = { headers: 'names' as const, columns: ['no', 'cur', 'total', 'fee'] };
  for await (const p of exportRows(
    records,
    model!,
    ctx,
    'bill',
    { sort: [{ field: 'no', dir: 'asc' }] },
    opts,
  ))
    text += p;
  const rows = text.trim().split('\r\n').slice(1);
  expect(rows.map((r) => r.split(',').slice(1).join(','))).toEqual([
    '1,JPY,1250,10',
    '2,EUR,1250.50,10',
    '3,KWD,1.250,10',
    // More digits than cents are kept, as they are stored.
    '4,EUR,1.2340,10',
    '5,,-7,10',
  ]);
  // The file back in changes nothing, and says so.
  const file = text.replace(/^([^,\ufeff]*),/gm, '').replace(/^\ufeff?record_name,/, '');
  const back = () =>
    importFile(db, model!, (tx) => createRecordService(tx, model!), ctx, 'bill', file, {
      key: 'no',
    });
  const same = await back();
  expect(same).toMatchObject({ ok: true, inserted: 0, updated: 0, unchanged: 5, issues: [] });
  expect(same.id).toBeUndefined();
  expect(formatImport(same)).toMatch(/^ok: 5 row\(s\), nothing to change/);
  const [one] = (await records.list(ctx, 'bill', { filter: { no: '1' } })).rows;
  expect(one!.version).toBe(1);
  await records.update(ctx, 'bill', one!.id, { fee: '11', version: 1 });
  expect(formatImport(await back())).toBe('ok: 5 row(s), 0 inserted, 1 updated, 4 unchanged');
  await db.close();
}, 60_000);
