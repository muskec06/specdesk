// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { read, utils, write } from '@e965/xlsx';
import { loadSpec, loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { DataError } from './errors.js';
import { exportRows, exportXlsx } from './export.js';
import { createImports } from './imports.js';
import { createTimeline } from './timeline.js';
import { formatImport, importFile, importRows, parseCsv, type CsvRow } from './import.js';
import { createRecordService, type Ctx } from './records.js';
import { uuidv7 } from './uuid.js';

const ctx: Ctx = { tenantId: uuidv7(), userId: uuidv7(), roles: ['buyer'] };
let db: Db;
let model: SpecModel;
const service = (tx: Db) => createRecordService(tx, model);

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const svc = service(db);
  await svc.insert(ctx, 'supplier', { supplier_name: 'Bolt & Co' });
  await svc.insert(ctx, 'supplier', { supplier_name: 'Nuts Ltd' });
});
afterAll(() => db.close());

const csv = (text: string): CsvRow[] => {
  const r = parseCsv(text);
  if (r instanceof DataError) throw r;
  return r;
};
const items = async () =>
  (await service(db).list(ctx, 'item', { sort: { field: 'item_code', dir: 'asc' } })).rows;

describe('parseCsv', () => {
  it('reads quotes, doubled quotes, line breaks in cells, CRLF and a BOM', () => {
    expect(csv('﻿a,b\r\n"x, ""y""","1\n2"\r\n\r\nz,\n')).toEqual([
      { line: 1, cells: ['a', 'b'] },
      { line: 2, cells: ['x, "y"', '1\n2'] },
      { line: 5, cells: ['z', ''] },
    ]);
    expect((parseCsv('a\n"open') as DataError).message).toBe(
      'line 2 IM006 a quoted cell is not closed',
    );
  });
});

