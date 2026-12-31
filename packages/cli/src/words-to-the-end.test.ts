// SPDX-License-Identifier: AGPL-3.0-or-later
/** The last places that spoke in the words of the program (faz-40/04). */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyMigration,
  createPgliteDb,
  createPlatform,
  createRecordService,
  toPhysical,
  type Ctx,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpecDir } from '@specdesk/spec';
import { beforeAll, expect, it } from 'vitest';
import { adminCommand } from './admin.js';
import { run } from './index.js';
import { issueWords } from './notice-words.js';

const root = mkdtempSync(join(tmpdir(), 'sd-words-'));
const dir = join(root, 'app');
const at = ['--pglite', join(root, 'pg')];
const by = ['--user', 'ann@x.test', ...at];
const file = join(root, 'books.csv');
let tenant = '';
let ctx: Ctx;

const write = (kinds: string) => {
  mkdirSync(join(dir, 'objects'), { recursive: true });
  writeFileSync(
    join(dir, 'app.yaml'),
    'app: shelf\nroles: [front_desk]\nlanguages: [en, tr]\nrole_labels: { front_desk: { en: Front desk, tr: Banko } }\n',
  );
  writeFileSync(
    join(dir, 'objects/book.yaml'),
    `object: book
label: { en: Book, tr: Kitap }
title_field: title
fields:
  title: { type: text, required: true, label: { en: Title, tr: Başlık } }
  pages: { type: int, min: 1, label: { en: Pages, tr: Sayfa } }
  kinds: { type: multiselect, options: [${kinds}] }
permissions: { front_desk: all }
`,
  );
  writeFileSync(
    join(dir, 'objects/copy.yaml'),
    `object: copy
fields:
  book: { type: link, to: book }
  kinds: { type: multiselect, options: [${kinds}], fetch: book.kinds, live: true }
permissions: { front_desk: all }
`,
  );
};
const look = async <T>(fn: (s: ReturnType<typeof createRecordService>) => Promise<T>) => {
  const { model, diagnostics } = await loadSpecDir(dir);
  expect(diagnostics).toEqual([]);
  const db = await createPgliteDb(at[1]);
  try {
    return await fn(createRecordService(db, model!));
  } finally {
    await db.close();
  }
};

beforeAll(async () => {
  write('novel, poem, essay');
  const db = await createPgliteDb(at[1]);
  await applyMigration(db, toPhysical((await loadSpecDir(dir)).model!));
  const pf = createPlatform(db);
  tenant = (await pf.createTenant('T')).id;
  const ann = await pf.createUser({ email: 'ann@x.test', lang: 'tr' });
  await pf.addMember(tenant, ann.id, ['front_desk', 'admin']);
  ctx = { tenantId: tenant, userId: ann.id, roles: ['front_desk'] };
  await db.close();
  writeFileSync(file, 'title,pages\nOne,0\n,5\n');
}, 60_000);

it('reads an import with mistakes in the language of the person', async () => {
  const r = await run(['data', 'import', dir, 'book', file, ...by]);
  expect(r.code).toBe(1);
  const lines = r.stdout.split('\n');
  expect(lines.slice(0, 3)).toEqual([
    'books.csv:2 Sayfa: En az 1 olmalı.',
    'books.csv:3 Başlık: Lütfen doldurun.',
    '2 sorun; hiçbir şey yazılmayacak',
  ]);
  // What programs read follows as it was.
  expect(lines[3]).toMatch(/^books\.csv:2 pages DV004 /);
  expect(lines.at(-1)).toBe('2 problem(s) in 2 row(s); nothing written');
}, 60_000);

it('lets nothing of a file or a value move the terminal', async () => {
  const bad = join(root, 'bad.csv');
  writeFileSync(bad, 'title,pages\nOne,\u001b[31mred\n');
  const r = await run(['data', 'import', dir, 'book', bad, ...by]);
  expect(r.code).toBe(1);
  expect(r.stdout).toMatch(/red/);
  const one = await run([
    ...['data', 'insert', dir, 'book', '--values'],
    '{"title":"x","pages":"\\u001b[31mred"}',
    ...by,
  ]);
  for (const text of [r.stdout, one.stderr]) expect(text).not.toMatch(/[^\P{Cc}\n]/u);
}, 60_000);

it('says the words for people first when a record is refused', async () => {
  const r = await run(['data', 'insert', dir, 'book', '--values', '{"pages":0}', ...by]);
  expect(r.stderr.split('\n').slice(0, 3)).toEqual([
    'Başlık: Lütfen doldurun.',
    'Sayfa: En az 1 olmalı.',
    expect.stringMatching(/^book\.title DV001 /),
  ]);
}, 60_000);

