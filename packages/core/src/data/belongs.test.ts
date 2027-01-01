// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records that are a part of another one (`belongs`, D-403), and deletion of what is needed. */
import { currentOnly, loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { parseAggregate } from './aggregate.js';
import { parseQuery } from './query.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';

const files: Record<string, string> = {
  'app.yaml': 'app: bureau\n',
  'objects/person.yaml': `object: person
fields:
  name: { type: text, required: true }
  words: { type: int, sum: line.words }
title_field: name
permissions: { clerk: all, worker: [read] }
`,
  'objects/job.yaml': `object: job
fields:
  name: { type: text, required: true }
  state: { type: select, options: [open, paid], default: open, readonly: true }
  words: { type: int, sum: line.words }
  charged: { type: int, sum: fee.amount, where: paid=false }
  settled: { type: int, sum: fee.amount, where: paid=true }
  open_fee: { type: int, computed: charged - settled, min: 0 }
title_field: name
permissions:
  clerk: all
  worker: { ops: [read], where: name=Shared }
  seller: { ops: [read, update], where: name=Mine }
  reader: [read]
  boss: [read, delete]
workflow:
  field: state
  locked: [paid]
  transitions:
    pay: { from: open, to: paid, roles: [clerk] }
    reopen: { from: paid, to: open, roles: [clerk] }
  amend: { from: [paid] }
`,
  'objects/line.yaml': `object: line
fields:
  text: { type: text, required: true }
  words: { type: int, default: 0 }
  job: { type: link, to: job, required: true, belongs: true }
  who: { type: link, to: person, required: true }
  who_name: { type: text, fetch: who.name, live: true }
  job_state: { type: text, fetch: job.state, live: true }
title_field: text
permissions: { clerk: all, worker: all }
`,
  'objects/fee.yaml': `object: fee
fields:
  code: { type: text, unique: true }
  amount: { type: int, default: 0 }
  paid: { type: bool, default: false }
  job: { type: link, to: job, required: true, belongs: true }
  line: { type: link, to: line }
  first: { type: link, to: fee }
  state: { type: select, options: [new, done], default: new, readonly: true }
permissions: { clerk: all }
workflow:
  field: state
  locked: [done]
  transitions: { finish: { from: new, to: done }, again: { from: done, to: new } }
  amend: { from: [done] }
`,
  'objects/tag.yaml': `object: tag
fields:
  job: { type: link, to: job, belongs: true }
  line: { type: link, to: line, required: true }
permissions: { clerk: all }
`,
  'objects/note.yaml': `object: note
fields:
  text: { type: text, required: true }
  line: { type: link, to: line }
  rows:
    type: table
    fields:
      person: { type: link, to: person, required: true }
permissions: { clerk: all }
`,
};
const load = (over: Record<string, string> = {}) =>
  loadSpec(Object.entries({ ...files, ...over }).map(([path, text]) => ({ path, text })));

let db: Db;
let model: SpecModel;
let svc: RecordService;
let clerk: Ctx;
let worker: Ctx;
let seller: Ctx;
let boss: Ctx;

beforeAll(async () => {
  const loaded = load();
  if (!loaded.model) throw new Error(JSON.stringify(loaded.diagnostics));
  model = loaded.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const as = async (role: string): Promise<Ctx> => {
    const u = await pf.createUser({ email: `${role}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    return { tenantId: t.id, userId: u.id, roles: [role] };
  };
  [clerk, worker, seller] = [await as('clerk'), await as('worker'), await as('seller')];
  boss = await as('boss');
  seller = { ...seller, roles: ['seller', 'reader'] };
  svc = createRecordService(db, model);
}, 60_000);

const trustedClerk = (): Ctx => ({ tenantId: clerk.tenantId, userId: clerk.userId! });

async function job(name: string) {
  const who = await svc.insert(clerk, 'person', { name: `P ${name}` });
  const j = await svc.insert(clerk, 'job', { name });
  const line = (text: string, words: number) =>
    svc.insert(clerk, 'line', { text, words, job: j.id, who: who.id });
  return { who, j, a: await line(`${name} a`, 10), b: await line(`${name} b`, 5), line };
}
const fails = (p: Promise<unknown>, code: string, message?: string) =>
  expect(p).rejects.toMatchObject({ code, ...(message ? { message } : {}) });

describe('a record that belongs to another one', () => {
  it('is closed with it, by name and state, and open again with it', async () => {
    const { j, a, line } = await job('J1');
    const other = await svc.insert(clerk, 'job', { name: 'Free' });
    const paid = await svc.transition(clerk, 'job', j.id, 'pay', j.version);
    const why = "line DA019 locked with job J1 in state 'paid'";
    await fails(svc.update(clerk, 'line', a.id, { words: 99, version: a.version }), 'DA019', why);
    await fails(svc.update(clerk, 'line', a.id, { job: other.id, version: a.version }), 'DA019');
    await fails(svc.remove(clerk, 'line', a.id), 'DA019', why);
    await fails(line('late', 1), 'DA019', why);
    // Who may not read the job is not told which one it is.
    await fails(
      svc.update(worker, 'line', a.id, { words: 99, version: a.version }),
      'DA019',
      'line DA019 locked with a job',
    );
    // Code of the app still writes.
    const { roles: _, ...code } = clerk;
    void _;
    const auto = await svc.update(code, 'line', a.id, { words: 11, version: a.version });
    await svc.transition(clerk, 'job', j.id, 'reopen', paid.version);
    expect(
      await svc.update(clerk, 'line', a.id, { words: 12, version: auto.version }),
    ).toMatchObject({ words: 12 });
  });

  it('does not come into a closed record from an open one', async () => {
    const x = await job('J2');
    const y = await job('J3');
    await svc.transition(clerk, 'job', x.j.id, 'pay', x.j.version);
    await fails(
      svc.update(clerk, 'line', y.a.id, { job: x.j.id, version: y.a.version }),
      'DA019',
      "line DA019 locked with job J2 in state 'paid'",
    );
  });

  it('keeps its copies while closed, but for those of the record itself, and catches up', async () => {
    const { j, a, who } = await job('J4');
    const paid = await svc.transition(clerk, 'job', j.id, 'pay', j.version);
    await svc.update(clerk, 'person', who.id, { name: 'New name', version: who.version });
    expect(await svc.get(clerk, 'line', a.id)).toMatchObject({
      who_name: 'P J4',
      job_state: 'paid',
    });
    await svc.transition(clerk, 'job', j.id, 'reopen', paid.version);
    expect(await svc.get(clerk, 'line', a.id)).toMatchObject({
      who_name: 'New name',
      job_state: 'open',
    });
  });

  it('is deleted and restored with it, and what was deleted before stays so', async () => {
    const { j, a, b } = await job('J5');
    await svc.remove(clerk, 'line', b.id);
    await svc.remove(clerk, 'job', j.id);
    expect(await svc.get(clerk, 'line', a.id)).toBeUndefined();
    await expect(svc.restore(clerk, 'line', a.id)).rejects.toMatchObject({
      issues: [{ code: 'DV024', target: 'line.job' }],
    });
    expect(await svc.restore(clerk, 'job', j.id)).toMatchObject({ words: 10 });
    expect(await svc.get(clerk, 'line', a.id)).toMatchObject({ text: 'J5 a' });
    expect(await svc.get(clerk, 'line', b.id)).toBeUndefined();
  });

  it('a corrected record closes what belonged to the one before', async () => {
    const { j, a } = await job('J6');
    const paid = await svc.transition(clerk, 'job', j.id, 'pay', j.version);
    await svc.amend(clerk, 'job', j.id, paid.version);
    await fails(svc.remove(clerk, 'line', a.id), 'DA019', 'line DA019 locked with job J6');
  });
});

describe('deleting what others need', () => {
  it('is refused for required links, with how many and which', async () => {
    const { who } = await job('J7');
    await fails(
      svc.remove(clerk, 'person', who.id),
      'DA025',
      'person DA025 needed by 2 line: J7 a, J7 b',
    );
    const p = await svc.insert(clerk, 'person', { name: 'Q' });
    const n = await svc.insert(clerk, 'note', { text: 'N', rows: [{ person: p.id }] });
    await fails(svc.remove(clerk, 'person', p.id), 'DA025');
    await svc.remove(clerk, 'note', n.id);
    await svc.remove(clerk, 'person', p.id);
  });

  it('is fine where the link may be empty', async () => {
    const { a } = await job('J8');
    await svc.insert(clerk, 'note', { text: 'N', line: a.id });
    await svc.remove(clerk, 'line', a.id);
  });
});

describe('what goes along, seen closely (review of faz-45/01)', () => {
  it('a limit on totals holds for the whole, not on the way there', async () => {
    const { j } = await job('K1');
    await svc.insert(clerk, 'fee', { job: j.id, amount: 10 });
    await svc.insert(clerk, 'fee', { job: j.id, amount: 10, paid: true });
    expect(await svc.get(clerk, 'job', j.id)).toMatchObject({ charged: 10, open_fee: 0 });
    await svc.remove(clerk, 'job', j.id);
    expect(await svc.restore(clerk, 'job', j.id)).toMatchObject({ settled: 10, open_fee: 0 });
  });

  it('a part locked by its own state keeps the whole; a corrected one goes along', async () => {
    const { j } = await job('K2');
    const f = await svc.insert(clerk, 'fee', { job: j.id, code: 'F', amount: 1 });
    const done = await svc.transition(clerk, 'fee', f.id, 'finish', f.version);
    await fails(
      svc.remove(clerk, 'job', j.id),
      'DA019',
      `fee DA019 its fee ${f.record_name} is locked in state 'done'`,
    );
    await fails(svc.remove(boss, 'job', j.id), 'DA019', 'fee DA019 a part of it is locked');
    const next = await svc.amend(clerk, 'fee', f.id, done.version);
    const { roles: _, ...code } = clerk;
    void _;
    await svc.remove(code, 'job', j.id);
    await svc.restore(clerk, 'job', j.id);
    expect(await svc.get(clerk, 'fee', f.id)).toMatchObject({ replaced_by: next.id });
    expect(await svc.get(clerk, 'fee', next.id)).toMatchObject({ amends: f.id });
  });

  it('a clash of a part is told in the words of who asked', async () => {
    const { j } = await job('K3');
    await svc.insert(clerk, 'fee', { job: j.id, code: 'SECRET' });
    await svc.remove(clerk, 'job', j.id);
    const other = await job('K4');
    await svc.insert(clerk, 'fee', { job: other.j.id, code: 'SECRET' });
    const e = (await svc.restore(boss, 'job', j.id).catch((x: unknown) => x)) as {
      issues: { code: string }[];
    };
    expect(e.issues.map((i) => i.code)).toEqual(['DV023']);
    expect(JSON.stringify(e.issues)).not.toMatch(/SECRET|used by \S*-/);
    expect(await svc.get(clerk, 'job', j.id)).toBeUndefined();
  });

  it('parts that need each other are no obstacle, others that need a part are', async () => {
    const { j, a } = await job('K5');
    const t = await svc.insert(clerk, 'tag', { job: j.id, line: a.id });
    await fails(svc.remove(clerk, 'line', a.id), 'DA025');
    await svc.remove(clerk, 'job', j.id);
    await svc.restore(clerk, 'job', j.id);
    await svc.update(clerk, 'tag', t.id, { job: null, version: t.version + 2 });
    await fails(svc.remove(clerk, 'job', j.id), 'DA025');
  });
});

it('a corrected record takes its parts along, and everything counts them once (faz-45/01c)', async () => {
  const { j, a, who } = await job('L1');
  const t = await svc.insert(clerk, 'tag', { job: j.id, line: a.id });
  const fee = await svc.insert(clerk, 'fee', { job: j.id, code: 'L', amount: 4 });
  const done = await svc.transition(clerk, 'fee', fee.id, 'finish', fee.version);
  expect(done['state']).toBe('done');
  const words = async () => {
    const r = await svc.aggregate(clerk, 'line', {
      measures: [{ fn: 'sum', field: 'words' }],
      where: [{ field: 'who', op: 'eq', value: who.id }],
    });
    return [Number(r[0]?.values[0] ?? 0), (await svc.get(clerk, 'person', who.id))!['words']];
  };
  expect(await words()).toEqual([15, 15]);
  const paid = await svc.transition(clerk, 'job', j.id, 'pay', j.version);
  const next = await svc.amend(clerk, 'job', j.id, paid.version);
  expect(next).toMatchObject({ words: 15, charged: 4, state: 'open' });
  expect(await words()).toEqual([15, 15]);
  const of = async (object: string, id: string) =>
    (await svc.list(clerk, object, { where: [{ field: 'job', op: 'eq', value: id }] })).rows;
  const lines = await of('line', next.id);
  expect(lines.map((l) => l['text']).sort()).toEqual(['L1 a', 'L1 b']);
  // The state stays, a value only one may have does not, and a part that links to a part follows.
  expect(await of('fee', next.id)).toMatchObject([{ amount: 4, state: 'done', code: null }]);
  const [tag] = await of('tag', next.id);
  expect(tag!['line']).toBe(lines.find((l) => l['text'] === 'L1 a')!.id);
  expect(await of('tag', j.id)).toMatchObject([{ id: t.id }]);
  expect(await svc.get(clerk, 'job', j.id)).toMatchObject({ words: 15, charged: 4 });
  // Boards and tiles ask for what counts.
  const now = await svc.list(clerk, 'line', {
    where: [{ field: 'who', op: 'eq', value: who.id }],
    current: true,
  });
  expect(now.rows.map((l) => l['job'])).toEqual([next.id, next.id]);
  // Back to the one before.
  await svc.remove(trustedClerk(), 'job', next.id);
  expect(await words()).toEqual([15, 15]);
  await svc.restore(clerk, 'job', next.id);
  expect(await words()).toEqual([15, 15]);
  expect(
    currentOnly(
      model.objects.find((o) => o.name === 'line')!,
      '',
    ),
  ).toBe('_current=true');
});

it('a record outside the rows one may write is not "not found"', async () => {
  const { j } = await job('J9');
  await fails(
    svc.update(seller, 'job', j.id, { name: 'X', version: j.version }),
    'PE004',
    'job PE004 the record is outside the rows you may update',
  );
  // What they do not read stays unknown.
  await fails(svc.update(worker, 'person', j.id, { name: 'X', version: 1 }), 'PE001');
});

it('check says where belongs does not fit', () => {
  const said = (over: Record<string, string>) =>
    load(over)
      .diagnostics.filter((d) => d.code === 'SD063')
      .map((d) => d.message);
  const note = (rest: string) => ({
    'objects/note.yaml': `object: note\nfields:\n  text: text\n${rest}permissions: { clerk: all }\n`,
  });
  expect(said({})).toEqual([]);
  expect(said(note('  line: { type: link, to: line, belongs: true }\n'))).toEqual([
    "'line' belongs to another record itself",
  ]);
  expect(said(note('  up: { type: link, to: note, belongs: true }\n'))).toEqual([
    'a record cannot belong to one of its own kind',
  ]);
  expect(
    said(
      note(
        '  a: { type: link, to: job, belongs: true }\n  b: { type: link, to: person, belongs: true }\n',
      ),
    ),
  ).toEqual(["'note' belongs to one record only"]);
  expect(
    said(note('  t: { type: table, fields: { j: { type: link, to: job, belongs: true } } }\n')),
  ).toEqual(['a row of a table belongs to its record already']);
});

it('the word for what counts is taken by lists and reports', () => {
  const line = model.objects.find((o) => o.name === 'line')!;
  const asked = (q: string) => parseQuery(line, new URLSearchParams(q));
  expect(asked('_current=true&words[gt]=1')).toMatchObject({ current: true });
  expect(asked('_current=no')).toMatchObject([{ code: 'QL004', target: '_current' }]);
  const r = parseAggregate(line, new URLSearchParams('_current=true&count'));
  expect(r).toMatchObject({ measures: [{ fn: 'count' }] });
});
