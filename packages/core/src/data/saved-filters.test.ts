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
  book: { type: link, to: book }
permissions:
  editor: all
  viewer: [read]
`,
  },
  {
    path: 'objects/book.yaml',
    text: `object: book
fields:
  name: text
  cost: { type: int, read: [editor] }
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

  it('keeps columns, widths and density of a view (faz-16/03a)', async () => {
    const v = await sf.create(ann, {
      object: 'note',
      name: 'Board',
      query: 'sort=title',
      columns: ['title', { field: 'state', width: 120 }, 'created_at'],
      density: 'compact',
    });
    expect(v).toMatchObject({
      columns: [{ field: 'title' }, { field: 'state', width: 120 }, { field: 'created_at' }],
      density: 'compact',
      default: false,
    });
    const back = (await sf.list(ann, 'note')).find((f) => f.id === v.id)!;
    expect(back.columns).toEqual(v.columns);
    const cleared = await sf.update(ann, v.id, { columns: null, density: null });
    expect(cleared.columns).toBeUndefined();
    expect(cleared.density).toBeUndefined();
    for (const columns of [[], ['nope'], ['title', 'title'], [{ field: 'title', width: 5 }]])
      expect(await code(sf.update(ann, v.id, { columns: columns as never }))).toBe('PL008');
    expect(await code(sf.update(ann, v.id, { density: 'tight' as never }))).toBe('PL008');
  });

  it('keeps one default per user and object, shared ones included', async () => {
    const team = await sf.create(ann, { object: 'note', name: 'Team', query: '', shared: true });
    const own = await sf.create(ben, { object: 'note', name: 'Mine', query: 'state=done' });
    expect((await sf.setDefault(ben, team.id)).default).toBe(true);
    await sf.setDefault(ben, own.id);
    const ofBen = await sf.list(ben, 'note');
    expect(ofBen.filter((f) => f.default).map((f) => f.name)).toEqual(['Mine']);
    expect((await sf.list(ann, 'note')).some((f) => f.default)).toBe(false);
    await sf.clearDefault(ben, 'note');
    expect((await sf.list(ben, 'note')).some((f) => f.default)).toBe(false);
    expect(await code(sf.setDefault(other, team.id))).toBe('PL006');
    await sf.setDefault(ben, team.id);
    await sf.remove(ann, team.id); // deleting a view drops it as anyone's default
    expect((await sf.list(ben, 'note')).some((f) => f.default)).toBe(false);
  });

  it('keeps columns over links, as far as the reader may read them (faz-29/03b)', async () => {
    const v = await sf.create(ann, {
      object: 'note',
      name: 'Far',
      query: '',
      shared: true,
      columns: ['title', 'book.name', 'book.cost'],
    });
    expect(v.columns!.map((c) => c.field)).toEqual(['title', 'book.name', 'book.cost']);
    const seen = (await sf.list(ben, 'note')).find((x) => x.name === 'Far')!;
    expect(seen.columns!.map((c) => c.field)).toEqual(['title', 'book.name']);
    expect(seen.dropped).toBeUndefined();
    for (const columns of [['book.nope'], ['title.name']])
      expect(await code(sf.update(ann, v.id, { columns }))).toBe('PL008');
    await sf.remove(ann, v.id);
  });

  it('drops columns the spec no longer has and says which', async () => {
    const v = await sf.create(ann, {
      object: 'note',
      name: 'Old',
      query: '',
      columns: ['state', 'title'],
    });
    const changed = loadSpec([
      { path: 'app.yaml', text: 'app: sf\nroles: [editor, viewer, nobody]\n' },
      {
        path: 'objects/note.yaml',
        text: 'object: note\nfields:\n  title: text\npermissions:\n  editor: all\n',
      },
    ]).model!;
    const later = (await createSavedFilters(db, changed).list(ann, 'note')).find(
      (f) => f.id === v.id,
    )!;
    expect(later).toMatchObject({ columns: [{ field: 'title' }], dropped: ['state'] });
  });
});
