// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgDb } from '../db/pg.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { createFileService, memoryStore } from '../files/index.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { DataError } from './errors.js';
import { exportRows } from './export.js';
import { formatImport, importRows, parseCsv } from './import.js';
import { parseQuery } from './query.js';
import { createRecordService, type Ctx } from './records.js';
import { searchApp } from './search.js';
import { uuidv7 } from './uuid.js';

const spec = (tags: string): SpecModel => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: ms\nroles: [clerk, boss]\n' },
    {
      path: 'objects/note.yaml',
      text: `object: note
title_field: title
search: [title, tags]
fields:
  title: {type: text, required: true}
  tags: ${tags}
  lines: {type: table, fields: {kinds: {type: multiselect, options: [a, b]}}}
  files: {type: attachment, multiple: true}
permissions:
  clerk: {ops: [read, create], where: "${tags.includes('multi') ? 'tags[has]=red' : 'title[ne]=x'}"}
  boss: all
`,
    },
  ]);
  if (!r.model) throw new Error(r.diagnostics.map((d) => `${d.code} ${d.message}`).join('\n'));
  return r.model;
};
const MULTI =
  '{type: multiselect, options: [{value: red, label: Rot}, {value: blue, label: Blau}, deep green]}';

// The nightly runs this on PostgreSQL too: its driver writes a JS array in its own way.
const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];

describe('multiselect (D-217)', () => {
  let db: Db;
  let done: () => Promise<void>;
  const model = spec(MULTI);
  const tenantId = uuidv7();
  const boss: Ctx = { tenantId, userId: uuidv7(), roles: ['boss'] };
  const clerk: Ctx = { tenantId, userId: uuidv7(), roles: ['clerk'] };
  const svc = () => createRecordService(db, model);
  const list = async (query: string, ctx = boss) => {
    const q = parseQuery(model.objects[0]!, new URLSearchParams(query));
    if (Array.isArray(q)) throw new Error(q.map((i) => i.code).join(' '));
    return (await svc().list(ctx, 'note', q)).rows;
  };
  const titles = async (query: string, ctx = boss) =>
    (await list(query, ctx))
      .map((r) => r['title'])
      .sort()
      .join(' ');

  beforeAll(async () => {
    if (PG_URL) {
      const name = `specdesk_multi_${Date.now()}`;
      const root = createPgDb(PG_URL);
      await root.exec(`CREATE DATABASE ${name}`);
      db = createPgDb(PG_URL.replace(/\/[^/]*$/, `/${name}`));
      done = async () => {
        await db.close();
        await root.exec(`DROP DATABASE ${name}`);
        await root.close();
      };
    } else {
      db = await testDb();
      done = () => db.close();
    }
    // Starts as text with commas, as such lists were written before.
    const before = spec('text');
    await applyMigration(db, toPhysical(before));
    const old = createRecordService(db, before);
    await old.insert(boss, 'note', { title: 'both', tags: 'blue, red ,red' });
    await old.insert(boss, 'note', { title: 'none', tags: ' ' });
    await old.insert(boss, 'note', { title: 'empty' });
    await applyMigration(db, toPhysical(model));
  });
  afterAll(() => done());

  it('turns text with commas into a list', async () => {
    const rows = await list('');
    expect(Object.fromEntries(rows.map((r) => [r['title'], r['tags']]))).toEqual({
      both: ['red', 'blue'],
      none: null,
      empty: null,
    });
  });

  it('writes values once and in the order of the options; none is empty', async () => {
    const d = await svc().insert(boss, 'note', {
      title: 'new',
      tags: ['deep green', 'red', 'red'],
      lines: [{ kinds: ['b', 'a'] }, { kinds: [] }],
    });
    expect(d['tags']).toEqual(['red', 'deep green']);
    const got = (await svc().get(boss, 'note', d.id))!;
    expect(got['tags']).toEqual(['red', 'deep green']);
    expect((got['lines'] as { kinds: unknown }[]).map((l) => l.kinds)).toEqual([['a', 'b'], null]);
    const e = await svc().update(boss, 'note', d.id, { version: d.version, tags: [] });
    expect(e['tags']).toBeNull();
    await svc().update(boss, 'note', d.id, { version: e.version, tags: ['deep green'] });
    await expect(svc().insert(boss, 'note', { title: 'x', tags: ['pink'] })).rejects.toThrow(
      'pink',
    );
    await expect(svc().insert(boss, 'note', { title: 'x', tags: 3 })).rejects.toThrow('tags');
  });

  it('filters by any of the values, in lists, search and row rules', async () => {
    expect(await titles('tags[has]=red')).toBe('both');
    expect(await titles('tags[has]=red,deep green')).toBe('both new');
    expect(await titles('tags[null]=true')).toBe('empty none');
    expect(await titles('', clerk)).toBe('both');
    const hits = await searchApp(svc(), model, boss, 'blue');
    expect(hits).toEqual([expect.objectContaining({ object: 'note', total: 1 })]);
    await expect(list('tags=red')).rejects.toThrow('QL003');
    await expect(list('tags[has]=pink')).rejects.toThrow('QL004');
    await expect(list('sort=tags')).rejects.toThrow('QL003');
    await expect(svc().insert(clerk, 'note', { title: 'x', tags: ['blue'] })).rejects.toThrow();
  });

  it('exports as text and reads values or labels', async () => {
    let out = '';
    const opts = { format: 'csv' as const, columns: ['title', 'tags'] };
    for await (const x of exportRows(svc(), model, boss, 'note', {}, opts)) out += x;
    expect(out).toContain('both,"red, blue"');
    const load = async (text: string) => {
      const rows = parseCsv(text);
      if (rows instanceof DataError) throw rows;
      const service = (tx: Db) => createRecordService(tx, model);
      return formatImport(await importRows(db, model, service, boss, 'note', rows));
    };
    expect(await load('title,tags\ncsv,"Blau, red"\n')).toBe('ok: 1 row(s), 1 inserted, 0 updated');
    expect((await list('title=csv'))[0]!['tags']).toEqual(['red', 'blue']);
    expect(await load('title,tags\nbad,"red, pink"\n')).toContain("'pink' is not an option");
  });

  it('keeps several files as a list', async () => {
    const files = createFileService(model, svc(), memoryStore());
    const { id } = await svc().insert(boss, 'note', { title: 'files' });
    for (const name of ['a.txt', 'b.txt'])
      await files.upload(boss, 'note', id, 'files', {
        name,
        type: 'text/plain',
        data: new Uint8Array([1]),
      });
    const d = await svc().get(boss, 'note', id);
    expect((d!['files'] as { name: string }[]).map((f) => f.name)).toEqual(['a.txt', 'b.txt']);
  });

  it('goes back to text with commas', async () => {
    const back = spec('text');
    await applyMigration(db, toPhysical(back), { allowDestructive: true });
    const r = await createRecordService(db, back).list(boss, 'note', { filter: { title: 'both' } });
    expect(r.rows[0]!['tags']).toBe('red, blue');
  });
});
