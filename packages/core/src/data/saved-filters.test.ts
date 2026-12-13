// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { ensurePlatformSchema } from '../platform/schema.js';
import { PlatformError, createPlatform } from '../platform/service.js';
import { DataError } from './errors.js';
import type { Ctx } from './records.js';
import { createSavedFilters, type SavedFilters } from './saved-filters.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: sf\nroles: [editor, viewer, nobody]\n' },
  {
    path: 'objects/note.yaml',
    text: `object: note
fields:
  title: text
  state: { type: select, options: [open, done] }
permissions:
  editor: all
  viewer: [read]
`,
  },
]).model!;

let db: Db;
let sf: SavedFilters;
let ann: Ctx;
let ben: Ctx;
let other: Ctx;

beforeAll(async () => {
  db = await testDb();
  await ensurePlatformSchema(db);
  const pf = createPlatform(db);
  const t1 = await pf.createTenant('One');
  const t2 = await pf.createTenant('Two');
  const a = await pf.createUser({ email: 'ann@x.test' });
  const b = await pf.createUser({ email: 'ben@x.test' });
  ann = { tenantId: t1.id, userId: a.id, roles: ['editor'] };
  ben = { tenantId: t1.id, userId: b.id, roles: ['viewer'] };
  other = { tenantId: t2.id, userId: a.id, roles: ['editor'] };
  sf = createSavedFilters(db, model);
});
afterAll(() => db.close());

const code = async (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e: unknown) => (e instanceof PlatformError || e instanceof DataError ? e.code : String(e)),
  );

describe('saved filters', () => {
  it('keeps own filters private and shares shared ones within the tenant', async () => {
    const mine = await sf.create(ann, {
      object: 'note',
      name: 'Open',
      query: 'state=open&offset=50',
    });
    expect(mine).toMatchObject({ name: 'Open', query: 'state=open', shared: false, mine: true });
    await sf.create(ann, { object: 'note', name: 'Team', query: 'sort=-title', shared: true });
    expect((await sf.list(ann, 'note')).map((f) => f.name)).toEqual(['Open', 'Team']);
    expect(await sf.list(ben, 'note')).toEqual([
      expect.objectContaining({ name: 'Team', mine: false }),
    ]);
    expect(await sf.list(other, 'note')).toEqual([]);
  });

  it('checks names, queries, sharing and read permission', async () => {
    expect(await code(sf.create(ann, { object: 'note', name: 'open', query: '' }))).toBe('PL002');
    expect(await code(sf.create(ann, { object: 'note', name: ' ', query: '' }))).toBe('PL008');
    expect(await code(sf.create(ann, { object: 'note', name: 'x', query: 'nope=1' }))).toBe(
      'PL008',
    );
    expect(await code(sf.create(ann, { object: 'ghost', name: 'x', query: '' }))).toBe('PL008');
    expect(await code(sf.create(ben, { object: 'note', name: 'x', query: '', shared: true }))).toBe(
      'PL007',
    );
    expect(await code(sf.list({ ...ben, roles: ['nobody'] }, 'note'))).toBe('PE001');
  });

  it('changes and deletes only own filters', async () => {
    const [open, team] = await sf.list(ann, 'note');
    expect(await code(sf.update(ben, team!.id, { name: 'Mine now' }))).toBe('PL006');
    expect(await code(sf.remove(ben, team!.id))).toBe('PL006');
    expect(await code(sf.remove(other, open!.id))).toBe('PL006');
    expect(await sf.update(ann, open!.id, { name: 'Open notes', shared: true })).toMatchObject({
      name: 'Open notes',
      query: 'state=open',
      shared: true,
    });
    await sf.remove(ann, team!.id);
    expect((await sf.list(ben, 'note')).map((f) => f.name)).toEqual(['Open notes']);
    expect(await code(sf.remove(ann, 'not-a-uuid'))).toBe('PL006');
  });
});
