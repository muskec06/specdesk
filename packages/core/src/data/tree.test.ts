// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records under each other (faz-22/04, D-243): no loops, and one level at a time. */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgDb } from '../db/pg.js';
import { ident, sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/index.js';
import { toPhysical } from '../schema/index.js';
import { createRecordService, type Ctx, type Doc } from './records.js';
import { sampleData } from './sample.js';
import { uuidv7 } from './uuid.js';

const model: SpecModel = (() => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: tr\nroles: [boss, clerk, blind]\n' },
    {
      path: 'objects/unit.yaml',
      text: `object: unit
title_field: name
fields:
  name: { type: text, required: true }
  part_of: { type: link, to: unit, read: [boss, clerk] }
  other: { type: link, to: unit }
  secret: { type: bool, default: false }
  state: { type: select, options: [open, moved], default: open, readonly: true }
permissions:
  boss: all
  clerk: { ops: [read], where: secret=false }
  blind: [read]
workflow:
  field: state
  initial: open
  final: [moved]
  transitions:
    move: { from: open, to: moved, roles: [boss], require: [part_of] }
`,
    },
    {
      path: 'views/unit.yaml',
      text: 'object: unit\nviews:\n  units: { type: tree, parent: part_of }\n',
    },
  ]);
  if (!r.model) throw new Error(JSON.stringify(r.diagnostics));
  return r.model;
})();

// The nightly runs this on PostgreSQL too: only there do two people really write at once.
const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];

