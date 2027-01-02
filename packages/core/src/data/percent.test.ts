// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rates in files (D-414): the sheet and the file of our own, and what people write. */
import { loadSpec } from '@specdesk/spec';
import { read, utils, write } from '@e965/xlsx';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Db } from '../db/index.js';
import { testDb } from '../db/testing.js';
import { applyMigration, toPhysical } from '../index.js';
import { createPlatform } from '../platform/index.js';
import { exportRows, exportXlsx, rowTexts } from './export.js';
import { importFile } from './import.js';
import { createRecordService, type Ctx } from './records.js';

const BY_NO = { sort: [{ field: 'no', dir: 'asc' as const }] };
const { model } = loadSpec([
  { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
  {
    path: 'objects/deal.yaml',
    text: `object: deal
fields:
  no: { type: text, unique: true }
  cut: { type: decimal, scale: 4, format: percent }
  base: { type: decimal, scale: 2, default: 200 }
  off: { type: decimal, scale: 2, computed: base * cut }
permissions: { r: all }
`,
  },
]);
let db: Db;
let ctx: Ctx;
const service = (d: Db) => createRecordService(d, model!);
beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model!), { model: model! });
  ctx = { tenantId: (await createPlatform(db).createTenant('A')).id, roles: ['r'] };
}, 60_000);
afterAll(() => db.close());

const cuts = async () =>
  Object.fromEntries(
    (await service(db).list(ctx, 'deal', { limit: 50 })).rows.map((r) => [r['no'], r['cut']]),
  );
const take = (file: string | Buffer) =>
  importFile(db, model!, service, ctx, 'deal', file, { key: 'no' });

it('takes 5% and 0.05 for the same, and asks about a bare 5', async () => {
  expect(await take('no,cut\na,5%\nb,0.05\nc,"%12,5"\nd,150 %\ne,-0.5%\n')).toMatchObject({
    ok: false,
  });
  expect(await take('no,cut\na,5%\nb,0.05\nc,%12.5\nd,150 %\ne,-0.5%\n')).toMatchObject({
    ok: true,
    inserted: 5,
  });
  expect(await cuts()).toEqual({
    a: '0.0500',
    b: '0.0500',
    c: '0.1250',
    d: '1.5000',
    e: '-0.0050',
  });
  expect(await take('no;cut\na;"12,5%"\nb;%7\n')).toMatchObject({ ok: true, updated: 2 });
  expect(await cuts()).toMatchObject({ a: '0.1250', b: '0.0700' });
  const r = await take('no,cut\na,5\nb,0.2\n');
  expect(r.issues).toEqual([
    { line: 2, target: 'cut', code: 'IM003', message: "'5' may be 5% or 500%" },
  ]);
});

it('a sheet shows percent, and both files come back as they were', async () => {
  const rows = (await service(db).list(ctx, 'deal', BY_NO)).rows;
  const parts: Buffer[] = [];
  for await (const p of await exportXlsx(service(db), model!, ctx, 'deal', BY_NO)) parts.push(p);
  const sheet = Buffer.concat(parts);
  const book = read(sheet, { cellNF: true, cellText: true });
  const cells = utils.sheet_to_json<Record<string, string>>(book.Sheets[book.SheetNames[0]!]!, {
    raw: false,
  });
  expect(cells.map((c) => c['Cut'])).toEqual(['12.50%', '7.00%', '12.50%', '150.00%', '-0.50%']);
  // Without its heading it is anybody's sheet: 1.5 is a fraction as Excel shows it in percent.
  expect(await take(sheet)).toMatchObject({ ok: true, unchanged: 5, issues: [] });
  let csv = '';
  for await (const p of exportRows(service(db), model!, ctx, 'deal', BY_NO, {})) csv += p;
  expect(csv).toContain(',1.5000,');
  expect(await take(csv)).toMatchObject({ ok: true, unchanged: 5, issues: [] });
  const words = await rowTexts(service(db), model!, ctx, 'deal', ['cut', 'off'], rows, 'en');
  expect(words.get(rows[0]!.id)).toEqual(['12.5%', '25.00']);

  const own = utils.aoa_to_sheet([
    ['no', 'cut'],
    ['a', 2],
    ['b', 2],
  ]);
  own['B2'].z = '0%';
  const wb = utils.book_new(own);
  const r = await take(write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
  expect(r.issues.map((i) => `${i.line} ${i.message}`)).toEqual(["3 '2' may be 2% or 200%"]);
});
