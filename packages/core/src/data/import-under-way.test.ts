// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records that come in as they are (faz-44/02). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { importFile, type ImportOptions } from './import.js';
import { createImports } from './imports.js';
import { createRecordService, type Ctx } from './records.js';
import { uuidv7 } from './uuid.js';

const SITE = `object: site
title_field: name
fields:
  name: { type: text, required: true, unique: true }
  status: { type: select, options: [planned, running, finished], default: planned, readonly: true, label: State }
  foreman: text
  started_on: { type: date, readonly: true }
  finished_on: { type: date, readonly: true }
  days: { type: int, computed: "finished_on - started_on" }
workflow:
  field: status
  locked: [finished]
  transitions:
    start: { from: planned, to: running, roles: [office], require: [foreman] }
    finish: { from: running, to: finished, roles: [office], require: [finished_on] }
permissions: { office: all }
`;
const tenantId = uuidv7();
const admin: Ctx = { tenantId, userId: uuidv7(), roles: ['office', 'admin'] };
const office: Ctx = { ...admin, roles: ['office'] };
let db: Db;
let model: SpecModel;
const service = (tx: Db) => createRecordService(tx, model);
const load = (text: string, opts: ImportOptions = {}, ctx = admin) =>
  importFile(db, model, service, ctx, 'site', text, opts);
const FILE =
  'name,State,foreman,started_on,finished_on,days\n' +
  'North,finished,Ada,2026-09-01,2026-10-02,31\nSouth,running,Bo,2026-09-15,,\nWest,,,,,\n';

beforeAll(async () => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: build\nroles: [office]\n' },
    { path: 'objects/site.yaml', text: SITE },
  ]);
  expect(r.diagnostics).toEqual([]);
  model = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
});
afterAll(() => db.close());

it('leaves the state out, and tells an admin that it could come along', async () => {
  const of = async (ctx: Ctx) =>
    (await load(FILE, { dryRun: true }, ctx)).columns.flatMap((c) =>
      c.skipped ? [`${c.field!}${c.could ? '!' : ''}`] : [],
    );
  expect(await of(office)).toEqual(['status', 'started_on', 'finished_on', 'days']);
  expect(await of(admin)).toEqual(['status!', 'started_on!', 'finished_on!', 'days']);
});

it('takes the records as they are, and back again', async () => {
  const r = await load(FILE, { underWay: true });
  expect(r.issues).toEqual([]);
  expect(r.inserted).toBe(3);
  const rows = async () =>
    (await service(db).list(office, 'site', { sort: { field: 'name', dir: 'asc' } })).rows.map(
      (x) => [x['name'], x['status'], x['started_on'], x['finished_on'], x['days']],
    );
  expect(await rows()).toEqual([
    ['North', 'finished', '2026-09-01', '2026-10-02', 31],
    ['South', 'running', '2026-09-15', null, null],
    ['West', 'planned', null, null, null],
  ]);
  const undone = await createImports(db, model, service).undo(admin, 'site', r.id!);
  expect(undone.problems).toEqual([]);
  expect(await rows()).toEqual([]);
});

it('holds to what a state needs, line by line', async () => {
  const r = await load(
    'name,status,foreman,finished_on\nA,running,,\nB,finished,Bo,\nC,paused,Bo,\nD,planned,,\n',
    { underWay: true },
  );
  expect(r.issues.map((i) => `${i.line} ${i.target} ${i.code} ${i.message}`)).toEqual([
    "2 foreman DV017 'foreman' is required in state 'running'",
    "3 finished_on DV017 'finished_on' is required in state 'finished'",
    "4 status IM003 'paused' is not an option (planned, running, finished)",
  ]);
  expect(r.inserted).toBe(0);
});

it('is for admins and for new records', async () => {
  await expect(load(FILE, { underWay: true }, office)).rejects.toThrow(/PE001/);
  await expect(load(FILE, { underWay: true, key: 'name' })).rejects.toThrow(/IM007.*new ones/);
});
