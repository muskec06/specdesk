// SPDX-License-Identifier: AGPL-3.0-or-later
/** An import that leaves records alone, and what a hook changes out of the importer's sight (faz-37/07). */
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { testDb, type Db } from '../db/index.js';
import { applyMigration } from '../migrate/index.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/index.js';
import { formatImport, importFile } from './import.js';
import { createRecordService, type Ctx, type Doc } from './records.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: hooked\nroles: [chief, clerk]\n' },
  {
    path: 'objects/item.yaml',
    text: `object: item
fields:
  code: { type: text, unique: true }
  name: text
  seen: { type: int, read: [chief] }
  lines: { type: table, fields: { t: text } }
hooks: { before_save: bump }
permissions: { chief: all, clerk: [read, create, update] }
`,
  },
  { path: 'hooks/item.ts', text: 'export function bump() {}\n' },
]).model!;

let db: Db;
let chief: Ctx;
let change: (doc: Doc) => void = () => {};
const hooks = new Map([
  ['item', { before_save: [{ name: 'bump', fn: (_: unknown, doc: Doc) => change(doc) }] }],
]);
const service = (tx: Db) =>
  createRecordService(tx, model, { hooks } as Parameters<typeof createRecordService>[2]);
beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  chief = { tenantId: (await createPlatform(db).createTenant('T')).id, roles: ['chief'] };
  await service(db).insert(chief, 'item', { code: 'A', name: 'n' });
});
afterAll(() => db.close());

const send = async () => {
  const clerk = { ...chief, roles: ['clerk'] };
  const r = await importFile(db, model, service, clerk, 'item', 'code,name\nA,n\n', {
    key: 'code',
  });
  const [doc] = (await service(db).list(chief, 'item')).rows;
  return [formatImport(r), (await service(db).get(chief, 'item', doc!.id))!] as const;
};

it('leaves a record alone when nothing at all changes', async () => {
  const [said, doc] = await send();
  expect(said).toBe('ok: 1 row(s), nothing to change: the records are as the file says');
  expect(doc.version).toBe(1);
});

it('keeps what a hook changes in a field or a table the importer does not see', async () => {
  change = (doc) => void (doc['seen'] = 7);
  const [said, doc] = await send();
  expect(said).toBe('ok: 1 row(s), 0 inserted, 1 updated');
  expect(doc).toMatchObject({ version: 2, seen: 7 });
  change = (doc) => void (doc['lines'] = [{ t: 'x' }]);
  expect((await send())[1]).toMatchObject({ version: 3, lines: [{ t: 'x' }] });
});