describe('trees', () => {
  let db: Db;
  let done: () => Promise<void>;
  let tenantId: string;
  const as = (role: string): Ctx => ({ tenantId, userId: uuidv7(), roles: [role] });
  const svc = () => createRecordService(db, model);
  const add = (name: string, part_of?: Doc, more = {}) =>
    svc().insert(as('boss'), 'unit', {
      name,
      ...(part_of ? { part_of: part_of.id } : {}),
      ...more,
    });
  const put = (doc: Doc, under: Doc | null) =>
    svc().update(as('boss'), 'unit', doc.id, {
      version: doc.version,
      part_of: under ? under.id : null,
    });
  const level = async (role: string, under?: Doc) => {
    const r = await svc().list(as(role), 'unit', {
      tree: { field: 'part_of', ...(under ? { under: under.id } : {}) },
      sort: { field: 'name', dir: 'asc' },
    });
    return r.rows.map((d) => `${String(d['name'])}${r.children![d.id] ?? ''}`).join(' ');
  };
  const LOOP = { issues: [{ target: 'unit.part_of', code: 'DV025' }] };

  beforeAll(async () => {
    tenantId = uuidv7();
    if (PG_URL) {
      const name = `specdesk_tree_${Date.now()}`;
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
    await applyMigration(db, toPhysical(model));
  });
  afterAll(() => done());

  it('refuses a record under itself or below, in updates, transitions and restores', async () => {
    tenantId = uuidv7();
    const a = await add('a');
    const b = await add('b', a);
    const c = await add('c', b);
    await expect(put(a, a)).rejects.toMatchObject(LOOP);
    await expect(put(a, c)).rejects.toMatchObject(LOOP);
    await expect(
      svc().transition(as('boss'), 'unit', a.id, 'move', a.version, { values: { part_of: c.id } }),
    ).rejects.toMatchObject(LOOP);
    // A link no tree uses may point anywhere.
    await svc().update(as('boss'), 'unit', a.id, { version: a.version, other: a.id });
    const top = await put(c, null);
    await put((await svc().get(as('boss'), 'unit', a.id))!, top);
    expect(await level('boss')).toBe('c1');

    // A deleted record still counts, so that it can come back.
    const x = await add('x');
    const y = await add('y', x);
    await svc().remove(as('boss'), 'unit', y.id);
    await expect(put(x, y)).rejects.toThrow();
    await svc().restore(as('boss'), 'unit', y.id);
    expect(await level('boss', x)).toBe('y');
  });

  it('refuses the loop two people would close together', async () => {
    tenantId = uuidv7();
    for (let i = 0; i < 5; i++) {
      const [a, b] = [await add(`a${i}`), await add(`b${i}`)];
      const r = await Promise.allSettled([put(a, b), put(b, a)]);
      expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(r.find((x) => x.status === 'rejected')).toMatchObject({ reason: LOOP });
    }
  });

  it('shows a record at the top when its parent is not shown', async () => {
    tenantId = uuidv7();
    const a = await add('a', undefined, { secret: true });
    const b = await add('b', a);
    await add('c', b);
    await add('d', b, { secret: true });
    const e = await add('e');
    await add('f', e);
    expect(await level('boss')).toBe('a1 e1');
    expect(await level('boss', b)).toBe('c d');
    expect(await level('clerk')).toBe('b1 e1');
    expect(await level('clerk', b)).toBe('c');
    // Not a word about what is in the counts of what the reader may not see.
    expect(await level('clerk', e)).toBe('f');
    await expect(level('blind')).rejects.toMatchObject({ code: 'DA005' });
    await expect(
      svc().list(as('boss'), 'unit', { tree: { field: 'other' } }),
    ).rejects.toMatchObject({ code: 'DA005' });
  });

  it('lists the records of an old loop side by side, until one of them is moved', async () => {
    tenantId = uuidv7();
    const [a, b, c] = [await add('a'), await add('b'), await add('c')];
    const e = await add('e', a);
    await add('f', e);
    const hidden = await add('h', undefined, { secret: true });
    const seen = await add('s', hidden);
    const physical = toPhysical(model);
    const table = ident(physical.schema, physical.tables[0]!.name);
    for (const [x, under] of [
      [a, b],
      [b, c],
      [c, a],
      [hidden, seen],
    ] as const)
      await db.query(sql`UPDATE ${table} SET part_of = ${under.id} WHERE id = ${x.id}`);
    const top = async (role: string, s = svc()) => {
      const r = await s.list(as(role), 'unit', {
        tree: { field: 'part_of' },
        sort: { field: 'name', dir: 'asc' },
      });
      const names = new Map(r.rows.map((d) => [d.id, String(d['name'])]));
      return { rows: [...names.values()].join(' '), loops: r.loops?.map((x) => names.get(x)) };
    };
    // One service for both: what it learned about a tree must not go stale.
    const s = svc();
    expect(await top('boss', s)).toEqual({ rows: 'a b c h s', loops: expect.anything() });
    expect((await top('boss')).loops!.sort()).toEqual(['a', 'b', 'c', 'h', 's']);
    expect(await level('boss')).toBe('a1 b c h s');
    expect(await level('boss', a)).toBe('e1');
    // The reader who does not see `h` learns nothing of its loop.
    expect((await top('clerk')).loops!.sort()).toEqual(['a', 'b', 'c']);
    await put((await svc().get(as('boss'), 'unit', a.id))!, null);
    await put((await svc().get(as('boss'), 'unit', seen.id))!, null);
    expect(await top('boss', s)).toEqual({ rows: 'a s', loops: undefined });
    expect(await level('boss', c)).toBe('b');
  });

  it('gives sample data a shape', async () => {
    tenantId = uuidv7();
    await sampleData(svc(), model, as('boss'), { perObject: 6 });
    const r = await svc().list(as('boss'), 'unit', { tree: { field: 'part_of' } });
    expect(r.rows).toHaveLength(2);
    expect(Object.values(r.children!)).toEqual([2, 2]);
  });

  it('opens the first level of 10k records in under 200 ms', async () => {
    tenantId = uuidv7();
    const ctx = as('boss');
    const physical = toPhysical(model);
    const table = { schema: physical.schema, name: physical.tables[0]!.name };
    const ids = Array.from({ length: 10_000 }, () => uuidv7());
    const rows = ids.map((id, i) => ({ id, name: `u${i}`, up: i < 100 ? null : ids[i % 100] }));
    await db.query(sql`INSERT INTO ${ident(table.schema, table.name)} (id, tenant_id, record_name, name, part_of, secret, state, version)
      SELECT id, ${tenantId}, name, name, up, false, 'open', 1
      FROM json_to_recordset(${JSON.stringify(rows)}::json) AS r(id uuid, name text, up uuid)`);
    await db.exec(`ANALYZE "${table.schema}"."${table.name}"`);
    const query = { tree: { field: 'part_of' }, limit: 100 } as const;
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const at = performance.now();
      const r = await svc().list(ctx, 'unit', query);
      times.push(performance.now() - at);
      expect(r.total).toBe(100);
      expect(Object.values(r.children!).every((n) => n === 99)).toBe(true);
    }
    expect(Math.min(...times)).toBeLessThan(200);
    if (process.env['SPECDESK_TREE_TIMES']) console.log(times.map((x) => Math.round(x)).join(' '));
  });
});
