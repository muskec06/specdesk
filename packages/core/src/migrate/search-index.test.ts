// SPDX-License-Identifier: AGPL-3.0-or-later
/** The search index is only for speed: the same hits with it, without it, and while it changes. */
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { parseQuery } from '../data/query.js';
import { createRecordService, type Ctx } from '../data/records.js';
import { uuidv7 } from '../data/uuid.js';
import { createPgliteDb } from '../db/pglite.js';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { toPhysical } from '../schema/physical.js';
import { planSearchIndexes, searchIndexText } from './search-index.js';
import { applyMigration } from './store.js';

const spec = (fields: string, search: string): SpecModel =>
  loadSpec([
    { path: 'app.yaml', text: 'app: si\nroles: [r]\n' },
    {
      path: 'objects/firm.yaml',
      text: `object: firm\ntitle_field: name\nfields: { ${fields} }\nsearch: [${search}]\npermissions: { r: all }\n`,
    },
    {
      path: 'objects/tag.yaml',
      text: 'object: tag\nfields: { code: text }\npermissions: { r: all }\n',
    },
    {
      path: 'objects/num.yaml',
      text: 'object: num\nfields: { n: int }\npermissions: { r: all }\n',
    },
  ]).model!;
const model = spec('name: text, city: text, note: longtext', 'name, city, note');
const ctx: Ctx = { tenantId: uuidv7(), userId: uuidv7(), roles: ['r'] };
const NO_SCANS = 'SET LOCAL enable_seqscan = off; SET LOCAL enable_indexscan = off';
let plain: Db;
let fast: Db;

const apply = (db: Db, m: SpecModel) => applyMigration(db, toPhysical(m), { model: m });
const indexes = async (db: Db) =>
  (
    await db.query<{ name: string }>(
      sql`SELECT indexname AS name FROM pg_indexes WHERE schemaname = 'app_si' AND indexdef LIKE '%gin_trgm_ops%' ORDER BY 1`,
    )
  ).map((r) => r.name);

beforeAll(async () => {
  [plain, fast] = await Promise.all([createPgliteDb(), createPgliteDb(undefined, { pg_trgm })]);
});
afterAll(() => Promise.all([plain.close(), fast.close()]));

it('makes one index per searchable object where the server has pg_trgm', async () => {
  expect((await planSearchIndexes(fast, model, toPhysical(model))).create).toHaveLength(2);
  const done = await apply(fast, model);
  expect(done.search).toEqual({ created: ['firm', 'tag'], dropped: [] });
  expect(searchIndexText(done.search!)).toEqual(['search index: firm, tag']);
  expect(await indexes(fast)).toHaveLength(2);
  expect((await apply(fast, model)).search).toEqual({ created: [], dropped: [] });
  // No pg_trgm: nothing made, nothing said.
  expect((await apply(plain, model)).search).toEqual({ created: [], dropped: [] });
  expect(await indexes(plain)).toEqual([]);
});

it('finds the same records with and without it', async () => {
  const rows = [
    ['Acme Ltd', 'İstanbul', 'red valve\nsecond line'],
    ['acme gmbh', 'Köln', null],
    ['100% Steel_Works', 'Ankara', 'a\\b'],
    ['Işık', null, 'ısı pompası'],
    ['Bolt', 'Acme city', 'x'],
  ];
  for (const db of [plain, fast])
    for (const [name, city, note] of rows)
      await createRecordService(db, model).insert(ctx, 'firm', { name, city, note });
  // For five rows the planner takes any other index first: leave it the search index only.
  await fast.exec('DROP INDEX app_si.firm_record_name_uq, app_si.firm_newest_idx');
  const def = model.objects.find((o) => o.name === 'firm')!;
  const search = (db: Db, q: string) =>
    db.transaction(async (tx) => {
      await tx.exec(NO_SCANS);
      const query = parseQuery(def, { q }, ctx);
      if (Array.isArray(query)) throw new Error(q);
      const r = await createRecordService(tx, model).list(ctx, 'firm', query);
      expect(r.total).toBe(r.rows.length);
      return r.rows.map((x) => x['name']);
    });
  expect(await search(fast, 'acme')).toEqual(['acme gmbh', 'Acme Ltd', 'Bolt']);
  const words =
    'acme|ACME ltd|ist|istanbul|İstanbul|köln|KÖLN|ışık|a|ac|%|_|0%|l_w|a\\b|\\|zz|zzz|';
  for (const q of `${words}valve second|valvesecond|ltdİst|pompa ı|e c`.split('|'))
    expect(await search(fast, q), q).toEqual(await search(plain, q));
  // The list's condition is the indexed text, so the planner can use it.
  const seen: string[] = [];
  const spy: Db = {
    ...fast,
    query: (q) => {
      seen.push(q.text);
      return fast.query(q);
    },
  };
  const q = parseQuery(def, { q: 'acme' }, ctx);
  await createRecordService(spy, model).list(ctx, 'firm', q as never);
  const count = seen.find((x) => x.includes('count(*)'))!;
  const plan = await fast.transaction(async (tx) => {
    await tx.exec(NO_SCANS);
    const text = count.replace('$1', `'${ctx.tenantId}'`).replace('$2', "'%acme%'");
    return tx.query<{ 'QUERY PLAN': string }>({ text: `EXPLAIN ${text}`, values: [] });
  });
  expect(plan.map((p) => p['QUERY PLAN']).join('\n')).toMatch(/firm_search_[0-9a-f]{8}/);
});

it('follows the spec: other fields, other types', async () => {
  const before = await indexes(fast);
  // `note` leaves the search and `city` is dropped: the index goes before its columns change.
  const less = spec('name: text, note: longtext', 'name');
  const r = await applyMigration(fast, toPhysical(less), { model: less, allowDestructive: true });
  expect(r.search).toEqual({
    created: ['firm'],
    dropped: [expect.stringMatching(/^firm_search_/)],
  });
  const after = await indexes(fast);
  expect(after).toHaveLength(2);
  expect(after).not.toEqual(before);
});

it('goes on without it when the user may not add the extension', async () => {
  const db = await createPgliteDb(undefined, { pg_trgm });
  const deny = (d: Db): Db => ({
    ...d,
    exec: (t) =>
      t.startsWith('CREATE EXTENSION')
        ? Promise.reject(new Error('permission denied to create extension "pg_trgm"'))
        : d.exec(t),
    transaction: (fn) => d.transaction((t) => fn(deny(t))),
  });
  try {
    const { search } = await apply(deny(db), model);
    expect(searchIndexText(search!)).toEqual([
      'search index not made: permission denied to create extension "pg_trgm"',
      expect.stringContaining('CREATE EXTENSION pg_trgm; then db apply again'),
    ]);
    await createRecordService(db, model).insert(ctx, 'tag', { code: 'A' });
    // Once an admin has added it, the next apply makes the indexes.
    await db.exec('CREATE EXTENSION pg_trgm');
    expect((await apply(deny(db), model)).search?.created).toEqual(['firm', 'tag']);
  } finally {
    await db.close();
  }
});
