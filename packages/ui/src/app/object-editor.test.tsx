// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptText,
  fileKinds,
  optionOps,
  setPlainLang,
  nameFrom,
  newFieldsOps,
  NO_FIELD,
  shortFields,
  editOps,
  headOps,
  withTitle,
  labelOps,
  labelText,
  moveOps,
  objectFields,
  objectHead,
  removeFieldOps,
  renameOps,
  renderObjectFields,
  settingOps,
  optionListOps,
  renameOptionOps,
  countable,
  countOps,
  fetchable,
} from '../model/object-editor.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
let model: SpecModel;
const itemYaml = readFileSync(resolve(APP, 'objects/item.yaml'), 'utf8');

beforeAll(async () => {
  // Its own chunk: load it here, not within a find's second.
  await import('./studio.js');
  model = (await loadSpecDir(APP)).model!;
});
beforeEach(() => {
  localStorage.clear();
});

describe('object editor model', () => {
  const { rows } = objectFields(itemYaml, 'tr');
  const row = (n: string) => rows.find((r) => r.name === n)!;

  it('reads fields with labels in the language and their lines', () => {
    expect(row('unit')).toMatchObject({
      type: 'select',
      label: 'Birim',
      labelMap: true,
      required: true,
      default: 'pcs',
    });
    expect(rows.map((r) => r.name)).toEqual([
      'item_code',
      'item_name',
      'unit',
      'default_supplier',
      'last_price',
      'description',
      'image',
      'active',
    ]);
    expect(row('unit').endLine).toBeGreaterThan(row('unit').line);
    expect(objectFields('fields: [', 'en').error).toBeTruthy();
    expect(objectFields('fields: { n: int }', 'en').rows[0]!.type).toBe('int');
  });

  it('turns edits into minimal patch ops', () => {
    expect(editOps(row('unit'), { label: 'Ölçü', required: true }, 'tr')).toEqual([
      { at: 'fields.unit.label.tr', set: 'Ölçü' },
    ]);
    expect(editOps(row('item_code'), { unique: false, default: 'X-1' })).toEqual([
      { at: 'fields.item_code.unique', remove: true },
      { at: 'fields.item_code.default', set: 'X-1' },
    ]);
    expect(editOps(row('active'), { default: 'false', type: 'bool' })).toEqual([
      { at: 'fields.active.default', set: false },
    ]);
    expect(editOps(row('last_price'), { default: '2.5' })).toEqual([
      { at: 'fields.last_price.default', set: 2.5 },
    ]);
    expect(removeFieldOps(row('image'))).toEqual([{ at: 'fields.image', remove: true }]);
    const add = (...fields: Partial<typeof NO_FIELD>[]) =>
      newFieldsOps(
        rows,
        fields.map((f) => ({ ...NO_FIELD, ...f })),
      );
    expect(
      add(
        { label: 'weight', type: 'decimal' },
        {},
        { label: 'Back by', type: 'date', required: true },
        { label: 'Kind', type: 'select', options: 'tool, machine|tool' },
        { label: 'Open', type: 'bool', options: 'true' },
        { label: 'Contact', type: 'text:email' },
        { label: 'Owner', type: 'link:user' },
      ),
    ).toEqual([
      { at: 'fields.weight', set: { type: 'decimal' } },
      { at: 'fields.back_by', set: { type: 'date', label: 'Back by', required: true } },
      { at: 'fields.kind', set: { type: 'select', options: ['tool', 'machine'] } },
      { at: 'fields.open', set: { type: 'bool', default: true } },
      { at: 'fields.contact', set: { type: 'text', format: 'email' } },
      { at: 'fields.owner', set: { type: 'link', to: 'user' } },
    ]);
    expect(add({ label: 'unit' })).toBe("'unit' already exists");
    expect(add({ label: 'a' }, { label: 'A' })).toBe("'a' already exists");
    expect(add({ label: '2nd' })).toMatch(/start with a letter/);
    expect(add({ label: 'Kind', type: 'select' })).toMatch(/needs options/);
    expect(add({})).toBe('name a field first');
    expect(nameFrom('İade günü (ısı)')).toBe('iade_gunu_isi');
    expect(newFieldsOps([], [{ ...NO_FIELD, label: 'Dönüş' }], 'tr')).toEqual([
      { at: 'fields.donus', set: { type: 'text', label: { tr: 'Dönüş' } } },
    ]);
    expect(
      shortFields([
        { at: 'fields.a', set: { type: 'link', to: 'b', required: true } },
        { at: 'fields.c', set: { type: 'select', options: ['x', 'y'] } },
      ]),
    ).toBe('a:link>b!,c:select=x|y');
  });

  it('puts check messages on the field they point at', () => {
    const d: StudioDiagnostic = {
      file: 'objects/item.yaml',
      line: row('unit').line + 2,
      code: 'SD013',
      message: 'bad option',
      hint: 'h',
    };
    const out = objectFields(itemYaml, 'en', [d]).rows;
    expect(out.find((r) => r.name === 'unit')!.problems).toEqual([d]);
    expect(renderObjectFields(out).split('\n').slice(3, 5)).toEqual([
      '  unit: select "Unit" required default=pcs options=pcs|kg|m|l|h',
      `    ! ${d.line} SD013 bad option`,
    ]);
  });
});