it('gives the lines of an import and of its undo a text in the API', async () => {
  const { model } = await loadSpecDir(dir);
  const db = await createPgliteDb();
  await applyMigration(db, toPhysical(model!));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const u = await pf.createUser({ email: 'bo@x.test' });
  await pf.addMember(t.id, u.id, ['front_desk']);
  const token = (await pf.issueToken(t.id, u.id, { kind: 'api_key' })).token;
  const app = await createServer({ db, model: model!, issueWords: issueWords(model!) });
  const send = async (url: string, payload: string) =>
    (
      await app.inject({
        method: 'POST',
        url: `/api/v1/book/${url}`,
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'text/csv',
          'accept-language': 'tr',
        },
        payload,
      })
    ).json<{ data: Record<string, unknown> & { id: string } }>().data;
  try {
    expect((await send('_import', 'title,pages\nOne,0\n'))['issues']).toEqual([
      expect.objectContaining({ line: 2, target: 'pages', code: 'DV004', text: 'En az 1 olmalı.' }),
    ]);
    const done = await send('_import', 'title,pages\nOne,1\n');
    const [book] = (await createRecordService(db, model!).list({ tenantId: t.id }, 'book')).rows;
    await createRecordService(db, model!).update({ tenantId: t.id }, 'book', book!.id, {
      pages: 9,
      version: book!.version,
    });
    const undo = await app.inject({
      method: 'POST',
      url: `/api/v1/book/_imports/${done.id}/_undo`,
      headers: { authorization: `Bearer ${token}`, 'accept-language': 'tr' },
    });
    const [p] = undo.json<{ data: { problems: { code: string; text: string }[] } }>().data.problems;
    expect(p!.code).toBe('DA021');
    expect(p!.text).toMatch(/değiş/);
  } finally {
    await app.close();
    await db.close();
  }
}, 60_000);

it('calls roles and objects by their labels on the integrations screen', async () => {
  const add = await adminCommand(
    ['integration', 'add', tenant, 'till', '--roles', 'front_desk', '--read', 'book', ...at],
    {},
  );
  expect(add.code).toBe(0);
  const r = await run(['render', '--text', dir, '/admin/integrations', '--lang', 'tr', ...by]);
  expect(r.stdout).toMatch(/till\s*\| Banko\s*\| .*: Kitap/);
  expect(r.stdout).not.toMatch(/front_desk/);
}, 60_000);

it('moves an option of a multiselect with the migration', async () => {
  await look(async (s) => {
    for (const [title, kinds] of [
      ['A', ['poem']],
      ['B', ['novel', 'poem']],
      ['C', ['poem', 'essay']],
      ['D', ['novel']],
      ['E', null],
    ] as const) {
      const book = await s.insert(ctx, 'book', { title, kinds });
      await s.insert(ctx, 'copy', { book: book.id });
    }
  });
  write('essay, novel');
  const refused = await run(['db', 'apply', dir, ...at]);
  expect(refused.code).toBe(1);
  expect(refused.stdout).toMatch(
    /^book\.kinds MG014 3 records have 'poem', which is no option any more\n {2}hint: .*--move/,
  );
  const move = ['--move', 'book.kinds:poem=novel', '--fill', 'book.kinds=essay', ...by];
  const tried = await run(['db', 'plan', dir, ...move]);
  expect(tried.stdout).toMatch(/book\.kinds: 3 records 'poem' -> 'novel'/);
  const done = await run(['db', 'apply', dir, ...move]);
  expect(done.stderr + done.stdout).toMatch(/book\.kinds: 1 record empty -> 'essay'/);
  await look(async (s) => {
    const { rows } = await s.list(ctx, 'book', { sort: [{ field: 'title', dir: 'asc' }] } as never);
    const kinds = Object.fromEntries(rows.map((r) => [r['title'], r['kinds']]));
    // The others stay, each once and in the order of the options.
    expect(kinds).toEqual({
      A: ['novel'],
      B: ['novel'],
      C: ['essay', 'novel'],
      D: ['novel'],
      E: ['essay'],
    });
    const c = rows.find((r) => r['title'] === 'C')!;
    const history = await s.history(ctx, 'book', c.id);
    expect(history.map((h) => h.changes?.['kinds'])).toContainEqual([
      ['poem', 'essay'],
      ['essay', 'novel'],
    ]);
    const copies = await s.list(ctx, 'copy', {} as never);
    expect(copies.rows.map((r) => JSON.stringify(r['kinds'])).sort()).toEqual(
      Object.values(kinds)
        .map((k) => JSON.stringify(k))
        .sort(),
    );
  });
  const after = await run(['db', 'plan', dir, ...at]);
  expect(after.stdout).toMatch(/no changes/);
}, 60_000);

it('moves one alone, before the migration', async () => {
  write('essay, tale');
  const r = await run(['db', 'move', dir, 'book.kinds', 'novel=tale', ...by]);
  expect(r.stdout).toMatch(/^book\.kinds: 4 records 'novel' -> 'tale'/);
  expect((await run(['db', 'move', dir, 'book.kinds', 'essay=tale', ...by])).stdout).toMatch(
    /'essay' is still an option/,
  );
  const applied = await run(['db', 'apply', dir, ...at]);
  expect(applied.stdout).not.toMatch(/MG0/);
  expect(applied.code).toBe(0);
}, 60_000);