describe('files of other programs (faz-25/02a)', () => {
  it('finds the separator in the header row', () => {
    for (const s of [';', '\t', ','])
      expect(csv(`"a,;x"${s}b\n1${s}"2${s}3"`)).toEqual([
        { line: 1, cells: ['a,;x', 'b'] },
        { line: 2, cells: ['1', `2${s}3`] },
      ]);
  });

  it('knows a header that differs in signs, and a whole number in groups (faz-45/05)', async () => {
    const app = loadSpec([
      { path: 'app.yaml', text: 'app: a\n' },
      {
        path: 'objects/c.yaml',
        text: 'object: c\nfields: { email: text, words: int, km: decimal }\npermissions: { all: all }\n',
      },
    ]).model!;
    const own = await testDb();
    await applyMigration(own, toPhysical(app));
    const all = { ...ctx, roles: ['all'] };
    const read = (text: string) =>
      importRows(own, app, (tx) => createRecordService(tx, app), all, 'c', csv(text));
    const r = await read('ID;E-mail;Words\n7;a@x.test;4.200\n8;b@x.test;1.234.567\n9;c;-12\n');
    expect(r.issues).toEqual([]);
    expect(r.columns[0]).toEqual({ header: 'ID', skipped: true });
    const rows = (await createRecordService(own, app).list(all, 'c', {})).rows;
    expect(rows.map((x) => x['words']).sort()).toEqual([-12, 1234567, 4200]);
    expect(rows.map((x) => x['email'])).toContain('a@x.test');
    // 5,000 alone may be five with three places; beside 1,200 it is not.
    for (const sure of ['5,000;x\n1,200;y', '5 000;x\n2\u00a0000;y\n1 000 000;z', '1.000.000;x'])
      expect((await read(`words;email\n${sure}\n`)).issues).toEqual([]);
    expect((await read('words;email\n5,000;x\n')).issues[0]!.message).toBe(
      "'5,000' may be 5000 or 5",
    );
    for (const bad of ['4.2', '4.20', '1.2345', '1.234,567', '0.500', '0,000', '5.000'])
      expect((await read(`words;email\n${bad};x\n`)).issues[0]?.code).toBe('IM003');
    expect((await read('km;words\n1.450;1\n980;2\n')).issues[0]!.message).toBe(
      "'1.450' may be 1450 or 1.45",
    );
    for (const sure of ['1.450;1\n2.5;2', '0.125;1', '1450.125;1\n1.450;2', '1.450,5;1\n2.300;2'])
      expect((await read(`km;words\n${sure}\n`)).issues).toEqual([]);
    expect((await read('Record;km\n;1.125\n;2.375\n')).issues).toEqual([]);
    expect((await read('words;km\n1.234.567;1\n1,500;2\n')).issues.map((i) => i.message)).toEqual([
      "'1.234.567' may be 1234567, but others in the column are written in another way",
      "'1,500' may be 1500 or 1.5",
    ]);
    await own.close();
  });

  it('proposes fields, takes chosen columns and values, and leaves columns out', async () => {
    const rows = csv('Kod;Malzeme adı;Birim;Raf\nX-1;Vida;Adet kutu;A3\nX-2;Somun;KG;A4\n');
    const run = (opts: object) =>
      importRows(db, model, service, ctx, 'item', rows, { dryRun: true, ...opts });
    const first = await run({});
    expect(first.ok).toBe(false);
    expect(first.columns).toMatchObject([
      { field: 'item_code' },
      { header: 'Malzeme adı', suggested: 'item_name' },
      { field: 'unit' },
      { header: 'Raf' },
    ]);
    expect(first.columns[3]).toEqual({ header: 'Raf' });
    const columns = { 'Malzeme adı': 'item_name', Raf: null };
    const second = await run({ columns });
    expect(second.columns[3]).toEqual({ header: 'Raf', left: true });
    expect(second.unmatched).toEqual([{ field: 'unit', value: 'Adet kutu' }]);
    const third = await run({ columns, values: { unit: { 'adet kutu': 'pcs' } } });
    expect(third).toMatchObject({ ok: true, inserted: 2, unmatched: [] });
    // A choice that names no field, or a field twice, is a problem as in the header.
    expect((await run({ columns: { ...columns, Raf: 'nope' } })).issues[0]!.code).toBe('IM001');
    expect((await run({ columns: { ...columns, Raf: 'item_code' } })).issues[0]!.code).toBe(
      'IM006',
    );
    // A field nobody writes stays skipped, whatever is chosen.
    expect((await run({ columns: { ...columns, Raf: 'last_price' } })).columns[3]).toMatchObject({
      skipped: true,
    });
  });

  it('reads 1.234,56 and 24.12.2026, and does not guess what 1,234 is', async () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: bills\nroles: [buyer]\ncurrency: TRY\n' },
      {
        path: 'objects/bill.yaml',
        text: `object: bill
fields:
  day: date
  total: money
  weight: { type: decimal, precision: 12, scale: 3 }
permissions: { buyer: all }
`,
      },
    ]);
    const bills = r.model!;
    await applyMigration(db, toPhysical(bills));
    const svc = (tx: Db) => createRecordService(tx, bills);
    const run = (text: string) => importRows(db, bills, svc, ctx, 'bill', csv(text));
    expect(
      await run('day;total;weight\n24.12.2026;1.234.567,5;1,125\n5.1.2026;-20;1.000,5\n'),
    ).toMatchObject({ ok: true, inserted: 2 });
    const { rows } = await svc(db).list(ctx, 'bill', { sort: { field: 'day', dir: 'asc' } });
    expect(rows.map((b) => [b['day'], Number(b['total']), Number(b['weight'])])).toEqual([
      ['2026-01-05', -20, 1000.5],
      ['2026-12-24', 1234567.5, 1.125],
    ]);
    const doubt = await run('weight\n"1,234"\n');
    expect(doubt.issues).toMatchObject([{ line: 2, target: 'weight', code: 'IM003' }]);
    // With slashes a column that leaves no doubt is read, 04/12 alone is not.
    expect((await run('day\n04/12/2026\n')).ok).toBe(false);
    expect((await run('day\n24/12/2026\n12/24/2026\n')).ok).toBe(false);
    expect(await run('day\n04/12/2026\n24/12/2026\n1 Ağustos 2026\n')).toMatchObject({ ok: true });
    // Three digits after a dot are not cents: refused, not read as one lira.
    expect((await run('total\n1.250\n')).issues[0]!.message).toBe("'1.250' may be 1250 or 1.25");
  });
});

