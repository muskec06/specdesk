// SPDX-License-Identifier: AGPL-3.0-or-later
/** Copies that are taken again with another link (`refetch`, faz-45/02). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeAll, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';

const load = (line: string) =>
  loadSpec([
    { path: 'app.yaml', text: 'app: bureau\n' },
    {
      path: 'objects/person.yaml',
      text: `object: person
fields:
  name: { type: text, required: true }
  rate: { type: decimal, scale: 2 }
permissions: { clerk: all }
`,
    },
    {
      path: 'objects/job.yaml',
      text: `object: job
fields:
  who: { type: link, to: person }
  rate: { type: decimal, scale: 2, fetch: who.rate, refetch: true }
  first_rate: { type: decimal, scale: 2, fetch: who.rate }
  pay: { type: decimal, scale: 2, computed: rate * 10 }
  lines:
    type: table
    fields:
      who: { type: link, to: person }
      rate: { ${line} }
permissions: { clerk: all }
`,
    },
  ]);

let model: SpecModel;
let svc: RecordService;
const ctx: Ctx = { tenantId: '00000000-0000-7000-8000-000000000001', roles: ['clerk'] };
let a: string;
let b: string;
let none: string;

beforeAll(async () => {
  const r = load('type: decimal, scale: 2, fetch: who.rate, refetch: true');
  if (!r.model) throw new Error(JSON.stringify(r.diagnostics));
  model = r.model;
  const db = await testDb();
  await applyMigration(db, toPhysical(model));
  svc = createRecordService(db, model);
  a = (await svc.insert(ctx, 'person', { name: 'A', rate: '0.08' })).id;
  b = (await svc.insert(ctx, 'person', { name: 'B', rate: '0.10' })).id;
  none = (await svc.insert(ctx, 'person', { name: 'C' })).id;
}, 60_000);

it('another link brings its value, a new value at the source does not', async () => {
  const j = await svc.insert(ctx, 'job', { who: a });
  expect(j).toMatchObject({ rate: '0.08', first_rate: '0.08', pay: '0.80' });
  const p = await svc.get(ctx, 'person', a);
  await svc.update(ctx, 'person', a, { rate: '0.09', version: p!.version });
  const same = await svc.update(ctx, 'job', j.id, { who: a, version: 1 });
  expect(same).toMatchObject({ rate: '0.08' });
  const other = await svc.update(ctx, 'job', j.id, { who: b, version: same.version });
  expect(other).toMatchObject({ rate: '0.10', first_rate: '0.08', pay: '1.00' });
  // Typed along with the link it stays; typed before, it was for somebody else.
  const typed = await svc.update(ctx, 'job', j.id, {
    who: a,
    rate: '0.20',
    version: other.version,
  });
  expect(typed).toMatchObject({ rate: '0.20' });
  const back = await svc.update(ctx, 'job', j.id, { who: b, version: typed.version });
  expect(back).toMatchObject({ rate: '0.10' });
  // Nothing there, and no link at all: no value of the one before.
  const empty = await svc.update(ctx, 'job', j.id, { who: none, version: back.version });
  expect(empty).toMatchObject({ rate: null });
  const again = await svc.update(ctx, 'job', j.id, { who: b, version: empty.version });
  const off = await svc.update(ctx, 'job', j.id, { who: null, version: again.version });
  expect(off).toMatchObject({ rate: null, first_rate: '0.08' });
});

it('so do the rows of a table, known by their id', async () => {
  const j = await svc.insert(ctx, 'job', { lines: [{ who: b }, { who: b, rate: '0.50' }] });
  const [x, y] = j['lines'] as { id: string; rate: string }[];
  expect([x!.rate, y!.rate]).toEqual(['0.10', '0.50']);
  const next = await svc.update(ctx, 'job', j.id, {
    version: j.version,
    lines: [
      { ...x, who: none },
      { ...y, who: b },
    ],
  });
  expect((next['lines'] as { rate: unknown }[]).map((r) => r.rate)).toEqual([null, '0.50']);
});

it('check wants it with a fetch that does not follow', () => {
  const said = (line: string) => load(line).diagnostics.map((d) => `${d.code} ${d.message}`);
  expect(said('type: decimal, refetch: true')).toEqual(['SD045 refetch needs fetch']);
  expect(load('type: decimal, default: "= who.rate"').diagnostics).toMatchObject([
    { code: 'EX002', hint: 'write fetch: who.rate, refetch: true in its place' },
  ]);
});