describe('object editor settings model', () => {
  const { rows } = objectFields(itemYaml, 'en');
  const row = (n: string) => rows.find((r) => r.name === n)!;

  it('a copy that follows its source stops with the source', () => {
    const text = `object: visit
fields:
  item: { type: link, to: item }
  item_name: { type: text, fetch: item.item_name, live: true }
`;
    const copy = objectFields(text, 'en').rows.find((r) => r.name === 'item_name')!;
    expect(settingOps(copy, 'live', 'false')).toEqual([
      { at: 'fields.item_name.live', set: false },
    ]);
    expect(settingOps(copy, 'fetch', '')).toEqual([
      { at: 'fields.item_name.fetch', remove: true },
      { at: 'fields.item_name.live', remove: true },
    ]);
  });

  it('reads and edits type settings', () => {
    expect(row('unit').settings).toMatchObject({
      options: 'pcs|kg|m|l|h',
      computed: '',
      fetch: '',
      read: '',
      write: '',
    });
    expect(settingOps(row('unit'), 'read', 'buyer|approver')).toEqual([
      { at: 'fields.unit.read', set: ['buyer', 'approver'] },
    ]);
    expect(row('default_supplier').settings['to']).toBe('supplier');
    expect(row('item_code').settings['max_length']).toBe('40');
    const items = row('unit').optionItems;
    const opts = optionListOps(row('unit'), [items[0], 'box', items[1]]);
    expect(opts).toEqual([
      {
        at: 'fields.unit.options',
        set: [
          { value: 'pcs', label: { en: 'Pieces', tr: 'Adet' } },
          'box',
          { value: 'kg', label: { en: 'Kilogram', tr: 'Kilogram' } },
        ],
      },
    ]);
    // A default that is worked out is typed like any other, and stays when options change.
    expect(editOps(row('last_price'), { default: '= 2 * 3' })).toEqual([
      { at: 'fields.last_price.default', set: '= 2 * 3' },
    ]);
    const worked = { ...row('unit'), default: "= 'box'" };
    expect(optionListOps(worked, [items[0]])).toHaveLength(1);
    // The default goes with its option, and follows it to a new value.
    expect(optionListOps(row('unit'), items.slice(1))).toEqual([
      { at: 'fields.unit.options', set: items.slice(1) },
      { at: 'fields.unit.default', remove: true },
    ]);
    expect(renameOptionOps(row('unit'), 0, 'piece')).toEqual([
      {
        at: 'fields.unit.options',
        set: [{ value: 'piece', label: { en: 'Pieces', tr: 'Adet' } }, ...items.slice(1)],
      },
      { at: 'fields.unit.default', set: 'piece' },
    ]);
    expect(renameOptionOps(row('unit'), 0, 'kg')).toBe("'kg' is an option already");
    expect(renameOptionOps(row('unit'), 0, ' ')).toEqual([]);
    expect(optionListOps(row('unit'), [])[0]).toEqual({ at: 'fields.unit.options', remove: true });
    // What a field can copy from the records its neighbours link to.
    expect(fetchable(row('description'), rows, model.objects)).toContain(
      'default_supplier.supplier_name',
    );
    expect(fetchable(row('last_price'), rows, model.objects)).not.toContain(
      'default_supplier.supplier_name',
    );
    // Over two links as well (D-278).
    const via = objectFields('fields:\n  item: { type: link, to: item }\n  x: text\n').rows;
    expect(fetchable(via[1]!, via, model.objects)).toEqual(
      expect.arrayContaining(['item.item_code', 'item.default_supplier.supplier_name']),
    );
    // What a field can count or sum of the records that link here (D-279).
    const item = model.objects.find((o) => o.name === 'item')!;
    const counted = countable(row('last_price'), 'supplier', model.objects);
    expect(counted.count).toContain('item');
    expect(counted.sum).toContain('item.last_price');
    expect(countable(row('last_price'), 'item', [item]).sum).toEqual([]);
    const seats = objectFields('fields: { n: { type: int, count: a, via: b, where: c=1 } }')
      .rows[0]!;
    expect(countOps(seats, 'sum', 'x.y')).toEqual([
      { at: 'fields.n.sum', set: 'x.y' },
      { at: 'fields.n.count', remove: true },
      { at: 'fields.n.via', remove: true },
      { at: 'fields.n.where', remove: true },
    ]);
    expect(countOps(seats, 'sum', 'a.y').map((o) => o.at)).toEqual([
      'fields.n.sum',
      'fields.n.count',
    ]);
    expect(settingOps(row('item_code'), 'max_length', '60')).toEqual([
      { at: 'fields.item_code.max_length', set: 60 },
    ]);
    expect(settingOps(row('item_code'), 'max_length', '')).toEqual([
      { at: 'fields.item_code.max_length', remove: true },
    ]);
    expect(settingOps(row('item_code'), 'max_length', '40')).toEqual([]);
    expect(row('image').settings).toMatchObject({
      accept: 'image/png|image/jpeg',
      max_size: '2MB',
      multiple: '',
      read: '',
      write: '',
    });
    expect(settingOps(row('image'), 'accept', 'image/* | .pdf')).toEqual([
      { at: 'fields.image.accept', set: ['image/*', '.pdf'] },
    ]);
    expect(settingOps(row('image'), 'multiple', 'true')).toEqual([
      { at: 'fields.image.multiple', set: true },
    ]);
    expect(settingOps(row('default_supplier'), 'filter', 'active=true')).toEqual([
      { at: 'fields.default_supplier.filter', set: 'active=true' },
    ]);
  });

  it('renames in place, moves, and edits the object head', () => {
    expect(renameOps(rows, row('description'), 'notes', true)).toEqual([
      { at: 'fields.description', rename: 'notes' },
      { at: 'fields.notes.renamed_from', set: 'description' },
    ]);
    expect(renameOps(rows, row('description'), 'notes', false)).toEqual([
      { at: 'fields.description', rename: 'notes' },
    ]);
    expect(renameOps(rows, row('description'), 'unit', true)).toBe("'unit' already exists");
    expect(moveOps(row('active'), -1)).toEqual([{ at: 'fields.active', move: -1 }]);
    const head = objectHead(itemYaml, 'tr');
    expect(head).toMatchObject({ label: 'Malzeme', labelMap: true, titleField: 'item_name' });
    expect(headOps(head, { label: 'Ürün', titleField: 'item_code' }, 'tr')).toEqual([
      { at: 'label.tr', set: 'Ürün' },
      { at: 'title_field', set: 'item_code' },
    ]);
  });
});

