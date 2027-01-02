// SPDX-License-Identifier: AGPL-3.0-or-later
/** Whoever prepared a record does not approve it (D-318), whichever way they try. */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeEach, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx, type Doc, type RecordService } from './records.js';
import { createStandIns } from './stand-ins.js';
import { myApprovals } from './work.js';

const bill = `object: bill
title_field: name
fields:
  name: { type: text, required: true }
  checker: { type: link, to: user }
  state: { type: select, options: [open, sent, ok, paid], default: open, readonly: true }
permissions:
  clerk: [create, read, update]
  boss: [create, read, update]
workflow:
  field: state
  transitions:
    submit: { from: open, to: sent, roles: [clerk, boss] }
    back: { from: sent, to: open, roles: [clerk, boss] }
    approve: { from: sent, to: ok, roles: [boss], not_by: [created_by, submit, checker], approvals: 1 }
    pay: { from: ok, to: paid, roles: [boss], not_by: [approve], approvals: 2 }
`;

let db: Db;
let model: SpecModel;
let svc: RecordService;
let who: Record<string, Ctx>;
const id = (name: string) => who[name]!.userId!;

beforeEach(async () => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: bills\n' },
    { path: 'objects/bill.yaml', text: bill },
  ]);
  expect(r.diagnostics).toEqual([]);
  model = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  who = {};
  for (const [name, roles] of [
    ['clerk', ['clerk']],
    ['ada', ['boss']],
    ['bob', ['boss']],
    ['cem', ['boss']],
  ] as [string, string[]][]) {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(t.id, u.id, roles);
    who[name] = { tenantId: t.id, userId: u.id, roles };
  }
  svc = createRecordService(db, model);
}, 60_000);

const make = (name: string, values: object = {}): Promise<Doc> =>
  svc.insert(who[name]!, 'bill', { name: 'A', ...values });
const run = (name: string, d: Doc, t = 'approve', behalf?: string) =>
  svc.transition(who[name]!, 'bill', d.id, t, d.version, behalf ? { for: id(behalf) } : {});
const refused = (message: RegExp) =>
  expect.objectContaining({
    issues: [expect.objectContaining({ code: 'DV031', message: expect.stringMatching(message) })],
  }) as Error;
const away = (name: string, other: string) => {
  const today = new Date().toISOString().slice(0, 10);
  return createStandIns(db, model).set(who[name]!, { user: id(other), from: today, to: today });
};
const option = async (name: string, d: Doc, t = 'approve') =>
  (await svc.transitions(who[name]!, 'bill', d.id)).find((x) => x.name === t)!;

describe('my approvals', () => {
  it('come with the version and the other ways the caller may go from there', async () => {
    const d = await run('clerk', await make('clerk'), 'submit');
    const mine = (name: string) => myApprovals(db, model, svc, who[name]!).then((r) => r.list);
    expect(await mine('ada')).toEqual([
      {
        object: 'bill',
        record_id: d.id,
        title: 'A',
        transition: 'approve',
        version: d.version,
        others: ['back'],
      },
    ]);
    // Who sent it may take it back, which is no approval that waits for them.
    expect(await mine('clerk')).toEqual([]);
  });
});

