// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { readDay } from './cells.js';
import { DataError } from './errors.js';
import { parseCsv } from './import.js';
import { proposeObjects, type ProposedField, type SheetTable } from './propose.js';

const table = (name: string, text: string): SheetTable => {
  const rows = parseCsv(text);
  if (rows instanceof DataError) throw rows;
  return { name, rows };
};
const short = (f: ProposedField) =>
  `${f.name}:${f.type}${f.to ? `>${f.to}` : ''}${f.format ? `(${f.format})` : ''}${f.options ? `=${f.options.map((o) => o.value).join('|')}` : ''}${f.required ? '!' : ''}${f.unique ? '*' : ''}`;
const fields = (text: string) => proposeObjects([table('T', text)])[0]!.fields.map(short);
const column = (header: string, ...cells: string[]) =>
  fields(`${[header, ...cells].map((c) => `${c};k`).join('\n')}\n`)[0];

describe('an object from a sheet (faz-25/03a)', () => {
  it('tells the types of columns, in Turkish and English writing', () => {
    expect(column('Weight', '1.5', '2.125')).toBe('weight:decimal!');
    expect(column('Ağırlık', '1.234,5', '2')).toBe('agirlik:decimal!');
    expect(column('Birim fiyat', '10', '25')).toBe('birim_fiyat:money!');
    expect(column('Adet', '10', '')).toBe('adet:int');
    expect(column('Gün', '24.12.2026', '1 Ağustos 2026')).toBe('gun:date!');
    expect(column('Day', '04/12/2026', '24/12/2026')).toBe('day:date!');
    expect(column('Start', '24.12.2026 09:30', '')).toBe('start:datetime');
    expect(column('Active', 'yes', 'no')).toBe('active:bool');
    expect(column('Acil', 'x', '')).toBe('acil:bool');
    expect(column('Mail', 'a@b.co', 'c@d.co')).toBe('mail:text(email)!*');
    expect(column('Site', 'https://a.co', '')).toBe('site:text(url)');
    expect(column('Not', 'x'.repeat(200), '')).toBe('not:longtext');
    expect(column('Durum', 'Açık', 'Açık', 'Kapalı')).toBe('durum:select=acik|kapali!');
    expect(column('Empty', '', '')).toBe('empty:text');
  });

  it('keeps as text what is no number, or not clear', () => {
    expect(column('Kod', '12', '13')).toBe('kod:text!*');
    expect(column('Phone', '0532', '0533')).toBe('phone:text');
    expect(column('Weight', '1.250', '2')).toBe('weight:text');
    expect(column('Day', '04/12/2026', '05/12/2026')).toBe('day:text');
    expect(column('Day', '31.02.2026', '')).toBe('day:text');
    expect(column('City', 'Ankara', 'Ankara', 'İzmir')).toBe('city:text');
  });

  it('gives every column a name of its own and says what it leaves out', () => {
    const [o] = proposeObjects([
      table(
        'Müşteri Listesi',
        'ID,Version,2024 Ciro,Ciro!,Ciro?,ciro!,,record_name\n1,2,3,4,5,6,7,8\n',
      ),
    ]);
    expect(o!.name).toBe('musteri_listesi');
    expect(o!.fields.map((f) => f.name)).toEqual([
      'id_text',
      'version_text',
      'f_2024_ciro',
      'ciro',
      'ciro_2',
    ]);
    expect(o!.left.map((l) => l.header)).toEqual(['ciro!', '', 'record_name']);
    const same = proposeObjects([
      table('user', 'A\nx\n'),
      table('order', 'A\nx\n'),
      table('order', 'A\nx\n'),
    ]);
    expect(same.map((x) => x.name)).toEqual(['user_list', 'order', 'order_2']);
  });

  it('links a column to the sheet whose records it names, that one first', () => {
    const [a, b, ...more] = proposeObjects([
      table('orders', 'No;Customer;Item no;Copies\nS1;Acme;7;1\nS2;Beta;8;2\nS3;Acme;7;1\n'),
      table('customers', 'Name;City\nAcme;Rome\nBeta;Oslo\nCid;Rome\n'),
      table('items', 'Item no;Title\n7;Bolt\n8;Nut\n1;Cap\n2;Pin\n'),
    ]);
    expect([a!.name, b!.name, more[0]!.name]).toEqual(['customers', 'items', 'orders']);
    expect(more[0]!.fields.map(short)).toEqual([
      'no:text!*',
      'customer:link>customers',
      'item_no:link>items!',
      // 1 and 2 are item numbers too, by chance.
      'copies:int!',
    ]);
    expect(b!.fields.map(short)[0]).toBe('item_no:text!*');
  });

  it('links to an object the app has by its name, and never in a circle', () => {
    const [o] = proposeObjects(
      [table('order', 'No;Tedarikçi\n1;Bolt\n2;Nuts\n')],
      [{ name: 'supplier', labels: ['Supplier', 'Tedarikçi'] }],
    );
    expect(o!.fields.map(short)).toEqual(['no:text!*', 'tedarikci:link>supplier']);
    const two = proposeObjects([
      table('a', 'Name;Other\nx;p\ny;p\nz;q\n'),
      table('b', 'Name;Other\np;x\nq;x\nr;y\n'),
    ]);
    expect(two.flatMap((x) => x.fields.filter((f) => f.to))).toHaveLength(1);
  });

  it('reads days with names of months', () => {
    for (const [text, day] of [
      ['24 December 2026', '2026-12-24'],
      ['Dec 24, 2026', '2026-12-24'],
      ['5 Şub 2026', '2026-02-05'],
      ['5 KASIM 2026', '2026-11-05'],
      ['5-Eki-2026', '2026-10-05'],
      ['1.2.2026 9:05', '2026-02-01T09:05'],
    ])
      expect(readDay(text!)).toBe(day);
    for (const text of ['5 Foo 2026', '04/12/2026', '12.2026', 'May', ''])
      expect(readDay(text)).toBeUndefined();
  });
});
