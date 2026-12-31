// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { copyValues, loadSpecDir, modelFor, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SourceError } from '../model/source.js';
import { defaultColumns, navigation } from '../model/views.js';
import { formView, loadFormView } from '../model/form-view.js';
import { loadListView } from '../model/list-view.js';
import { loadDeleted } from '../model/trash.js';
import { renderDeleted } from '../text/render.js';
import { createRecordSource } from './record-source.js';

let db: Db;
let model: SpecModel;
let buyer: Ctx;
let requester: Ctx;
let po: { id: string };
let pr: { id: string };

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  const b = await pf.createUser({ email: 'bob@acme.test', full_name: 'Bob Buyer' });
  const r = await pf.createUser({ email: 'rita@acme.test' });
  await pf.addMember(t.id, b.id, ['buyer']);
  await pf.addMember(t.id, r.id, ['requester']);
  buyer = { tenantId: t.id, userId: b.id, roles: ['buyer'] };
  requester = { tenantId: t.id, userId: r.id, roles: ['requester'] };
  const svc = createRecordService(db, model);
  const sup = await svc.insert(buyer, 'supplier', { supplier_name: 'Bolt & Co' });
  const item = await svc.insert(buyer, 'item', { item_code: 'B-10', item_name: 'Bolt M10' });
  pr = await svc.insert(requester, 'purchase_request', {
    subject: 'Bolts',
    lines: [{ item: item.id, qty: '100' }],
  });
  po = await svc.insert(buyer, 'purchase_order', {
    supplier: sup.id,
    order_date: '2027-01-15',
    lines: [{ item: item.id, qty: '100', price: '0.25' }],
  });
});
afterAll(() => db.close());

