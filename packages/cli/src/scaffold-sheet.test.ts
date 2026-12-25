// SPDX-License-Identifier: AGPL-3.0-or-later
/** An app from two sheets (faz-25/03a): spec files, then all their rows, with the link. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { xlsxBuffer } from '@specdesk/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { run } from './index.js';

const box = mkdtempSync(join(tmpdir(), 'specdesk-sheet-'));
const app = join(box, 'shop');
const orders = join(box, 'Siparişler.csv');
const suppliers = join(box, 'suppliers.xlsx');
const db = ['--pglite', join(box, 'db')];
const read = (path: string) => readFileSync(join(app, path), 'utf8');

beforeAll(async () => {
  writeFileSync(
    orders,
    'Sipariş No;Tedarikçi;Tarih;Tutar;Durum;Acil;Ağırlık\nS-1;Bolt A.Ş.;24/12/2026;1.234,50;Açık;evet;1,12\nS-2;Nuts Ltd;1.1.2027;99,00;Kapalı;hayır;2\nS-3;Bolt A.Ş.;2 Ocak 2027;100,00;Açık;;\n',
  );
  writeFileSync(
    suppliers,
    await xlsxBuffer({
      name: 'S',
      columns: [
        { label: 'Firma Adı', type: 'text' },
        { label: 'Vergi No', type: 'text' },
        { label: 'Limit', type: 'number' },
      ],
      rows: [
        ['Bolt A.Ş.', '0123456789', 1250.125],
        ['Nuts Ltd', '1234567890', 7],
      ],
    }),
  );
});
afterAll(() => rmSync(box, { recursive: true, force: true }));

it('makes a clean app and says how the rows go in', async () => {
  const r = await run([
    'scaffold',
    'app',
    app,
    '--from',
    orders,
    '--from',
    suppliers,
    '--roles',
    'admin',
  ]);
  expect([r.code, r.code ? r.stdout : '']).toEqual([0, '']);
  expect(r.stdout).toContain('ok shop: 2 objects');
  expect(r.stdout).toMatch(/data import .* suppliers [\s\S]*data import .* siparisler /);
  expect(read('objects/siparisler.yaml')).toBe(`object: siparisler
label: Siparişler
title_field: siparis_no
fields:
  siparis_no: { type: text, label: Sipariş No, required: true, unique: true }
  tedarikci: { type: link, label: Tedarikçi, to: suppliers }
  tarih: { type: date, required: true }
  tutar: { type: money, required: true }
  durum: { type: select, options: [ { value: acik, label: Açık }, { value: kapali, label: Kapalı } ], required: true }
  acil: { type: bool }
  agirlik: { type: decimal, label: Ağırlık }
permissions:
  admin: all
`);
  // Lists read ?limit= themselves.
  expect(read('objects/suppliers.yaml')).toContain('limit_text: { type: decimal, label: Limit');
  expect(read('views/_app.yaml')).toMatch(/items: \[ ?suppliers, siparisler ?\]/);
});

it('takes all rows of both, linked', async () => {
  const env = { SPECDESK_PASSWORD: 'long-enough-password' };
  expect((await run(['db', 'apply', app, ...db])).code).toBe(0);
  const tenant = (await run(['admin', 'create-tenant', 'T', ...db])).stdout.split(' ')[1]!;
  process.env['SPECDESK_PASSWORD'] = env.SPECDESK_PASSWORD;
  await run(['admin', 'create-user', 'a@x.io', ...db]);
  await run(['admin', 'add-member', tenant, 'a@x.io', 'admin', ...db]);
  const data = (...a: string[]) => run(['data', ...a, '--user', 'a@x.io', ...db]);
  expect((await data('import', app, 'suppliers', suppliers)).stdout).toBe(
    'ok: 2 row(s), 2 inserted, 0 updated',
  );
  expect((await data('import', app, 'siparisler', orders)).stdout).toBe(
    'ok: 3 row(s), 3 inserted, 0 updated',
  );
  const out = await data('export', app, 'siparisler', '--names', '--filter', 'sort=siparis_no');
  expect(out.stdout.split('\r\n')[1]).toMatch(
    /S-1,Bolt A\.Ş\.,2026-12-24,1234\.50*,acik,true,1\.12/,
  );
}, 30_000);

it('adds an object to an app, shows it first with --dry-run, and refuses a wrong file', async () => {
  const more = join(box, 'more.csv');
  writeFileSync(more, 'Name,Supplier\nAda,Bolt\n');
  const add = (...a: string[]) => run(['scaffold', 'object', app, ...a]);
  const dry = await add('visit', '--from', more, '--dry-run');
  expect(dry.stdout).toBe('visit: name:text!, supplier:text (1 rows)\nnothing written');
  expect(() => read('objects/visit.yaml')).toThrow();
  expect((await add('visit', '--from', more)).stdout).toContain('wrote objects/visit.yaml');
  expect((await add('two', '--from', more, '--from', more)).stderr).toContain(
    'one name for 2 sheets',
  );
  expect((await add('--from', join(box, 'none.csv'))).stderr).toContain('cannot read the file');
  writeFileSync(more, 'PK broken');
  expect((await add('--from', more)).stderr).toContain('IM008');
  const bad = await run(['scaffold', 'app', join(box, 'new'), '--from', more]);
  expect(bad.code).toBe(1);
  expect(() => readFileSync(join(box, 'new', 'app.yaml'))).toThrow();
});
