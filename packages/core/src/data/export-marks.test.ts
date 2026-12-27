// SPDX-License-Identifier: AGPL-3.0-or-later
/** The marks of a list in its Excel file (D-299). */
import { read } from '@e965/xlsx';
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  applyMigration,
  createPlatform,
  createRecordService,
  exportXlsx,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '../index.js';

const spec = loadSpec([
  { path: 'app.yaml', text: 'app: shop\nroles: [office]\ncurrency: EUR\n' },
  {
    path: 'objects/stock.yaml',
    text: 'object: stock\ntitle_field: item\nfields:\n  item: { type: text, required: true }\n  left: int\n  worth: money\npermissions: { office: all }\n',
  },
  {
    path: 'views/stock.yaml',
    text: `object: stock
views:
  list:
    type: list
    columns: [item, left, worth]
    sort: item
    marks:
      left: { danger: '<=0', warning: '<10' }
      worth: { bar: true }
  plain: { type: list, columns: [item, left], sort: item }
`,
  },
]);
const model = spec.model!;
let db: Db;
let tenantId: string;
const ctx = (): Ctx => ({ tenantId, roles: ['office'] });
beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  tenantId = (await createPlatform(db).createTenant('T')).id;
  const svc = createRecordService(db, model);
  for (const [item, left, worth] of [
    ['Bolt', 0, '50.00'],
    ['Clip', 4, '200.00'],
    ['Drum', 40, null],
    ['Edge', null, '0.00'],
  ])
    await svc.insert(ctx(), 'stock', { item, left, worth });
}, 60_000);
afterAll(() => db.close());

it('marks them in Excel when the file names the view', async () => {
  const sheet = async (view?: string) => {
    const out: Buffer[] = [];
    const file = await exportXlsx(
      createRecordService(db, model),
      model,
      ctx(),
      'stock',
      {},
      {
        columns: ['item', 'left', 'worth'],
        ...(view ? { view } : {}),
      },
    );
    for await (const c of file) out.push(c);
    const b = read(Buffer.concat(out), { cellNF: true, bookFiles: true });
    const files = (b as unknown as { files: Record<string, { content: Buffer }> }).files;
    return {
      cells: b.Sheets[b.SheetNames[0]!]!,
      xml: String(files['xl/worksheets/sheet1.xml']!.content),
    };
  };
  const marked = await sheet('list');
  const left = [2, 3, 4, 5].flatMap((n) => (marked.cells[`C${n}`] ? [marked.cells[`C${n}`]] : []));
  expect(left).toHaveLength(3);
  expect(left.find((c) => c.v === 0)).toMatchObject({ t: 'n', z: '"!! "General' });
  expect(left.find((c) => c.v === 40)!.z).toBe('General');
  expect(marked.xml).toContain('<conditionalFormatting sqref="D2:D5">');
  for (const view of [undefined, 'plain', 'nothing']) {
    const s = await sheet(view);
    expect(s.xml).not.toContain('conditionalFormatting');
    const zero = [2, 3, 4, 5].map((n) => s.cells[`C${n}`]).find((c) => c?.v === 0);
    expect(zero!.z).toBe('General');
  }
});