describe('importRows', () => {
  it('inserts with labels, option labels, link titles and booleans', async () => {
    const rows = csv(
      'Code,Name,Unit,Default supplier,active\nB-10,Bolt,Kilogram,bolt & co,yes\nN-8,Nut,pcs,,no\n',
    );
    const dry = await importRows(db, model, service, ctx, 'item', rows, { dryRun: true });
    expect(formatImport(dry, 'items.csv')).toBe(
      'dry run ok: 2 row(s), 2 to insert, 0 to update; nothing written',
    );
    expect(dry.columns.map((c) => c.field)).toEqual([
      'item_code',
      'item_name',
      'unit',
      'default_supplier',
      'active',
    ]);
    expect(await items()).toEqual([]);
    const r = await importRows(db, model, service, ctx, 'item', rows);
    expect(formatImport(r)).toBe('ok: 2 row(s), 2 inserted, 0 updated');
    const [b, n] = await items();
    expect([b!['unit'], b!['active'], typeof b!['default_supplier'], n!['active']]).toEqual([
      'kg',
      true,
      'string',
      false,
    ]);
  });

  it('reports every problem with its line and writes nothing', async () => {
    const rows = csv(
      ['item_code,item_name,unit,default_supplier,last_price,colour', 'X-1,Ok,pcs,,,'].join('\n'),
    );
    const cols = await importRows(db, model, service, ctx, 'item', rows);
    expect(formatImport(cols, 'f.csv').split('\n')).toEqual([
      "f.csv:1 colour IM001 no field 'colour' in item",
      '  hint: name a field (or its label) in the header row',
      '1 problem(s) in 1 row(s); nothing written',
    ]);
    const bad = csv(
      [
        'item_code,item_name,unit,default_supplier',
        'X-1,Fine,pcs,',
        'X-2,,pcs,',
        'X-3,Bad unit,box,',
        'X-4,Ghost,pcs,Ghost Inc',
        'B-10,Twin,pcs,',
        'X-5,Short',
      ].join('\n'),
    );
    const r = await importRows(db, model, service, ctx, 'item', bad);
    expect(r.ok).toBe(false);
    expect(
      formatImport(r, 'f.csv')
        .split('\n')
        .filter((l) => l.startsWith('f.csv')),
    ).toEqual([
      "f.csv:3 item_name DV001 'item_name' is required",
      "f.csv:4 unit IM003 'box' is not an option (pcs, kg, m, l, h)",
      "f.csv:5 default_supplier IM004 no supplier 'Ghost Inc'",
      expect.stringMatching(/^f\.csv:6 item_code DA014 /),
      'f.csv:7 row IM006 2 cell(s), the header has 4',
    ]);
    expect((await items()).map((i) => i['item_code'])).toEqual(['B-10', 'N-8']);
  });

  it('upserts by a unique field and finds ambiguous titles', async () => {
    await service(db).insert(ctx, 'supplier', { supplier_name: 'Twin', tax_id: 'T1' });
    await service(db).insert(ctx, 'supplier', { supplier_name: 'twin ', tax_id: 'T2' });
    const r = await importRows(
      db,
      model,
      service,
      ctx,
      'item',
      csv('item_code,item_name\nB-10,Bolt M10\nC-1,Cable\n'),
      { key: 'item_code' },
    );
    expect(formatImport(r)).toBe('ok: 2 row(s), 1 inserted, 1 updated');
    expect((await items()).map((i) => `${i['item_code']} ${i['item_name']}`)).toEqual([
      'B-10 Bolt M10',
      'C-1 Cable',
      'N-8 Nut',
    ]);
    const amb = await importRows(
      db,
      model,
      service,
      ctx,
      'item',
      csv('item_code,item_name,default_supplier\nZ-1,Z,TWIN\n'),
    );
    expect(amb.issues[0]).toMatchObject({ line: 2, code: 'IM005' });
    const key = await importRows(db, model, service, ctx, 'item', csv('item_code\nB-10\n'), {
      key: 'item_name',
    });
    expect(key.issues[0]!.message).toBe("'item_name' is not record_name or a unique field");
  });

  it.each([
    ['en', 'Record'],
    ['tr', 'Kayıt'],
  ])('reads its own export back (round trip, %s)', async (lang, first) => {
    let text = '';
    const as = { format: 'csv', lang } as const;
    for await (const c of exportRows(service(db), model, ctx, 'item', {}, as)) text += c;
    expect(text).toMatch(new RegExp(`^\ufeff${first},`));
    const r = await importRows(db, model, service, ctx, 'item', csv(text), { key: 'record_name' });
    expect(formatImport(r).split('\n')).toEqual([
      'skipped (not writable): last_price, image',
      'ok: 3 row(s), nothing to change: the records are as the file says',
    ]);
  });
});

