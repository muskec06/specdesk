// SPDX-License-Identifier: AGPL-3.0-or-later
/** Row rules that ask the rows of a table: `where: lines.translator.user=$user` (faz-45/03). */
import { allows, loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { rowOf } from '../live/live.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';

const PARTS = {
  path: 'objects/line.yaml',
  text: `object: line
fields:
  order: { type: link, to: order, belongs: true }
  translator: { type: link, to: translator }
permissions:
  clerk: all
  translator: { ops: [read], where: translator.user=$user }
`,
};
const ORDER = (where: string) => ({
  path: 'objects/order.yaml',
  text: `object: order
fields:
  name: { type: text, required: true }
permissions:
  clerk: all
  translator: { ops: [read], where: '${where}' }
`,
});

const load = (where: string, whole = 'line.translator.user=$user') =>
  loadSpec([
    { path: 'app.yaml', text: 'app: bureau\n' },
    {
      path: 'objects/translator.yaml',
      text: `object: translator
fields:
  name: { type: text, required: true }
  user: { type: link, to: user }
permissions: { clerk: all, translator: [read] }
`,
    },
    {
      path: 'objects/job.yaml',
      text: `object: job
fields:
  name: { type: text, required: true }
  note: text
  lines:
    type: table
    fields:
      translator: { type: link, to: translator }
      kind: { type: select, options: [text, check] }
      words: int
search: [name]
permissions:
  clerk: all
  translator: { ops: [read, create, update], where: '${where}' }
`,
    },
    {
      path: 'objects/note.yaml',
      text: `object: note
fields:
  job: { type: link, to: job }
permissions: { clerk: all, translator: [read, create] }
`,
    },
    PARTS,
    ORDER(whole),
  ]);

let db: Db;
let model: SpecModel;
let svc: RecordService;
let clerk: Ctx;
let ada: Ctx;
let ben: Ctx;
let ta: string;
let tb: string;

beforeAll(async () => {
  const r = load('lines.translator.user=$user');
  if (!r.model) throw new Error(JSON.stringify(r.diagnostics));
  model = r.model;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const as = async (name: string, role: string): Promise<Ctx> => {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    return { tenantId: t.id, userId: u.id, roles: [role] };
  };
  [clerk, ada, ben] = [
    await as('clerk', 'clerk'),
    await as('ada', 'translator'),
    await as('ben', 'translator'),
  ];
  svc = createRecordService(db, model);
  ta = (await svc.insert(clerk, 'translator', { name: 'Ada', user: ada.userId })).id;
  tb = (await svc.insert(clerk, 'translator', { name: 'Ben', user: ben.userId })).id;
}, 60_000);

const names = async (ctx: Ctx, q = {}) =>
  (await svc.list(ctx, 'job', q)).rows.map((r) => r['name']).sort();

describe('a rule about the rows of a table', () => {
  it('shows a record to those who have a row in it, on every way', async () => {
    const one = await svc.insert(clerk, 'job', {
      name: 'One',
      lines: [{ translator: ta, words: 5 }, { translator: tb }, { words: 1 }],
    });
    const two = await svc.insert(clerk, 'job', { name: 'Two', lines: [{ translator: tb }] });
    await svc.insert(clerk, 'job', { name: 'None' });
    expect(await names(ada)).toEqual(['One']);
    expect(await names(ben)).toEqual(['One', 'Two']);
    expect(await svc.get(ada, 'job', two.id)).toBeUndefined();
    // All rows of a record they see, not only their own.
    expect((await svc.get(ada, 'job', one.id))!['lines']).toHaveLength(3);
    const sum = await svc.aggregate(ada, 'job', {
      measures: [{ fn: 'sum', field: 'lines.words' }],
    });
    expect(Number(sum[0]!.values[0])).toBe(6);
    await expect(svc.insert(ada, 'note', { job: two.id })).rejects.toThrow();
    await svc.insert(ada, 'note', { job: one.id });
  });

  it('holds for what is written: no record without a row of their own', async () => {
    const out = { code: 'PE004' };
    await expect(svc.insert(ada, 'job', { name: 'X' })).rejects.toMatchObject(out);
    await expect(
      svc.insert(ada, 'job', { name: 'X', lines: [{ translator: tb }] }),
    ).rejects.toMatchObject(out);
    const mine = await svc.insert(ada, 'job', { name: 'Mine', lines: [{ translator: ta }] });
    await expect(
      svc.update(ada, 'job', mine.id, { lines: [], version: mine.version }),
    ).rejects.toMatchObject(out);
    expect(
      await svc.update(ada, 'job', mine.id, { note: 'n', version: mine.version }),
    ).toMatchObject({ note: 'n' });
  });

  it('decides alike on one record, and for open screens before and after', async () => {
    const def = model.objects.find((o) => o.name === 'job')!;
    const j = await svc.insert(clerk, 'job', { name: 'Live', lines: [{ translator: ta }] });
    const rule = [def.permissions['translator']!];
    const { rows } = await rowOf(db, def, [j, { ...j, lines: undefined }, { ...j, lines: [] }]);
    const sees = (r: Record<string, unknown>, c: Ctx) => allows(def, rule, r, { userId: c.userId });
    expect(rows!.map((r) => sees(r, ada))).toEqual([true, true, false]);
    expect(rows!.map((r) => sees(r, ben))).toEqual([false, false, false]);
  });
});

it('an event of a record with very many rows still fits into a notice', async () => {
  const pf = createPlatform(db);
  const people = [];
  for (let i = 0; i < 130; i++) {
    people.push(await pf.createUser({ email: `p${i}@x.test` }));
    await pf.addMember(clerk.tenantId, people[i]!.id, ['translator']);
  }
  const lines = [];
  for (const p of people)
    lines.push({
      translator: (await svc.insert(clerk, 'translator', { name: p.id, user: p.id })).id,
    });
  const j = await svc.insert(clerk, 'job', { name: 'Crowd', lines });
  await svc.update(clerk, 'job', j.id, { lines: lines.slice(1), version: j.version });
  const def = model.objects.find((o) => o.name === 'job')!;
  const { rows } = await rowOf(db, def, [j, { ...j, lines: lines.slice(1) }]);
  expect(Buffer.byteLength(JSON.stringify(rows))).toBeLessThanOrEqual(6000);
  expect((rows![0]!['lines.translator.user'] as unknown[]).length).toBeGreaterThan(30);
}, 60_000);

it('asks the records that belong to it, each with a rule of its own', async () => {
  const o = await svc.insert(clerk, 'order', { name: 'O' });
  const mine = await svc.insert(clerk, 'line', { order: o.id, translator: ta });
  await svc.insert(clerk, 'line', { order: o.id, translator: tb });
  await svc.insert(clerk, 'order', { name: 'Empty' });
  const seen = async (ctx: Ctx, object: string) =>
    (await svc.list(ctx, object, {})).rows.map((r) => r.id);
  expect(await seen(ada, 'order')).toEqual([o.id]);
  // Of its lines their own only.
  expect(await seen(ada, 'line')).toEqual([mine.id]);
  const def = model.objects.find((x) => x.name === 'order')!;
  const sees = async () =>
    allows(def, [def.permissions['translator']!], (await rowOf(db, def, [o])).rows![0]!, {
      userId: ada.userId,
    });
  expect(await sees()).toBe(true);
  await svc.remove(clerk, 'line', mine.id);
  expect(await seen(ada, 'order')).toEqual([]);
  expect(await sees()).toBe(false);
});

it('check says what such a rule cannot ask', () => {
  const said = (w: string) => load(w).diagnostics.map((d) => `${d.code} ${d.message}`);
  expect(said('lines.kind[in]=text,check')).toEqual([]);
  expect(said('lines.translator.user[ne]=$user')).toEqual([
    "SD047 a rule about the rows of 'lines' cannot use [ne]",
  ]);
  expect(said('lines.kind=text&lines.translator.user=$user')).toEqual([
    "SD047 a rule asks the rows of 'lines' once",
  ]);
  expect(said('lines.translater.user=$user')).toEqual(["SD047 'translater' is not a link field"]);
  const parts = (w: string) =>
    load('lines.kind=text', w).diagnostics.map((d) => `${d.code} ${d.message}`);
  expect(parts('line.translator.user[ne]=$user')).toHaveLength(1);
  // A record that only links to this one is no part of it.
  expect(parts('job.name=x')).toEqual(["SD047 'job' is not a link field"]);
  expect(load('lines.translater.user=$user').diagnostics[0]!.hint).toBe(
    "did you mean 'translator'?",
  );
});
