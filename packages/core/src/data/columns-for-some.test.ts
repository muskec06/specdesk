// SPDX-License-Identifier: AGPL-3.0-or-later
/** Columns of a table for some roles only (faz-44/03): nowhere for the others, and not lost when they save. */
import { loadSpec, modelFor, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { ensurePlatformSchema } from '../platform/schema.js';
import { createPlatform } from '../platform/service.js';
import { exportRows } from './export.js';
import { createProposals } from './proposals.js';
import { createRecordService, type Ctx, type Doc } from './records.js';
import { createTimeline } from './timeline.js';

const RATE = `object: rate
title_field: name
fields: { name: { type: text, required: true }, wage: { type: decimal, scale: 2, read: [boss] } }
permissions: { boss: all, foreman: all }
`;
const SHEET = `object: sheet
title_field: name
fields:
  name: { type: text, required: true }
  note: text
  lines:
    type: table
    fields:
      worker: { type: text, required: true }
      hours: { type: decimal, scale: 2 }
      on: date
      wage: { type: decimal, scale: 2, read: [boss] }
      paid_at: { type: datetime, read: [boss] }
      cost: { type: decimal, scale: 2, computed: hours * wage, read: [boss] }
      rank: { type: text, write: [boss] }
      rate: { type: link, to: rate }
      fee: { type: decimal, scale: 2, fetch: rate.wage, read: [boss] }
      base: { type: link, to: rate, read: [boss] }
      bfee: { type: decimal, scale: 2, fetch: base.wage, read: [boss] }
      worth: { type: decimal, scale: 2, default: "= hours * 2", readonly: true }
      tags: { type: multiselect, options: [a, b] }
      code: { type: text, read: [boss] }
      auto: { type: text, readonly: true }
  cost: { type: decimal, scale: 2, computed: "sum(lines.cost)", read: [boss] }
workflow:
  field: state
  amend: { from: closed, roles: [foreman] }
  transitions:
    close: { from: open, to: closed, roles: [foreman] }
permissions: { boss: all, foreman: all }
`.replace(
  '  note: text\n',
  '  note: text\n  state: { type: select, options: [open, closed], default: open, readonly: true }\n',
);
const VIEWS = `object: sheet
views:
  cost: { type: report, group_by: lines.worker, measures: ["sum:lines.cost"] }
  hours: { type: report, group_by: lines.worker, measures: ["sum:lines.hours"] }
  paper: { type: print, tables: { lines: [worker, hours, wage] } }
`;
let db: Db;
let model: SpecModel;
let boss: Ctx;
let foreman: Ctx;
const svc = () => createRecordService(db, model);
const lines = (d: Doc) => d['lines'] as Record<string, unknown>[];
const LINES = [
  {
    worker: 'Ada',
    hours: '8',
    on: '2026-10-01',
    wage: '30',
    paid_at: '2026-10-05T09:00:00Z',
    rank: 'A',
  },
  { worker: 'Bo', hours: '6', on: '2026-10-01', wage: '20', rank: 'B' },
];
const sheet = () => svc().insert(boss, 'sheet', { name: 'Mon', lines: LINES });
const wages = async (id: string) =>
  lines((await svc().get(boss, 'sheet', id))!).map((l) => [
    l['worker'],
    l['wage'] === null ? null : Number(l['wage']),
    l['cost'] === null ? null : Number(l['cost']),
    l['rank'],
  ]);

beforeAll(async () => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: days\nroles: [boss, foreman]\n' },
    { path: 'objects/sheet.yaml', text: SHEET },
    { path: 'objects/rate.yaml', text: RATE },
    { path: 'views/sheet.yaml', text: VIEWS },
  ]);
  expect(r.diagnostics).toEqual([]);
  model = r.model!;
  db = await testDb();
  await ensurePlatformSchema(db);
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('Days');
  const member = async (role: string): Promise<Ctx> => {
    const u = await pf.createUser({ email: `${role}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    return { tenantId: t.id, userId: u.id, roles: [role] };
  };
  boss = await member('boss');
  foreman = await member('foreman');
});
afterAll(() => db.close());

it('gives the app without them', () => {
  const def = modelFor(model, ['foreman']).objects.find((o) => o.name === 'sheet')!;
  const t = def.fields.find((f) => f.name === 'lines')!;
  expect(t.fields!.map((f) => `${f.name}${f.readonly ? ' (ro)' : ''}`)).toEqual([
    'worker',
    'hours',
    'on',
    'rank (ro)',
    'rate',
    'worth (ro)',
    'tags',
    'auto (ro)',
  ]);
  const views = modelFor(model, ['foreman']).views!;
  expect(views.map((v) => v.name)).toEqual(['hours', 'paper']);
  expect(views[1]).toMatchObject({ tables: [{ field: 'lines', columns: ['worker', 'hours'] }] });
  expect(modelFor(model, ['boss']).views).toHaveLength(3);
});

it('leaves them out of every answer', async () => {
  const s = svc();
  const d = await sheet();
  const docs = [
    await s.get(foreman, 'sheet', d.id),
    await s.update(foreman, 'sheet', d.id, { note: 'x', version: 1 }),
    await s.insert(foreman, 'sheet', { name: 'Own', lines: [{ worker: 'Cy', hours: '1' }] }),
  ];
  for (const x of docs)
    for (const l of lines(x!))
      expect(Object.keys(l).filter((k) => /wage|cost|paid/.test(k))).toEqual([]);
  expect(docs[0]).not.toHaveProperty('cost');
  const rows = await s.lines(foreman, 'sheet', 'lines', [d.id]);
  expect(JSON.stringify([...rows])).not.toMatch(/wage|cost|paid/);
  const ask = (ctx: Ctx, field: string) =>
    s.aggregate(ctx, 'sheet', { measures: [{ fn: 'sum', field }] });
  await expect(ask(foreman, 'lines.wage')).rejects.toThrow(/DA005/);
  await expect(ask(foreman, 'lines.cost')).rejects.toThrow(/DA005/);
  expect(await ask(foreman, 'lines.hours')).toHaveLength(1);
  const where = (ctx: Ctx, field: string) =>
    s.aggregate(ctx, 'sheet', {
      measures: [{ fn: 'sum', field: 'lines.hours' }],
      where: [{ field, op: 'gt', value: '25' }],
    });
  await expect(where(foreman, 'lines.wage')).rejects.toThrow(/DA005/);
  expect(await where(boss, 'lines.wage')).toHaveLength(1);
  let text = '';
  const opts = { format: 'csv' as const, lines: 'lines' };
  for await (const part of exportRows(s, model, foreman, 'sheet', {}, opts)) text += part;
  expect(text).toMatch(/Ada/);
  expect(text).not.toMatch(/wage|cost|,30/i);
});

it('keeps what they hold when somebody saves who does not see them', async () => {
  const s = svc();
  const d = await sheet();
  const seen = (await s.get(foreman, 'sheet', d.id))!;
  const own = lines(seen).map(({ id, worker, hours }) => ({ id, worker, hours }));
  // Another order, other hours, one more.
  const next = [{ ...own[1]!, hours: '7' }, own[0]!, { worker: 'Cy', hours: '2' }];
  await s.update(foreman, 'sheet', d.id, { lines: next, version: 1 });
  expect(await wages(d.id)).toEqual([
    ['Bo', 20, 140, 'B'],
    ['Ada', 30, 240, 'A'],
    ['Cy', null, null, null],
  ]);
  const ada = lines((await s.get(boss, 'sheet', d.id))!)[1]!;
  expect(new Date(ada['paid_at'] as string).toISOString()).toBe('2026-10-05T09:00:00.000Z');
  // Without ids a row that is the same stays the same one.
  const plain = [
    { worker: 'Ada', hours: 8, on: '2026-10-01' },
    { worker: 'Bo', hours: '7.00', on: null },
  ];
  await s.update(foreman, 'sheet', d.id, { lines: plain, version: 2 });
  expect(await wages(d.id)).toEqual([
    ['Ada', null, null, null],
    ['Bo', 20, 140, 'B'],
  ]);
  await s.update(foreman, 'sheet', d.id, { lines: [], version: 3 });
  expect(await wages(d.id)).toEqual([]);
});

it('does not take them from who may not set them', async () => {
  const s = svc();
  const d = await sheet();
  const own = lines((await s.get(foreman, 'sheet', d.id))!);
  const save = (rows: unknown[]) => s.update(foreman, 'sheet', d.id, { lines: rows, version: 1 });
  for (const c of ['wage', 'cost', 'paid_at']) {
    await expect(save([{ ...own[0], [c]: '1' }])).rejects.toThrow(`unknown field '${c}'`);
    await expect(
      s.insert(foreman, 'sheet', { name: 'N', lines: [{ worker: 'X', [c]: '1' }] }),
    ).rejects.toThrow(`unknown field '${c}'`);
  }
  await expect(save([{ ...own[0], rank: 'Z' }])).rejects.toThrow(
    /sheet\.lines\[0\]\.rank DV009 'rank' can be set by boss only/,
  );
  await expect(
    s.insert(foreman, 'sheet', { name: 'N', lines: [{ worker: 'X', rank: 'Z' }] }),
  ).rejects.toThrow(/DV009/);
  // A row of another record brings nothing along.
  const other = await sheet();
  const of = lines((await s.get(foreman, 'sheet', other.id))!)[0]!;
  await expect(save([{ id: of['id'], worker: 'Ada', rank: 'A' }])).rejects.toThrow(/DV009/);
  // As they read it, it goes back; a default that is worked out is nobody's to send.
  await save(own.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'worth'))));
  expect(await wages(d.id)).toEqual([
    ['Ada', 30, 240, 'A'],
    ['Bo', 20, 120, 'B'],
  ]);
});

it('says nothing of them in the history and in proposals', async () => {
  const s = svc();
  const d = await sheet();
  const full = lines((await s.get(boss, 'sheet', d.id))!).map(
    ({ id, worker, hours, wage, rank }) => ({
      id,
      worker,
      hours,
      wage,
      rank,
    }),
  );
  await s.update(boss, 'sheet', d.id, {
    lines: [{ ...full[0], wage: '4321.5' }, full[1]],
    version: 1,
  });
  await s.update(boss, 'sheet', d.id, {
    lines: [{ ...full[0], wage: '4322.5', hours: '5' }, full[1]],
    version: 2,
  });
  const history = async (ctx: Ctx) => JSON.stringify(await s.history(ctx, 'sheet', d.id));
  const timeline = async (ctx: Ctx) =>
    JSON.stringify((await createTimeline(db, model).record(ctx, 'sheet', d.id)).data);
  expect(await history(boss)).toMatch(/wage/);
  for (const t of [await history(foreman), await timeline(foreman)]) {
    expect(t).toMatch(/hours/);
    expect(t).not.toMatch(/wage|432\d\.5/);
  }
  const p = createProposals(db, model, { records: svc } as never);
  const values = { lines: [{ ...full[0], wage: '4323.5' }] };
  const propose = (ctx: Ctx, v: Record<string, unknown>) =>
    p.propose(ctx, {
      object: 'sheet',
      operation: 'update',
      id: d.id,
      version: 3,
      values: v,
      reason: 'r',
    });
  await propose(boss, values);
  expect(await timeline(boss)).toMatch(/4323\.5/);
  expect(await timeline(foreman)).not.toMatch(/4323\.5|proposed/);
  await expect(propose(foreman, values)).rejects.toThrow(/DA002 unknown field 'lines\.wage'/);
});

it('takes them along into a correction', async () => {
  const s = svc();
  const d = await sheet();
  await s.transition(foreman, 'sheet', d.id, 'close', 1);
  const own = lines((await s.get(foreman, 'sheet', d.id))!).map(({ id, worker }) => ({
    id,
    worker,
    hours: '1',
  }));
  const next = await s.amend(foreman, 'sheet', d.id, 2, { values: { lines: own } });
  expect(JSON.stringify(next)).not.toMatch(/wage/);
  expect(await wages(next.id)).toEqual([
    ['Ada', 30, 30, 'A'],
    ['Bo', 20, 20, 'B'],
  ]);
});

it('keeps them when a proposal of somebody who does not see them is approved', async () => {
  const s = svc();
  const p = createProposals(db, model, {
    records: (tx: Db) => createRecordService(tx, model),
  } as never);
  const d = await sheet();
  const own = lines((await s.get(foreman, 'sheet', d.id))!);
  const values = {
    lines: [
      { id: own[1]!['id'], worker: 'Bo', hours: '9' },
      { worker: 'Ada', hours: '8', on: '2026-10-01' },
    ],
  };
  const made = await p.propose(foreman, {
    object: 'sheet',
    operation: 'update',
    id: d.id,
    version: 1,
    values,
    reason: 'r',
  });
  await p.approve(boss, made.id);
  expect(await wages(d.id)).toEqual([
    ['Bo', 20, 180, 'B'],
    ['Ada', 30, 240, 'A'],
  ]);
});

it('fetches again what came over a link that changed', async () => {
  const s = svc();
  const rate = (name: string, wage: string) => s.insert(boss, 'rate', { name, wage });
  const [a, b] = [await rate('A', '30'), await rate('B', '20')];
  const d = await s.insert(foreman, 'sheet', { name: 'F', lines: [{ worker: 'X', rate: a.id }] });
  const [row] = lines((await s.get(foreman, 'sheet', d.id))!);
  await s.update(foreman, 'sheet', d.id, {
    lines: [{ id: String(row!['id']).toUpperCase(), worker: 'X', rate: b.id }],
    version: 1,
  });
  const fee = async () => Number(lines((await s.get(boss, 'sheet', d.id))!)[0]!['fee']);
  expect(await fee()).toBe(20);
  // One the boss wrote himself stays while the link does.
  await s.update(boss, 'sheet', d.id, {
    lines: [{ id: row!['id'], worker: 'X', rate: b.id, fee: '25' }],
    version: 2,
  });
  await s.update(foreman, 'sheet', d.id, {
    lines: [{ id: row!['id'], worker: 'Y', rate: b.id }],
    version: 3,
  });
  expect(await fee()).toBe(25);
});

it('leaves alone what does not fit any more, and what code wrote', async () => {
  const s = svc();
  const base = await s.insert(boss, 'rate', { name: 'Old', wage: '1' });
  const d = await s.insert(boss, 'sheet', {
    name: 'K',
    lines: [{ worker: 'X', base: base.id, code: 'abc' }],
  });
  await db.query(sql`UPDATE app_days.sheet__lines SET auto = 'by code' WHERE parent_id = ${d.id}`);
  await s.remove(boss, 'rate', base.id);
  const stricter = structuredClone(model);
  const table = stricter.objects
    .find((o) => o.name === 'sheet')!
    .fields.find((f) => f.name === 'lines')!;
  table.fields!.find((f) => f.name === 'code')!.pattern = '[0-9]+';
  const [row] = lines((await s.get(foreman, 'sheet', d.id))!);
  await createRecordService(db, stricter).update(foreman, 'sheet', d.id, {
    lines: [{ id: row!['id'], worker: 'Y' }],
    version: 1,
  });
  expect(lines((await s.get(boss, 'sheet', d.id))!)).toMatchObject([
    { worker: 'Y', base: base.id, code: 'abc', auto: 'by code' },
  ]);
});

it('says only to administrators what the history holds of fields that have gone', async () => {
  const s = svc();
  const d = await s.insert(boss, 'sheet', { name: 'G', note: 'secret' });
  await s.update(boss, 'sheet', d.id, { note: 'other', version: 1 });
  const less = structuredClone(model);
  const def = less.objects.find((o) => o.name === 'sheet')!;
  def.fields = def.fields.filter((f) => f.name !== 'note');
  def.permissions = { ...def.permissions, admin: def.permissions!['boss']! } as never;
  const admin: Ctx = { ...boss, roles: ['admin'] };
  const both = async (ctx: Ctx) =>
    JSON.stringify([
      await createRecordService(db, less).history(ctx, 'sheet', d.id),
      (await createTimeline(db, less).record(ctx, 'sheet', d.id)).data,
    ]);
  expect(await both(boss)).not.toMatch(/secret|other/);
  expect((await both(admin)).match(/"note":\["secret","other"\]/g)).toHaveLength(2);
});

it('tells what is the same and what goes along, whatever a column is', async () => {
  const s = svc();
  const base = await s.insert(boss, 'rate', { name: 'T', wage: '30' });
  const first = { worker: 'X', hours: '2', tags: ['b', 'a'] };
  const d = await s.insert(boss, 'sheet', {
    name: 'T',
    lines: [{ ...first, base: base.id, bfee: '25', wage: '7' }],
  });
  const row = async (id = d.id) => lines((await s.get(boss, 'sheet', id))!)[0]!;
  // The link they do not see has not changed: what was typed over its copy stays.
  const { id } = await row();
  await s.update(foreman, 'sheet', d.id, { lines: [{ ...first, id, worker: 'Y' }], version: 1 });
  expect(Number((await row())['bfee'])).toBe(25);
  // Without an id, as it was sent first.
  await s.update(foreman, 'sheet', d.id, { lines: [{ ...first, worker: 'Y' }], version: 2 });
  expect(Number((await row())['wage'])).toBe(7);
  // A correction works its own out, and has nothing that code wrote.
  await db.query(sql`UPDATE app_days.sheet__lines SET auto = 'billed' WHERE parent_id = ${d.id}`);
  await s.transition(foreman, 'sheet', d.id, 'close', 3);
  const own = { id: (await row())['id'], worker: 'Y', hours: '5' };
  const next = await s.amend(foreman, 'sheet', d.id, 4, { values: { lines: [own] } });
  const now = await row(next.id);
  expect([Number(now['worth']), now['auto'], Number(now['wage'])]).toEqual([10, null, 7]);
});

it('approves of a proposal what it says: an open column left out is empty, a new row new', async () => {
  const s = svc();
  const p = createProposals(db, model, {
    records: (tx: Db) => createRecordService(tx, model),
  } as never);
  const d = await sheet();
  const own = lines((await s.get(foreman, 'sheet', d.id))!);
  const made = await p.propose(foreman, {
    object: 'sheet',
    operation: 'update',
    id: d.id,
    version: 1,
    values: { lines: [{ id: own[0]!['id'], worker: 'Ada' }, { worker: 'Bo' }] },
    reason: 'r',
  });
  await p.approve(boss, made.id);
  expect(await wages(d.id)).toEqual([
    ['Ada', 30, null, 'A'],
    ['Bo', null, null, null],
  ]);
  expect(lines((await s.get(boss, 'sheet', d.id))!)[0]!['hours']).toBeNull();
});