describe('labels in several languages (D-116)', () => {
  it('reads a label for one language and marks what is missing', async () => {
    const { parseDocument } = await import('yaml');
    const node = (y: string) => parseDocument(y).get('label', true);
    expect(labelText(node('label: { en: Item, tr: Malzeme }'), 'tr')).toEqual({
      label: 'Malzeme',
      labelMap: true,
      labelMissing: false,
      labelFallback: 'Malzeme',
    });
    expect(labelText(node('label: { en: Item }'), 'tr')).toMatchObject({
      label: '',
      labelMissing: true,
      labelFallback: 'Item',
    });
    expect(labelText(node('label: Item'), 'tr')).toMatchObject({
      label: '',
      labelMap: false,
      labelMissing: true,
    });
    expect(labelText(node('label: Item'), 'en')).toMatchObject({
      label: 'Item',
      labelMissing: false,
    });
    expect(labelText(undefined, 'tr')).toMatchObject({ label: '', labelMissing: false });
  });

  it('keeps the English text when a plain label gets a translation', async () => {
    const { parseDocument } = await import('yaml');
    const plain = labelText(parseDocument('label: Item').get('label', true), 'tr');
    expect(labelOps('label', plain, 'Malzeme', 'tr')).toEqual([
      { at: 'label', set: { en: 'Item', tr: 'Malzeme' } },
    ]);
    expect(labelOps('label', plain, '', 'tr')).toEqual([]);
    expect(labelOps('label', labelText(undefined, 'tr'), 'Kalem', 'tr')).toEqual([
      { at: 'label', set: { tr: 'Kalem' } },
    ]);
  });
});