describe('view models over the record source', () => {
  it('shows deleted records in words, with who and what they link to (faz-21/02b)', async () => {
    const src = createRecordSource(db, model, buyer);
    const by = (await src.list('supplier')).rows[0]!.id;
    const { id } = await src.insert('item', {
      item_code: 'X-1',
      item_name: 'Gone',
      default_supplier: by,
    });
    await src.remove('item', id);
    const load = (s: typeof src, lang: 'en' | 'tr') =>
      loadDeleted(s, model, 'item', '', { lang, roles: ['buyer'] });
    const text = renderDeleted(await load(src, 'en'));
    expect(text).toMatch(
      /^\[deleted\] Deleted: Item · 1\n.*\n {2}Gone · Code: X-1 · Unit: Pieces · Default supplier: Bolt & Co · Deleted by Bob Buyer, /,
    );
    await expect(load(createRecordSource(db, model, requester), 'en')).rejects.toThrow(/PE001/);
    expect((await src.restore!('item', id))['item_code']).toBe('X-1');
    expect((await load(src, 'tr')).rows).toEqual([]);
    await src.remove('item', id);
  });

  it('builds navigation and default columns from the spec', () => {
    expect(navigation(model, { lang: 'tr', roles: ['requester'] }).map((n) => n.label)).toEqual([
      'Kişi',
      'Malzeme',
      'Satınalma Siparişi',
      'Satınalma Talebi',
      'Tedarikçi',
    ]);
    const def = model.objects.find((o) => o.name === 'purchase_order')!;
    expect(defaultColumns(def)).toEqual([
      'record_name',
      'supplier',
      'request',
      'order_date',
      'delivery_date',
      'status',
      'subtotal',
    ]);
  });

  it('lists with formatted values and link titles', async () => {
    const src = createRecordSource(db, model, buyer);
    const vm = await loadListView(src, model, 'purchase_order', 'sort=-order_date', {
      lang: 'en',
      roles: buyer.roles!,
    });
    expect(vm).toMatchObject({
      title: 'Purchase Order',
      total: 1,
      sort: ['-order_date'],
      canCreate: true,
    });
    expect(vm.columns.map((c) => c.label)).toEqual([
      'Number',
      'Supplier',
      'Order date',
      'Delivery date',
      'Status',
      'Total',
    ]);
    const cells = vm.rows[0]!.cells;
    expect(cells.map((c) => c.text)).toEqual([
      expect.stringMatching(/^PO-\d{4}-00001$/),
      'Bolt & Co',
      'Jan 15, 2027',
      '',
      'Draft',
      '€30.00',
    ]);
    expect(cells[1]!.href).toMatch(/^\/supplier\//);
    const requesterView = await loadListView(
      createRecordSource(db, model, requester),
      model,
      'purchase_order',
      '',
      {
        lang: 'en',
        roles: requester.roles!,
      },
    );
    expect(requesterView.canCreate).toBe(false);
  });

  it('reports query errors like the API', async () => {
    const src = createRecordSource(db, model, buyer);
    const e = await src.list('purchase_order', 'statu=draft').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(SourceError);
    expect((e as SourceError).status).toBe(422);
    expect((e as SourceError).lines()).toEqual(["statu QL001 unknown field 'statu'"]);
  });

  it('builds a form with child rows, permissions and errors', async () => {
    const src = createRecordSource(db, model, requester);
    const vm = (await loadFormView(src, model, 'purchase_request', pr.id, {
      lang: 'en',
      roles: requester.roles!,
      userId: requester.userId!,
    }))!;
    expect(vm).toMatchObject({
      mode: 'edit',
      title: 'Bolts',
      version: 1,
      canSave: true,
      canDelete: false,
    });
    const lines = vm.fields.find((f) => f.name === 'lines')!;
    expect(lines.table!.columns.map((c) => c.field)).toEqual([
      'item',
      'qty',
      'estimated_price',
      'note',
    ]);
    expect(lines.table!.rows[0]!.cells.map((c) => c.text)).toEqual(['Bolt M10', '100', '', '']);
    expect(vm.fields.find((f) => f.name === 'status')).toMatchObject({
      readonly: true,
      text: 'Draft',
    });

    const other: Ctx = {
      tenantId: requester.tenantId,
      userId: buyer.userId!,
      roles: ['requester'],
    };
    const doc = await createRecordSource(db, model, buyer).get('purchase_request', pr.id);
    const notMine = formView(model, 'purchase_request', doc, {
      lang: 'en',
      roles: other.roles!,
      userId: other.userId!,
    });
    expect(notMine.canSave).toBe(false);
    expect(notMine.fields.every((f) => f.readonly)).toBe(true);

    const create = formView(
      model,
      'purchase_request',
      undefined,
      { lang: 'tr', roles: ['requester'] },
      {
        values: { subject: '' },
        issues: [
          { target: 'purchase_request.subject', code: 'DV001', message: "'subject' is required" },
          {
            target: 'purchase_request.lines',
            code: 'DV011',
            message: "'lines' needs at least one row",
          },
          { target: 'purchase_request', code: 'PE001', message: 'x' },
        ],
      },
    );
    expect(create).toMatchObject({ mode: 'create', title: 'Yeni Satınalma Talebi', canSave: true });
    expect(create.fields.find((f) => f.name === 'subject')!.error).toBe(
      "DV001 'subject' is required",
    );
    expect(create.errors).toEqual(['purchase_request PE001 x']);
  });

  it('starts a copy with what a person could have typed (D-223)', async () => {
    const svc = createRecordService(db, model);
    const sent = await svc.transition(buyer, 'purchase_order', po.id, 'submit', 1);
    expect(sent['status']).toBe('pending_approval');
    const src = createRecordSource(db, model, buyer);
    const o = { lang: 'en' as const, roles: ['buyer'], userId: buyer.userId! };
    const vm = (await loadFormView(src, model, 'purchase_order', undefined, o, { copy: po.id }))!;
    const value = (n: string) => vm.fields.find((f) => f.name === n)!.value;
    expect(vm.mode).toBe('create');
    expect(vm.copyOf).toMatchObject({ href: `/purchase_order/${po.id}`, left: [] });
    expect(value('status')).toBe('draft');
    expect(value('order_date')).toBe(new Date().toISOString().slice(0, 10));
    expect(value('supplier')).toBe(sent['supplier']);
    const [line] = value('lines') as Record<string, unknown>[];
    const of = (n: string) => Number(line![n]);
    expect([of('qty'), of('price'), of('amount')]).toEqual([100, 0.25, 25]);
    expect(line).not.toHaveProperty('id');
    // What the form sends is what the server takes.
    const rows = [{ item: line!['item'], qty: line!['qty'], price: line!['price'] }];
    const input = { supplier: value('supplier'), order_date: value('order_date'), lines: rows };
    const copy = await svc.insert(buyer, 'purchase_order', input);
    expect(copy).toMatchObject({ status: 'draft', grand_total: sent['grand_total'] });
    expect(copy.record_name).not.toBe(sent.record_name);

    // Field rules: what a role may not read or write is not handed on either.
    const def = model.objects.find((x) => x.name === 'purchase_order')!;
    const doc = { notes: 'secret', delivery_date: '2027-02-01' };
    const ruled: SpecModel = {
      ...model,
      objects: model.objects.map((x) =>
        x === def
          ? {
              ...x,
              fields: x.fields.map((f) =>
                f.name === 'notes'
                  ? { ...f, read: ['approver'] }
                  : f.name === 'delivery_date'
                    ? { ...f, write: ['approver'] }
                    : f,
              ),
            }
          : x,
      ),
    };
    const as = (role: string) =>
      copyValues(
        modelFor(ruled, [role]).objects.find((x) => x.name === 'purchase_order')!,
        doc,
      );
    expect(as('buyer')).toEqual({ values: {}, left: [] });
    expect(as('approver').values).toEqual(doc);
  });

  it('names what a copy leaves out, and copies only what the user sees', async () => {
    const svc = createRecordService(db, model);
    const item = (await svc.list(buyer, 'item', {})).rows[0]!;
    const src = createRecordSource(db, model, buyer);
    const vm = (await loadFormView(
      src,
      model,
      'item',
      undefined,
      { lang: 'en', roles: ['buyer'] },
      { copy: item.id },
    ))!;
    expect(vm.copyOf!.left).toContain('Code');
    const hidden = createRecordSource(db, model, { ...requester, userId: buyer.userId! });
    const none = await loadFormView(
      hidden,
      model,
      'purchase_request',
      undefined,
      { lang: 'en' },
      { copy: pr.id },
    );
    expect(none).toBeUndefined();
  });

  it('returns no form for records the user cannot see', async () => {
    const other = await loadFormView(
      createRecordSource(db, model, { ...requester, userId: buyer.userId! }),
      model,
      'purchase_request',
      pr.id,
      { lang: 'en' },
    );
    expect(other).toBeUndefined();
    expect(po.id).toBeTruthy();
  });
});
