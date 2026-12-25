// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpec, loadSpecDir, type ObjectDef } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { countOf, renderName } from './naming.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { uuidv7 } from './uuid.js';
import { ValidationError } from './validate.js';

const obj = (naming: string): ObjectDef =>
  loadSpec([
    { path: 'app.yaml', text: 'app: t\n' },
    { path: 'objects/doc.yaml', text: `object: doc\nnaming: "${naming}"\nfields:\n  code: text\n` },
  ]).model!.objects[0]!;

const NOW = new Date('2026-03-04T23:30:00Z');

describe('renderName', () => {
  it('fills dates (UTC), fields and a padded counter keyed by the rest', async () => {
    const keys: string[] = [];
    const next = (k: string) => {
      keys.push(k);
      return Promise.resolve(7);
    };
    expect(
      await renderName(
        obj('D-{YY}{MM}{DD}-{code}-{###}'),
        'D-{YY}{MM}{DD}-{code}-{###}',
        { code: 'X' },
        NOW,
        next,
      ),
    ).toBe('D-260304-X-007');
    expect(keys).toEqual(['doc:D-260304-X-{###}']);
    expect(await renderName(obj('{code}'), '{code}', { code: 'Y' }, NOW, next)).toBe('Y');
    expect(keys).toHaveLength(1); // no counter, no counter call
    expect(await renderName(obj('N{#}'), 'N{#}', {}, NOW, () => Promise.resolve(1234))).toBe(
      'N1234',
    );
  });

  it('requires the fields it uses', async () => {
    const err = await renderName(obj('{code}'), '{code}', {}, NOW, () => Promise.resolve(1)).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).message).toBe(
      "doc.code DV001 'code' is required to name the record ({code})",
    );
  });
});

describe('naming in the record service', () => {
  let db: Db;
  let svc: RecordService;
  const A: Ctx = { tenantId: uuidv7() };
  const B: Ctx = { tenantId: uuidv7() };

  /** One request line with a fresh item (purchase requests need at least one row). */
  const lines = async (ctx: Ctx) => {
    const i = await svc.insert(ctx, 'item', {
      item_code: uuidv7(),
      item_name: 'Bolt',
      unit: 'pcs',
    });
    return [{ item: i.id, qty: 1 }];
  };
  const request = async (ctx: Ctx, input: Record<string, unknown> = {}, now?: Date) =>
    svc.insert(
      ctx,
      'purchase_request',
      { subject: 's', lines: await lines(ctx), ...input },
      now ? { now } : {},
    );

  beforeAll(async () => {
    const r = await loadSpecDir(
      fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)),
    );
    db = await testDb();
    await applyMigration(db, toPhysical(r.model!));
    svc = createRecordService(db, r.model!);
  });
  afterAll(() => db.close());

  it('numbers records per tenant and pattern', async () => {
    expect((await svc.insert(A, 'supplier', { supplier_name: 'Acme' })).record_name).toBe(
      'SUP-00001',
    );
    const year = new Date().getUTCFullYear();
    const names = [];
    for (const ctx of [A, A, B]) names.push((await request(ctx)).record_name);
    expect(names).toEqual([`PR-${year}-00001`, `PR-${year}-00002`, `PR-${year}-00001`]);
    expect((await request(A, {}, new Date('2030-01-01T00:00:00Z'))).record_name).toBe(
      'PR-2030-00001',
    );
  });

  it('uses the id when the object has no naming', async () => {
    const item = await svc.insert(A, 'item', { item_code: 'I1', item_name: 'Bolt', unit: 'pcs' });
    expect(item.record_name).toBe(item.id);
  });

  it('gives distinct numbers to concurrent inserts', async () => {
    const T: Ctx = { tenantId: uuidv7() };
    const l = await lines(T);
    const names = await Promise.all(
      Array.from({ length: 20 }, () =>
        svc.insert(T, 'purchase_request', { subject: 'p', lines: l }).then((d) => d.record_name),
      ),
    );
    expect(new Set(names).size).toBe(20);
  });

  it('rolls the counter back when the insert fails after numbering', async () => {
    const T: Ctx = { tenantId: uuidv7() };
    const l = await lines(T);
    // The unknown child field is rejected while writing rows, after the number was taken.
    await expect(
      svc.insert(T, 'purchase_request', { subject: 'x', lines: [{ ...l[0], bogus: 1 }] }),
    ).rejects.toThrow(/DA002/);
    const ok = await svc.insert(T, 'purchase_request', { subject: 'ok', lines: l });
    expect(ok.record_name).toMatch(/-00001$/);
  });
});

describe('countOf', () => {
  it.each([
    ['PO-{YYYY}-{####}', 'PO-2026-0007', 'x:PO-2026-{####}', 7],
    ['PO-{YYYY}-{####}', 'PO-2026-12345', 'x:PO-2026-{####}', 12345],
    ['{##}/{dept}.', '03/R&D (a).', 'x:{##}/R&D (a).', 3],
    ['{city}-{###}-{MM}', 'New-York-012-05', 'x:New-York-{###}-05', 12],
  ])('%s made %s', async (naming, name, key, value) => {
    expect(countOf({ name: 'x', naming }, name)).toEqual({ key, value });
  });

  it('knows nothing of other names', () => {
    // A corrected record and one from before the pattern changed.
    for (const name of ['PO-2026-0007-1', 'P-1', ''])
      expect(countOf({ name: 'x', naming: 'PO-{YYYY}-{####}' }, name)).toBeUndefined();
    expect(countOf({ name: 'x', naming: '{name}' }, 'A1')).toBeUndefined();
    expect(countOf({ name: 'x' }, 'A1')).toBeUndefined();
  });
});