describe('taking an import back (faz-25/02b)', () => {
  const imports = () => createImports(db, model, service);
  const run = (text: string, file: string) =>
    importRows(db, model, service, ctx, 'item', csv(text), { key: 'item_code', file });
  const byCode = async (code: string) => (await items()).find((r) => r['item_code'] === code);

  it('deletes the new records and gives the changed ones their values from before', async () => {
    const old = await service(db).insert(ctx, 'item', {
      item_code: 'U-1',
      item_name: 'Old',
      unit: 'kg',
    });
    // The same record twice in a file: the first values are the ones from before.
    const r = await run('Code,Name,Unit\nU-1,A,pcs\nU-2,New,pcs\nU-1,B,pcs\n', 'march.csv');
    expect(r).toMatchObject({ ok: true, inserted: 1, updated: 2 });
    expect((await imports().list(ctx, 'item'))[0]).toMatchObject({
      id: r.id,
      file: 'march.csv',
      inserted: 1,
      updated: 2,
      undone_at: null,
    });
    expect(await imports().undo(ctx, 'item', r.id!)).toEqual({
      ok: true,
      deleted: 1,
      reset: 1,
      problems: [],
    });
    expect(await byCode('U-1')).toMatchObject({ item_name: 'Old', unit: 'kg' });
    expect(await byCode('U-2')).toBeUndefined();
    expect((await imports().list(ctx, 'item'))[0]!.undone_at).toBeTruthy();
    const story = await createTimeline(db, model).record(ctx, 'item', old.id);
    expect(story.data.map((e) => [e.kind, e.import])).toEqual([
      ['update', 'march.csv'],
      ['update', 'march.csv'],
      ['update', 'march.csv'],
      ['create', undefined],
    ]);
    await expect(imports().undo(ctx, 'item', r.id!)).rejects.toMatchObject({ code: 'DA021' });
  });

  it('is refused with the names of the records changed since; nothing is written', async () => {
    const r = await run('Code,Name,Unit\nU-1,A,pcs\nU-3,New,pcs\nU-4,Gone,pcs\n', 'april.csv');
    const three = (await byCode('U-3'))!;
    await service(db).update(ctx, 'item', three.id, { item_name: 'Mine', version: three.version });
    // Deleted by hand already: that one is not in the way.
    await service(db).remove(ctx, 'item', (await byCode('U-4'))!.id);
    expect(await imports().undo(ctx, 'item', r.id!)).toEqual({
      ok: false,
      deleted: 0,
      reset: 0,
      problems: [
        { id: three.id, title: 'Mine', code: 'DA021', message: 'was changed after the import' },
      ],
    });
    expect(await byCode('U-1')).toMatchObject({ item_name: 'A' });
    expect((await imports().list(ctx, 'item'))[0]!.undone_at).toBeNull();
  });

  it('needs the rights to delete and update; a dry run and a refused file leave no entry', async () => {
    const before = (await imports().list(ctx, 'item')).length;
    const rows = csv('Code,Name,Unit\nU-9,A,pcs\n');
    await importRows(db, model, service, ctx, 'item', rows, { dryRun: true });
    await importRows(db, model, service, ctx, 'item', csv('Code,Unit\nU-9,pcs\n'));
    expect(await imports().list(ctx, 'item')).toHaveLength(before);
    const real = await importRows(db, model, service, ctx, 'item', rows);
    const strict = structuredClone(model);
    for (const p of Object.values(strict.objects.find((o) => o.name === 'item')!.permissions))
      p.ops = p.ops.filter((o) => o !== 'delete');
    const weak = createImports(db, strict, (tx) => createRecordService(tx, strict));
    expect(await weak.undo(ctx, 'item', real.id!)).toMatchObject({
      ok: false,
      problems: [{ title: 'A', code: 'PE001' }],
    });
    const other = { ...ctx, tenantId: uuidv7() };
    await expect(imports().undo(other, 'item', real.id!)).rejects.toMatchObject({ code: 'DA003' });
    await expect(imports().undo(ctx, 'item', 'x')).rejects.toMatchObject({ code: 'DA003' });
    await expect(imports().list({ ...ctx, roles: ['requester'] }, 'item')).rejects.toMatchObject({
      code: 'PE001',
    });
  });
});