describe('not_by', () => {
  it('stops whoever created the record, sent it on or is named by a field', async () => {
    const own = await run('clerk', await make('ada'), 'submit');
    await expect(run('ada', own)).rejects.toThrow(
      refused(/^you created it; it needs somebody else with role boss$/),
    );
    expect(await option('ada', own)).toMatchObject({
      allowed: false,
      blockers: [{ code: 'DV031', target: 'bill' }],
    });
    expect((await run('bob', own)).state).toBe('ok');

    const sent = await run('ada', await make('clerk'), 'submit');
    await expect(run('ada', sent)).rejects.toThrow(refused(/^you ran 'submit'/));
    // Sent back and sent again by somebody else: they still wrote the first one.
    const again = await run('clerk', await run('bob', sent, 'back'), 'submit');
    await expect(run('ada', again)).rejects.toThrow(refused(/^you ran 'submit'/));
    expect((await run('bob', again)).state).toBe('ok');

    const named = await run('clerk', await make('clerk', { checker: id('bob') }), 'submit');
    await expect(run('bob', named)).rejects.toThrow(refused(/^'checker' is you/));
    expect((await run('ada', named)).state).toBe('ok');
  });

  it('holds for a stand-in, in both directions', async () => {
    const own = await run('clerk', await make('ada'), 'submit');
    // Cem stands in for the one who wrote it: not on their behalf, but with their own eyes.
    await away('ada', 'cem');
    await expect(run('cem', own, 'approve', 'ada')).rejects.toThrow(
      refused(/^the person you stand in for created it/),
    );
    // The one who wrote it borrows nobody's name either, and is offered none.
    await away('bob', 'ada');
    await expect(run('ada', own, 'approve', 'bob')).rejects.toThrow(refused(/^you created it/));
    expect((await option('ada', own)).for).toBeUndefined();
    expect((await myApprovals(db, model, svc, who['ada']!)).list).toEqual([]);
    expect((await myApprovals(db, model, svc, who['cem']!)).list).toMatchObject([
      { transition: 'approve' },
    ]);
    // What a stand-in ran counts for both.
    const sent = await run('ada', await make('clerk'), 'submit', 'bob');
    await expect(run('ada', sent)).rejects.toThrow(refused(/^you ran 'submit'/));
    await expect(run('bob', sent)).rejects.toThrow(refused(/^you ran 'submit'/));
    expect((await run('cem', sent)).state).toBe('ok');
  });

  it('counts for each of several approvals, and asks for a person', async () => {
    const ok = await run('ada', await run('clerk', await make('clerk'), 'submit'));
    await expect(run('ada', ok, 'pay')).rejects.toThrow(refused(/^you ran 'approve'/));
    expect((await run('bob', ok, 'pay')).state).toBe('ok');
    expect((await run('cem', ok, 'pay')).state).toBe('paid');

    const other = await run('clerk', await make('clerk'), 'submit');
    const nobody: Ctx = { tenantId: who['ada']!.tenantId, roles: ['boss'] };
    await expect(
      svc.transition(nobody, 'bill', other.id, 'approve', other.version),
    ).rejects.toThrow(refused(/needs a person/));
    // Code of the app is nobody's second pair of eyes to check.
    const app: Ctx = { tenantId: who['ada']!.tenantId, userId: id('clerk') };
    expect((await svc.transition(app, 'bill', other.id, 'approve', other.version)).state).toBe(
      'ok',
    );
  });

  it('is not turned by what the same call writes', async () => {
    const own = await run('clerk', await make('clerk', { checker: id('ada') }), 'submit');
    await expect(
      svc.transition(who['ada']!, 'bill', own.id, 'approve', own.version, {
        values: { checker: null },
      }),
    ).rejects.toThrow(refused(/^'checker' is you/));
  });

  it('knows who took their own name out, alone or for somebody (faz-32/10)', async () => {
    const sent = await run('clerk', await make('clerk', { checker: id('ada') }), 'submit');
    await away('ada', 'bob');
    // The stand-in cannot write it away in the same call.
    await expect(
      svc.transition(who['bob']!, 'bill', sent.id, 'approve', sent.version, {
        for: id('ada'),
        values: { checker: null },
      }),
    ).rejects.toThrow(refused(/'checker' is the person you stand in for/));
    const free = await svc.update(who['ada']!, 'bill', sent.id, {
      checker: null,
      version: sent.version,
    });
    await expect(run('ada', free)).rejects.toThrow(refused(/you took the own name out/));
    await expect(run('bob', free, 'approve', 'ada')).rejects.toThrow(
      refused(/the person you stand in for took the own name out/),
    );
    expect((await option('ada', free)).allowed).toBe(false);
    // Somebody else corrected a wrong name: that one may approve.
    const other = await run('clerk', await make('clerk', { checker: id('cem') }), 'submit');
    const mended = await svc.update(who['clerk']!, 'bill', other.id, {
      checker: id('ada'),
      version: other.version,
    });
    expect((await run('cem', mended)).state).toBe('ok');
  });

  it('does not tell what a hidden field says', async () => {
    const def = model.objects.find((o) => o.name === 'bill')!;
    def.fields.find((f) => f.name === 'checker')!.read = ['clerk'];
    const sent = await run('clerk', await make('clerk', { checker: id('ada') }), 'submit');
    const { blockers } = await option('ada', sent);
    expect(JSON.stringify(blockers)).toMatch(/you had a hand in it/);
    expect(JSON.stringify(blockers)).not.toContain('checker');
  });
});
