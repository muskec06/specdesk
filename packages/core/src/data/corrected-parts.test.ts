// SPDX-License-Identifier: AGPL-3.0-or-later
/** What goes along when a record with parts is corrected: the rows as they stand (faz-45/01c). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeAll, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import type { Hooks } from '../hooks/types.js';
import { exportRows } from './export.js';
import { importRows, parseCsv, type CsvRow } from './import.js';
import { createEraser } from './erase.js';
import { createTimeline } from './timeline.js';
import { findStrays } from '../migrate/strays.js';
import { parseQuery } from './query.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';

const files = (task = '') => [
  { path: 'app.yaml', text: 'app: bureau\n' },
  {
    path: 'objects/job.yaml',
    text: `object: job
fields:
  job: text
  state: { type: select, options: [open, closed], default: open, readonly: true }
workflow:
  field: state
  amend: { from: [closed], roles: [lead, worker] }
  locked: [closed]
  transitions: { close: { from: open, to: closed, roles: [lead, worker] } }
permissions:
  lead: all
  worker: { ops: [read, create, update, delete], where: task.worker=$user }
`,
  },
  {
    path: 'objects/task.yaml',
    text: `object: task
fields:
  job: { type: link, to: job, belongs: true }
  worker: { type: link, to: user }
  room: text
  phone: { type: text, personal: true }
  after: { type: link, to: task }
  before: { type: link, to: task }
  code: { type: text, unique: true }
  stage: { type: select, options: [new, checked, paid], default: new, readonly: true }
${task}workflow:
  field: stage
  transitions:
    check: { from: new, to: checked, roles: [lead, worker] }
    pay: { from: checked, to: paid, roles: [lead], not_by: [check] }
checks:
  free: { none: task, where: 'room={room}', message: The room is taken }
permissions:
  lead: all
  worker: { ops: [read, update], only: own }
`,
  },
];

let db: Db;
let model: SpecModel;
let svc: RecordService;
let lead: Ctx;
let boss: Ctx;
let wil: Ctx;
let hooks = 0;

beforeAll(async () => {
  const r = loadSpec(files());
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
  [lead, boss, wil] = [
    await as('lead', 'lead'),
    await as('boss', 'lead'),
    await as('wil', 'worker'),
  ];
  const count = () => {
    hooks++;
  };
  const reg = new Map([['task', { before_save: count, after_save: count }]]);
  svc = createRecordService(db, model, { hooks: reg as unknown as Hooks });
}, 60_000);

const tasks = async (ctx: Ctx, job: string) =>
  (await svc.list(ctx, 'task', { where: [{ field: 'job', op: 'eq', value: job }] })).rows;

it('keeps whose they are and who did what, and asks no rule or hook again', async () => {
  const j = await svc.insert(lead, 'job', {});
  // Made by the worker, in a room only one may have.
  const a = await svc.insert({ ...wil, roles: ['lead'] }, 'task', {
    job: j.id,
    worker: wil.userId,
    room: 'A1',
    phone: '555',
    code: 'X',
  });
  const b = await svc.insert(lead, 'task', { job: j.id, after: a.id });
  await svc.update(lead, 'task', a.id, { before: b.id, version: a.version });
  await svc.transition(lead, 'task', a.id, 'check', undefined);
  const closed = await svc.transition(wil, 'job', j.id, 'close', undefined);
  const ran = hooks;
  // The worker may correct it: the rule asks the parts, which are there by then.
  const next = await svc.amend(wil, 'job', j.id, closed.version);
  expect(hooks).toBe(ran);
  const all = await tasks(lead, next.id);
  const copy = all.find((x) => x['room'] === 'A1')!;
  const other = all.find((x) => x.id !== copy.id)!;
  expect(copy).toMatchObject({ created_by: wil.userId, code: null, stage: 'checked' });
  expect([copy['before'], other['after']]).toEqual([other.id, copy.id]);
  expect((await tasks(wil, next.id)).map((x) => x.id)).toEqual([copy.id]);
  // Whoever checked the first one does not pay the copy, however often it is corrected.
  await expect(svc.transition(lead, 'task', copy.id, 'pay', undefined)).rejects.toThrow(/DV031/);
  const again = await svc.transition(lead, 'job', next.id, 'close', undefined);
  const third = await svc.amend(lead, 'job', next.id, again.version);
  const last = (await tasks(lead, third.id)).find((x) => x['room'] === 'A1')!;
  await expect(svc.transition(lead, 'task', last.id, 'pay', undefined)).rejects.toThrow(/DV031/);
  const [entry] = await svc.history(lead, 'task', last.id);
  expect(Object.keys(entry!.changes).filter((k) => k.startsWith('_'))).toEqual([]);
  // Erasing what a copy says of a person does not free whoever checked it, and no tool shows the link.
  expect(await findStrays(db, model)).toEqual([]);
  const admin = { ...lead, roles: ['lead', 'admin'] };
  const told = await createTimeline(db, model).record(admin, 'task', last.id);
  expect(JSON.stringify(told)).toContain(last.id);
  expect(JSON.stringify(told)).not.toContain('_copy_of');
  await createEraser(db, model).eraseRecord(lead.tenantId, 'task', last.id, async () => true);
  await expect(svc.transition(lead, 'task', last.id, 'pay', undefined)).rejects.toThrow(/DV031/);
  expect((await svc.transition(boss, 'task', last.id, 'pay', undefined))['stage']).toBe('paid');
  // The room is asked of those that count: free once the one that counts has left it.
  const late = (await svc.get(lead, 'task', last.id))!;
  await svc.update(lead, 'task', last.id, { room: null, version: late.version });
  const k = await svc.insert(lead, 'job', {});
  await svc.insert(lead, 'task', { job: k.id, room: 'A1' });
});

it('is seen in the trash by those whose part went along, and brought back by them', async () => {
  const j = await svc.insert(lead, 'job', {});
  await svc.insert(lead, 'task', { job: j.id, worker: wil.userId });
  const seen = async (deleted: boolean) =>
    (await svc.list(wil, 'job', deleted ? { deleted } : {})).rows.map((x) => x.id).includes(j.id);
  expect(await seen(false)).toBe(true);
  await svc.remove(wil, 'job', j.id);
  expect([await seen(false), await seen(true)]).toEqual([false, true]);
  await svc.restore(wil, 'job', j.id);
  expect(await seen(false)).toBe(true);
});

it('an export says what was replaced, and only what counts can be asked for', async () => {
  const j = await svc.insert(lead, 'job', { job: 'Roof' });
  await svc.insert(lead, 'task', { job: j.id, room: 'R1' });
  const closed = await svc.transition(lead, 'job', j.id, 'close', undefined);
  const next = await svc.amend(lead, 'job', j.id, closed.version);
  const file = async (object: string, q: string) => {
    const def = model.objects.find((o) => o.name === object)!;
    const r = parseQuery(def, new URLSearchParams(q));
    if (Array.isArray(r)) throw new Error(r[0]!.message);
    let out = '';
    for await (const c of exportRows(svc, model, lead, object, r, { format: 'csv' })) out += c;
    return out.trim().split('\r\n');
  };
  const both = await file('job', 'job=Roof');
  expect(both[0]).toMatch(/,Replaced by$/);
  expect(both.slice(1).filter((l) => l.endsWith(`,${next.record_name}`))).toHaveLength(1);
  expect(await file('job', 'job=Roof&_current=true')).toHaveLength(2);
  expect(await file('task', 'room=R1')).toHaveLength(3);
  expect(await file('task', 'room=R1&_current=true')).toHaveLength(2);
  // What an export wrote is read again.
  const back = await importRows(
    db,
    model,
    (tx) => createRecordService(tx, model),
    lead,
    'job',
    parseCsv(both.join('\n')) as CsvRow[],
    { dryRun: true },
  );
  expect(back.issues).toEqual([]);
});

it('check refuses a part whose copy could not stand beside it', () => {
  const said = (task: string) =>
    loadSpec(files(task)).diagnostics.map((d) => `${d.code} ${d.message}`);
  expect(said('  number: { type: text, unique: true, required: true }\n')).toEqual([
    "SD063 'job' can be corrected, and its copy of 'task' would need the same 'number'",
  ]);
  expect(said('unique: [[room, worker]]\n')).toEqual([
    "SD063 'job' can be corrected, and its copy of 'task' would have the same room, worker",
  ]);
  expect(said('unique: [[job, room]]\n')).toEqual([]);
});