describe('Excel files (faz-25/01a)', () => {
  // With an amount that people may write.
  const open = () => {
    const m = structuredClone(model);
    const price = m.objects
      .find((o) => o.name === 'item')!
      .fields.find((f) => f.name === 'last_price')!;
    price.readonly = false;
    return m;
  };
  const svc = (tx: Db) => createRecordService(tx, open());
  const load = (f: Buffer, opts: object = {}) =>
    importFile(db, open(), svc, ctx, 'item', f, { key: 'item_code', file: 'a.xlsx', ...opts });
  const exported = async (columns?: string[]) => {
    const out: Buffer[] = [];
    const file = await exportXlsx(
      service(db),
      model,
      ctx,
      'item',
      { filter: { item_code: 'E-1' } },
      {
        lang: 'tr',
        ...(columns ? { columns } : {}),
      },
    );
    for await (const c of file) out.push(c);
    return Buffer.concat(out);
  };

  it('goes out, is changed by a spreadsheet library and comes back', async () => {
    await svc(db).insert(ctx, 'item', {
      item_code: 'E-1',
      item_name: "'=Vida",
      unit: 'pcs',
      last_price: '1.12',
    });
    const b = read(await exported(['item_code', 'item_name', 'unit', 'last_price']));
    const s = b.Sheets[b.SheetNames[0]!]!;
    const rows = utils.sheet_to_json<unknown[]>(s, { header: 1 });
    expect(rows[0]!.slice(1)).toHaveLength(4);
    expect(rows[1]!.slice(1)).toEqual(['E-1', "'=Vida", 'Adet', 1.12]);
    s['E2'] = { t: 'n', v: 1.125 };
    utils.sheet_add_aoa(s, [['', 'E-2', '=Somun', 'KG', 1250.5]], { origin: 'A3' });
    // 1.125 is a number of the file: nothing is unclear, as it would be in a CSV.
    const good = await load(write(b, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
    expect(good).toMatchObject({ ok: true, inserted: 1, updated: 1 });
    const all = await items();
    expect(all.find((r) => r['item_code'] === 'E-1')).toMatchObject({
      item_name: "'=Vida",
      last_price: '1.1250',
    });
    expect(all.find((r) => r['item_code'] === 'E-2')).toMatchObject({
      item_name: '=Somun',
      unit: 'kg',
    });
  });

  it('names what an Excel file holds that is no plain value, and still reads CSV', async () => {
    const b = read(await exported());
    b.Sheets[b.SheetNames[0]!]!['B2'] = { t: 'n', v: 2, f: '1+1' };
    const r = await load(write(b, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
    expect(formatImport(r, 'a.xlsx')).toContain('a.xlsx:2 B2 IM008 holds a formula');
    expect(r.ok).toBe(false);
    const text = Buffer.from('Code,Name,Unit\nE-1,Text,pcs\n');
    expect(await load(text, { dryRun: true })).toMatchObject({ ok: true, updated: 1 });
  });

  it('passes over columns that are empty, not over one that lost its header', async () => {
    const file = (extra: string) =>
      importRows(
        db,
        model,
        service,
        ctx,
        'item',
        csv(`Code,,Name,Unit,\nG-1,${extra},Gap,pcs,\n`),
        {
          dryRun: true,
        },
      );
    const r = await file('');
    expect([r.ok, r.columns.length]).toEqual([true, 3]);
    expect((await file('x')).issues).toMatchObject([{ target: '(empty)', code: 'IM001' }]);
  });

  it('writes no more rows than a sheet has', async () => {
    const many = { ...service(db), list: () => Promise.resolve({ rows: [], total: 1_048_576 }) };
    await expect(exportXlsx(many, model, ctx, 'item', {})).rejects.toMatchObject({ code: 'DA022' });
    await expect(
      exportXlsx(service(db), model, { ...ctx, roles: ['nobody'] }, 'item', {}),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(DA001|PE001)$/) as string });
  });
});