describe('texts without a language (D-237)', () => {
  afterEach(() => setPlainLang(undefined));

  it("are in the app's first language", async () => {
    const { parseDocument } = await import('yaml');
    const label = (y: string) => labelText(parseDocument(y).get('label', true), 'tr');
    const field = { ...NO_FIELD, label: 'Geri dönüş', type: 'date' };
    expect(newFieldsOps([], [field], 'tr')).toMatchObject([
      { set: { label: { tr: 'Geri dönüş' } } },
    ]);
    setPlainLang('tr');
    expect(newFieldsOps([], [field], 'tr')).toMatchObject([{ set: { label: 'Geri dönüş' } }]);
    expect(label('label: Ekipman')).toMatchObject({ label: 'Ekipman', labelMissing: false });
    expect(labelOps('label', label('label: Ekipman'), 'Alet', 'tr')).toEqual([
      { at: 'label', set: 'Alet' },
    ]);
    // Written in English in an app that is Turkish first.
    const plain = labelText(parseDocument('label: Ekipman').get('label', true), 'en');
    expect(labelOps('label', plain, 'Equipment', 'en')).toEqual([
      { at: 'label', set: { tr: 'Ekipman', en: 'Equipment' } },
    ]);
    const rows = objectFields('fields:\n  s: { type: select, options: [a] }\n', 'tr').rows;
    expect(optionOps(rows[0]!, 0, { label: 'İlk' }, 'tr')).toEqual([
      { at: 'fields.s.options.0', set: { value: 'a', label: 'İlk' } },
    ]);
  });
});

describe('file types (faz-21/05)', () => {
  it('reads an accept list as kinds and the rest, and writes it back', () => {
    expect(fileKinds('image/*|.pdf|.doc|application/zip')).toEqual({
      kinds: ['image', 'pdf'],
      rest: '.doc, application/zip',
    });
    expect(acceptText(['pdf', 'word'], '.doc, .zip')).toBe('.pdf|.doc|.docx|.zip');
    expect(fileKinds('')).toEqual({ kinds: [], rest: '' });
  });
});

