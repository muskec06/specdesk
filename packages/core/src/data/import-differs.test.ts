// SPDX-License-Identifier: AGPL-3.0-or-later
/** An import says which skipped columns contradict the records (faz-46/03). */
import { loadSpec } from '@specdesk/spec';
import { beforeAll, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { exportRows, type ExportOptions } from './export.js';
import { formatImport, importRows, parseCsv, type CsvRow, type ImportOptions } from './import.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';

const { model, diagnostics } = loadSpec([
  { path: 'app.yaml', text: 'app: tours\ncurrency: EUR\n' },
  {
    path: 'objects/customer.yaml',
    text: 'object: customer\ntitle_field: name\nfields: { name: text }\npermissions: { desk: all, guide: [create] }\n',
  },
  {
    path: 'objects/booking.yaml',
    text: `object: booking
fields:
  code: { type: text, unique: true }
  customer: { type: link, to: customer }
  state: { type: select, options: [open, sent], default: open, readonly: true }
  seats: { type: int, count: guest }
workflow:
  field: state
  transitions: { send: { from: open, to: sent, roles: [desk] } }
permissions: { desk: all, guide: [read] }
`,
  },
  {
    path: 'objects/guest.yaml',
    text: `object: guest
fields:
  name: { type: text, unique: true }
  booking: { type: link, to: booking, required: true }
  customer: { type: link, to: customer, fetch: booking.customer, live: true }
  price: money
  double: { type: money, computed: price * 2 }
permissions: { desk: all, guide: [read] }
`,
  },
]);
let db: Db;
let svc: RecordService;
const as = (role: string): Ctx => ({
  tenantId: '01920000-0000-7000-8000-0000000000ab',
  roles: [role],
});
const read = (object: string, text: string, opts: ImportOptions = {}) =>
  importRows(
    db,
    model!,
    (tx) => createRecordService(tx, model!),
    { ...as('desk'), roles: ['desk', 'admin'] },
    object,
    parseCsv(text) as CsvRow[],
    opts,
  );

beforeAll(async () => {
  expect(diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model!));
  svc = createRecordService(db, model!);
  for (const name of ['Ann', 'Bob']) await svc.insert(as('desk'), 'customer', { name });
  const [ann] = (await svc.list(as('desk'), 'customer', { filter: { name: 'Ann' } })).rows;
  await svc.insert(as('desk'), 'booking', { code: 'B1', customer: ann!.id });
});

it('with the line, the cell and what the record has', async () => {
  const b1 = (await svc.list(as('desk'), 'booking', {})).rows[0]!.id;
  const rows = ['Ann', 'Bob', 'Cy', 'Bob', 'Bob'].map((c, i) => `G${i},${b1},${c},10.5,21`);
  const text = `name,booking,customer,price,double\n${rows.join('\n')}\n`;
  const r = await read('guest', text, { dryRun: true });
  expect(r.ok).toBe(true);
  expect(r.differs).toEqual([
    {
      field: 'customer',
      rows: 4,
      first: [3, 4, 5].map((line) => ({ line, file: line === 4 ? 'Cy' : 'Bob', record: 'Ann' })),
    },
  ]);
  const said = formatImport(r, 'g.csv').split('\n');
  expect([said[1], said[4]]).toEqual([
    "g.csv:3 customer not taken: the file says 'Bob', the record has 'Ann'",
    '  and 1 more row(s) of customer',
  ]);
  // What fits is not mentioned, as in a file the export wrote; an upsert is held against it too.
  await read('guest', text.replace(/Bob|Cy/g, 'Ann'));
  let out = '';
  for await (const c of exportRows(
    svc,
    model!,
    { ...as('desk'), roles: ['desk', 'admin'] },
    'guest',
    {},
    { format: 'csv', headers: 'names' },
  ))
    out += c;
  const cut = out.replace(/^\ufeff/, '');
  expect((await read('guest', cut, { key: 'name', dryRun: true })).differs).toEqual([]);
  const other = await read('guest', cut.replace(/,21\.00/, ',22.00'), {
    key: 'name',
    dryRun: true,
  });
  expect(other.differs.map((d) => [d.field, d.rows, d.first[0]!.file])).toEqual([
    ['double', 1, '22.00'],
  ]);
});

it('a state that is not taken; counts are not compared', async () => {
  const text = 'code,state,seats\nB2,sent,4\nB3,Open,2\n';
  expect((await read('booking', text, { dryRun: true })).differs).toEqual([
    { field: 'state', rows: 1, first: [{ line: 2, file: 'sent', record: 'open' }] },
  ]);
  expect((await read('booking', text, { dryRun: true, underWay: true })).differs).toEqual([]);
  const left = await read('booking', `${text.split('\n')[0]!},Agent\nB4,open,1,x\n`, {
    columns: { agent: null },
    dryRun: true,
  });
  expect(left.ok).toBe(true);
  expect((await read('booking', text, { columns: { Agnt: null } })).issues[0]!.message).toBe(
    "the file has no column 'Agnt' to leave out",
  );
});

it('an export has a dash for a link its reader cannot open, a file for programs the id', async () => {
  const file = async (headers: 'labels' | 'names') => {
    let out = '';
    const how: ExportOptions = { format: 'csv', headers, columns: ['code', 'customer'] };
    for await (const c of exportRows(svc, model!, as('guide'), 'booking', {}, how)) out += c;
    return out.trim().split('\r\n').at(-1)!.split(',').at(-1);
  };
  expect(await file('labels')).toBe('—');
  expect(await file('names')).toMatch(/^[0-9a-f-]{36}$/);
});
