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
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SourceError } from '../model/source.js';
import {
  defaultColumns,
  formView,
  loadFormView,
  loadListView,
  navigation,
} from '../model/views.js';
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
  it('builds navigation and default columns from the spec', () => {
    expect(navigation(model, { lang: 'tr', roles: ['requester'] }).map((n) => n.label)).toEqual([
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
      'Purchase request',
      'Order date',
      'Delivery date',
      'Status',
      'Subtotal',
    ]);
    const cells = vm.rows[0]!.cells;
    expect(cells.map((c) => c.text)).toEqual([
      expect.stringMatching(/^PO-\d{4}-00001$/),
      'Bolt & Co',
      '',
      'Jan 15, 2027',
      '',
      'Draft',
      '',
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