describe('object editor screen', () => {
  function setup(files: Record<string, string>, path = '/studio/object/item') {
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      studio: { ok: true, summary: 'ok purchasing', diagnostics: [] },
      studioFiles: files,
      studioDiagnose: (path, text) =>
        /odd:\s+type: date/.test(text)
          ? [
              {
                file: path,
                line: text.split('\n').findIndex((l) => l.includes('odd:')) + 1,
                code: 'SD099',
                message: 'odd dates are not allowed',
                hint: 'pick another type',
              },
            ]
          : [],
    });
    render(<App source={source} initialPath={path} />);
    return source;
  }

  it('edits an extend file: its fields and permissions, the package fields read-only (faz-10/05)', async () => {
    const contactYaml = readFileSync(resolve(APP, 'objects/contact.yaml'), 'utf8');
    const files = { 'objects/contact.yaml': contactYaml };
    setup(files, '/studio/object/contact');
    expect(
      await screen.findByText(
        'Extends contact from package contacts@1.0.0: this file adds fields and sets permissions.',
      ),
    ).toBeTruthy();
    const fields = await screen.findByRole('region', { name: 'Fields' });
    expect(within(fields).queryByRole('combobox', { name: 'Title field' })).toBeNull();
    const pkg = screen.getByRole('region', { name: 'Fields from the package' });
    expect(within(pkg).getByText('email')).toBeTruthy();
    expect(within(pkg).queryByText('supplier')).toBeNull();
    await userEvent.type(within(fields).getByRole('textbox', { name: 'New field 1 Name' }), 'role');
    await userEvent.click(within(fields).getByRole('button', { name: 'Add fields' }));
    await waitFor(() =>
      expect(within(fields).getByRole('button', { name: 'Save' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await userEvent.click(within(fields).getByRole('button', { name: 'Save' }));
    expect(await within(fields).findByText('Saved.')).toBeTruthy();
    expect(files['objects/contact.yaml']).toMatch(/^extend: contact$/m);
    expect(files['objects/contact.yaml']).toMatch(/role:\s+type: text/);
  });

  it('shows a package object without an extend file read-only', async () => {
    setup({ 'objects/item.yaml': itemYaml }, '/studio/object/contact');
    expect(await screen.findByText(/^From package contacts@1.0.0; read-only here./)).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Fields from the package' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Fields' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Source' })).toBeNull();
  });

  it('edits, checks with a dry run, saves and discards', async () => {
    const files = { 'objects/item.yaml': itemYaml };
    setup(files);
    const fields = await screen.findByRole('region', { name: 'Fields' });
    await userEvent.click(within(fields).getByRole('checkbox', { name: 'description Required' }));
    expect(await within(fields).findByText('1 unsaved change')).toBeTruthy();
    await waitFor(() =>
      expect(
        within(fields)
          .getByRole('checkbox', { name: 'description Required' })
          .getAttribute('aria-checked'),
      ).toBe('true'),
    );
    await userEvent.type(
      within(fields).getByRole('textbox', { name: 'New field 1 Name' }),
      'weight',
    );
    await userEvent.selectOptions(
      within(fields).getByRole('combobox', { name: 'New field 1 Type' }),
      'decimal',
    );
    await userEvent.click(within(fields).getByRole('button', { name: 'Add fields' }));
    expect(await within(fields).findByText('weight', { selector: 'td' })).toBeTruthy();
    expect(files['objects/item.yaml']).toBe(itemYaml);
    await waitFor(() =>
      expect(within(fields).getByRole('button', { name: 'Save' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await userEvent.click(within(fields).getByRole('button', { name: 'Save' }));
    expect(await within(fields).findByText('Saved.')).toBeTruthy();
    expect(files['objects/item.yaml']).toMatch(/description: .*required: true/);
    expect(files['objects/item.yaml']).toMatch(/weight:\s+type: decimal/);
  });

  it('marks labels without a text in the current language', async () => {
    localStorage.setItem('specdesk.prefs', JSON.stringify({ lang: 'tr', theme: 'light' }));
    setup({
      'objects/item.yaml': itemYaml.replace(/label: \{ en: Item, tr: Malzeme \}/, 'label: Item'),
    });
    const fields = await screen.findByRole('region', { name: 'Alanlar' });
    const marks = within(fields).getAllByText('Türkçe metni yok');
    expect(marks.length).toBeGreaterThan(0);
    expect(fields.querySelector('input[placeholder="Item"]')).toBeTruthy();
  });

  it('shows check messages next to the field', async () => {
    setup({ 'objects/item.yaml': itemYaml });
    const fields = await screen.findByRole('region', { name: 'Fields' });
    await userEvent.type(within(fields).getByRole('textbox', { name: 'New field 1 Name' }), 'odd');
    await userEvent.click(within(fields).getByRole('button', { name: 'Add fields' }));
    // The fake check refuses a date field named odd.
    await userEvent.selectOptions(
      await within(fields).findByRole('combobox', { name: 'odd Type' }),
      'date',
    );
    expect(await within(fields).findByText('2 unsaved changes')).toBeTruthy();
    expect(await within(fields).findByText('odd dates are not allowed')).toBeTruthy();
    expect(within(fields).getByText('pick another type')).toBeTruthy();
  });

  it('reports a conflict when the file changed elsewhere', async () => {
    const files = { 'objects/item.yaml': itemYaml };
    const source = setup(files);
    const fields = await screen.findByRole('region', { name: 'Fields' });
    // Someone else writes the file after the editor read it.
    await source.studioPatch!('objects/item.yaml', [{ at: 'title_field', set: 'item_code' }], {
      dryRun: false,
    });
    await userEvent.click(within(fields).getByRole('checkbox', { name: 'active Required' }));
    expect(await within(fields).findByRole('alert')).toBeTruthy();
    await userEvent.click(within(fields).getByRole('button', { name: 'Keep my edits' }));
    await waitFor(() => expect(within(fields).queryByRole('alert')).toBeNull());
    expect(within(fields).getByText('1 unsaved change')).toBeTruthy();
    await waitFor(() =>
      expect(within(fields).getByRole('button', { name: 'Save' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await userEvent.click(within(fields).getByRole('button', { name: 'Save' }));
    expect(await within(fields).findByText('Saved.')).toBeTruthy();
    expect(files['objects/item.yaml']).toMatch(/title_field: item_code/);
    expect(
      objectFields(files['objects/item.yaml']).rows.find((r) => r.name === 'active')!.required,
    ).toBe(true);
  });

  it('changes settings, renames and moves a field, and the object label', async () => {
    const files = { 'objects/item.yaml': itemYaml };
    setup(files);
    const fields = await screen.findByRole('region', { name: 'Fields' });
    await userEvent.click(within(fields).getByRole('button', { name: 'unit Settings' }));
    const add = within(fields).getByRole('textbox', { name: 'unit New option' });
    await userEvent.type(add, 'box{Enter}');
    await userEvent.click(within(fields).getByRole('button', { name: 'description Settings' }));
    const name = within(fields).getByRole('textbox', { name: 'description Rename' });
    await userEvent.clear(name);
    await userEvent.type(name, 'notes');
    await userEvent.tab();
    expect(await within(fields).findByText('notes', { selector: 'td' })).toBeTruthy();
    await userEvent.click(within(fields).getByRole('button', { name: 'active Move up' }));
    const label = within(fields).getByRole('textbox', { name: 'Object label' });
    await userEvent.clear(label);
    await userEvent.type(label, 'Article');
    await userEvent.tab();
    expect(await within(fields).findByText('5 unsaved changes')).toBeTruthy();
    await waitFor(() =>
      expect(within(fields).getByRole('button', { name: 'Save' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await userEvent.click(within(fields).getByRole('button', { name: 'Save' }));
    expect(await within(fields).findByText('Saved.')).toBeTruthy();
    const text = files['objects/item.yaml'];
    expect(text).toMatch(/- box/);
    expect(text).toMatch(/notes:[\s\S]*renamed_from: description/);
    expect(text.indexOf('active:')).toBeLessThan(text.indexOf('image:'));
    expect(text).toMatch(/en: Article/);
  });

  it('keeps the title field right when its field is renamed or removed', () => {
    const head = objectHead(
      'object: a\ntitle_field: name\nfields:\n  name: { type: text }\n',
      'en',
    );
    const at = 'fields.name';
    expect(withTitle(head, [{ at, remove: true }])).toEqual([
      { at, remove: true },
      { at: 'title_field', remove: true },
    ]);
    expect(withTitle(head, [{ at, rename: 'code' }])).toEqual([
      { at, rename: 'code' },
      { at: 'title_field', set: 'code' },
    ]);
    expect(withTitle(head, [{ at: 'fields.b', remove: true }])).toHaveLength(1);
    expect(withTitle(head, 'no')).toBe('no');
  });

  it('deletes an object after a question', async () => {
    const files: Record<string, string> = {
      'objects/item.yaml': itemYaml,
      'objects/note.yaml': 'object: note\nfields:\n  title: { type: text }\n',
      'views/note.yaml': 'object: note\nviews: {}\n',
    };
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      studio: { ok: true, summary: 'ok', diagnostics: [] },
      studioFiles: files,
    });
    render(<App source={source} initialPath="/studio/object/note" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete note' }));
    const ask = await screen.findByRole('dialog', { name: 'Delete note' });
    expect(files['objects/note.yaml']).toBeTruthy();
    await userEvent.click(within(ask).getByRole('button', { name: 'Delete' }));
    await screen.findByRole('form', { name: 'New object' });
    expect(Object.keys(files)).toEqual(['objects/item.yaml']);
    await waitFor(() => expect(screen.queryByRole('link', { name: 'note' })).toBeNull());
  });

  it('asks about roles saved but not applied yet', async () => {
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      studio: { ok: true, summary: 'ok', diagnostics: [], roles: ['buyer', 'auditor'] },
      studioFiles: { 'objects/item.yaml': itemYaml },
    });
    render(<App source={source} initialPath="/studio" />);
    const box = await screen.findByRole('checkbox', { name: 'May read it auditor' });
    expect(box.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('checkbox', { name: 'May read it approver' })).toBeNull();
  });

  it('picks options, their default, roles and searched fields (faz-20/05b)', async () => {
    const files = { 'objects/item.yaml': itemYaml };
    setup(files);
    const fields = await screen.findByRole('region', { name: 'Fields' });
    const get = (role: string, name: string) => within(fields).getByRole(role, { name });
    await userEvent.click(get('button', 'unit Settings'));
    // Records hold a saved value: its label can change, the value cannot.
    expect(within(fields).queryByRole('textbox', { name: 'unit kg Value' })).toBeNull();
    await userEvent.type(get('textbox', 'unit New option'), 'box, crate');
    await userEvent.click(get('button', 'unit Add options'));
    const crate = await within(fields).findByRole('textbox', { name: 'unit crate Value' });
    await userEvent.clear(crate);
    await userEvent.type(crate, 'pallet');
    await userEvent.tab();
    await userEvent.click(
      await within(fields).findByRole('button', { name: 'unit pallet Move up' }),
    );
    await waitFor(() =>
      expect(
        within(get('table', 'unit Options'))
          .getAllByRole('textbox', { name: /Value$/ })
          .map((x) => (x as HTMLInputElement).value),
      ).toEqual(['pallet', 'box']),
    );
    await userEvent.click(get('button', 'unit pcs Remove'));
    await waitFor(() => expect(get('combobox', 'unit Default')).toHaveProperty('value', ''));
    await userEvent.selectOptions(get('combobox', 'unit Default'), 'pallet');
    await waitFor(() => expect(get('combobox', 'unit Default')).toHaveProperty('value', 'pallet'));
    await userEvent.click(get('checkbox', 'unit Roles that change it buyer'));
    await waitFor(() =>
      expect(get('checkbox', 'unit Roles that change it buyer').getAttribute('aria-checked')).toBe(
        'true',
      ),
    );
    await userEvent.selectOptions(get('combobox', 'Search in…'), 'item_code');
    await waitFor(() => expect(get('button', 'Searched fields item_code Remove')).toBeTruthy());
    await waitFor(() => expect(get('button', 'Save')).toHaveProperty('disabled', false));
    await userEvent.click(get('button', 'Save'));
    expect(await within(fields).findByText('Saved.')).toBeTruthy();
    const unit = objectFields(files['objects/item.yaml']).rows.find((r) => r.name === 'unit')!;
    expect(unit.settings).toMatchObject({ options: 'kg|m|l|h|pallet|box', write: 'buyer' });
    expect(unit.default).toBe('pallet');
    expect(objectHead(files['objects/item.yaml']).settings.search).toBe('item_code');
  });

  it('ticks file types and takes sample values a line each (faz-21/05)', async () => {
    const files = { 'objects/item.yaml': itemYaml };
    setup(files);
    const fields = await screen.findByRole('region', { name: 'Fields' });
    const get = (role: string, name: string) => within(fields).getByRole(role, { name });
    await userEvent.click(get('button', 'image Settings'));
    await userEvent.click(get('checkbox', 'image File types PDF'));
    await waitFor(() =>
      expect(get('checkbox', 'image File types PDF').getAttribute('aria-checked')).toBe('true'),
    );
    await userEvent.click(get('button', 'description Settings'));
    await userEvent.type(get('textbox', 'description Sample values 1'), 'BOLT-8');
    await userEvent.tab();
    await waitFor(() => expect(get('textbox', 'description Sample values 2')).toBeTruthy());
    await userEvent.type(get('textbox', 'description Sample values 2'), 'NUT-8');
    await userEvent.tab();
    await waitFor(() => expect(get('textbox', 'description Sample values 3')).toBeTruthy());
    await waitFor(() => expect(get('button', 'Save')).toHaveProperty('disabled', false));
    await userEvent.click(get('button', 'Save'));
    expect(await within(fields).findByText('Saved.')).toBeTruthy();
    const rows = objectFields(files['objects/item.yaml']).rows;
    const saved = (n: string) => rows.find((r) => r.name === n)!.settings;
    expect(saved('image')['accept']).toBe('.pdf|image/png|image/jpeg');
    expect(saved('description')['sample']).toBe('BOLT-8|NUT-8');
  });

  it('creates a new object and opens it', async () => {
    const files: Record<string, string> = { 'objects/item.yaml': itemYaml };
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      studio: { ok: true, summary: 'ok', diagnostics: [] },
      studioFiles: files,
    });
    render(<App source={source} initialPath="/studio" />);
    const form = await screen.findByRole('form', { name: 'New object' });
    await userEvent.type(within(form).getByRole('textbox', { name: 'Object name' }), 'book');
    // The first line is there already: the field that names the record.
    await userEvent.clear(within(form).getByRole('textbox', { name: 'New field 1 Name' }));
    await userEvent.type(within(form).getByRole('textbox', { name: 'New field 1 Name' }), 'Title');
    await userEvent.type(
      within(form).getByRole('textbox', { name: 'New field 2 Name' }),
      'Page count',
    );
    await userEvent.selectOptions(
      within(form).getByRole('combobox', { name: 'New field 2 Type' }),
      'int',
    );
    // Who may change it is asked, not assumed (faz-20/03).
    const create = within(form).getByRole('button', { name: 'Create object' });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    const box = (name: string) => within(form).getByRole('checkbox', { name });
    await userEvent.click(box('May change it buyer'));
    expect((box('May read it buyer') as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(box('May read it approver'));
    await userEvent.click(create);
    const fields = await screen.findByRole('region', { name: 'Fields' });
    expect(within(fields).getByText('title', { selector: 'td' })).toBeTruthy();
    // One for its fields, one for its views.
    expect(screen.getAllByRole('link', { name: 'book' })).toHaveLength(2);
    expect(files['objects/book.yaml']).toMatch(
      /title:\s+type: text\s+required: true\s+page_count:\s+type: int\s+label: Page count/,
    );
    expect(files['objects/book.yaml']).toMatch(
      /permissions:\n +buyer: all\n +requester:\s+(\[ ?read ?\]|- read)\n/,
    );
  });
});
