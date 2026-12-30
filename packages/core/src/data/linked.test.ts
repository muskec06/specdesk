// SPDX-License-Identifier: AGPL-3.0-or-later
/** Row rules and `fetch` over links (D-278): the database and the check on one record agree. */
import { access, loadSpec, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { createLiveHub, maySee, type LiveEvent } from '../live/live.js';
import { applyMigration } from '../migrate/index.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/index.js';
import { createAssignments } from './assignments.js';
import { createComments } from './comments.js';
import { covers } from './linked.js';
import { createProposals } from './proposals.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { searchApp } from './search.js';
import { createTimeline } from './timeline.js';

const RULES = [
  'trainer.user=$user',
  'trainer.user[ne]=$user',
  'trainer.user[null]=true',
  'trainer.user[null]=false',
  'trainer.level[gte]=3',
  'trainer.level[in]=1,3',
  'trainer.level[ne]=3',
  'trainer.since=2026-01-02',
  'trainer.since[lt]=2026-01-02',
  'trainer.at=2026-01-02',
  'trainer.at[ne]=2026-01-02',
  'trainer.at[lte]=2026-01-02',
  'trainer.active=true',
  'trainer.active[ne]=true',
  'trainer.skills[has]=first_aid,fire',
  'trainer.kind[in]=staff,guest',
  'trainer.school.city=Bonn',
  'trainer.school.city[ne]=Bonn',
  'trainer.school.city[null]=true',
  'trainer.user=$user&title[ne]=Fire',
];

const model: SpecModel = (() => {
  const r = loadSpec([
    {
      path: 'app.yaml',
      text: `app: lk\ncurrency: EUR\nroles: [office, trainer, ${RULES.map((_, i) => `r${i}`).join(', ')}]\n`,
    },
    {
      path: 'objects/school.yaml',
      text: 'object: school\nfields:\n  city: text\n  fee: money\npermissions: { office: all }\n',
    },
    {
      path: 'objects/trainer.yaml',
      text: `object: trainer
title_field: name
fields:
  name: text
  user: { type: link, to: user }
  school: { type: link, to: school }
  level: int
  since: date
  at: datetime
  active: bool
  skills: { type: multiselect, options: [first_aid, fire, driving] }
  kind: { type: select, options: [staff, guest, other] }
permissions: { office: all, trainer: [read] }
`,
    },
    {
      path: 'objects/session.yaml',
      text: `object: session
title_field: title
search: [title]
fields:
  title: text
  trainer: { type: link, to: trainer }
  fee: { type: money, fetch: trainer.school.fee }
  total: { type: money, computed: fee * 2 }
  lines: { type: table, fields: { trainer: { type: link, to: trainer }, fee: { type: money, fetch: trainer.school.fee, required: true } } }
permissions:
  office: all
  trainer: { ops: [read, create, update], where: trainer.user=$user }
${RULES.map((w, i) => `  r${i}: { ops: [read], where: '${w}' }`).join('\n')}
`,
    },
  ]);
  expect(r.diagnostics).toEqual([]);
  return r.model!;
})();
const def: ObjectDef = model.objects.find((o) => o.name === 'session')!;

let db: Db;
let svc: RecordService;
const who = {} as Record<'office' | 'ann' | 'bo', Ctx & { userId: string }>;
const trainer: Record<string, string> = {};
const session: Record<string, string> = {};

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const tenantId = (await pf.createTenant('T')).id;
  for (const name of ['office', 'ann', 'bo'] as const) {
    const u = await pf.createUser({ email: `${name}@x.test` });
    const roles = [name === 'office' ? 'office' : 'trainer'];
    await pf.addMember(tenantId, u.id, roles);
    who[name] = { tenantId, userId: u.id, roles };
  }
  svc = createRecordService(db, model);
  const bonn = await svc.insert(who.office, 'school', { city: 'Bonn', fee: '100' });
  const none = await svc.insert(who.office, 'school', { fee: '7.50' });
  for (const [name, v] of Object.entries({
    ann: {
      user: who.ann.userId,
      school: bonn.id,
      level: 3,
      since: '2026-01-02',
      at: '2026-01-02T10:00:00Z',
      active: true,
      skills: ['fire'],
      kind: 'staff',
    },
    bo: { user: who.bo.userId, school: none.id, level: 1, since: '2026-01-01', kind: 'guest' },
    empty: {},
  }))
    trainer[name] = (await svc.insert(who.office, 'trainer', { name, ...v })).id;
  for (const [title, t] of [
    ['Safety', 'ann'],
    ['Fire', 'ann'],
    ['Driving', 'bo'],
    ['Open', 'empty'],
    ['Nobody', undefined],
  ] as const)
    session[title] = (
      await svc.insert(who.office, 'session', { title, trainer: t && trainer[t] })
    ).id;
});
afterAll(() => db.close());

const titles = async (ctx: Ctx) =>
  (await svc.list(ctx, 'session')).rows.map((r) => String(r['title'])).sort();

describe('row rules over links', () => {
  it('show the same rows in a list and on one record, whatever the operator', async () => {
    const seen: Record<string, string> = {};
    for (const [i, rule] of RULES.entries()) {
      const ctx = { ...who.ann, roles: [`r${i}`] };
      const listed = await titles(ctx);
      const one: string[] = [];
      for (const [title, id] of Object.entries(session)) {
        const doc = (await svc.get(who.office, 'session', id))!;
        if (await covers(db, def, access(def, ctx.roles, 'read'), doc, ctx)) one.push(title);
        expect(!!(await svc.get(ctx, 'session', id)), `${rule} ${title}`).toBe(
          listed.includes(title),
        );
      }
      expect(one.sort(), rule).toEqual(listed);
      seen[rule] = listed.join(' ');
    }
    expect(seen).toMatchObject({
      'trainer.user=$user': 'Fire Safety',
      'trainer.user[ne]=$user': 'Driving Nobody Open',
      'trainer.user[null]=true': 'Nobody Open',
      'trainer.level[in]=1,3': 'Driving Fire Safety',
      'trainer.at[ne]=2026-01-02': 'Driving Nobody Open',
      'trainer.skills[has]=first_aid,fire': 'Fire Safety',
      'trainer.school.city=Bonn': 'Fire Safety',
      'trainer.school.city[null]=true': 'Driving Nobody Open',
      'trainer.user=$user&title[ne]=Fire': 'Safety',
    });
  });

  it('a record without the loaded values meets no such rule', async () => {
    const { allows } = await import('@specdesk/spec');
    const doc = (await svc.get(who.office, 'session', session['Safety']!))!;
    const a = access(def, ['r1'], 'read');
    expect(allows(def, a, doc, { userId: who.bo.userId })).toBe(false);
    expect(allows(def, a, doc, { userId: who.bo.userId, assumeLinked: true })).toBe(true);
  });

  it('hold for what people ask over a link (D-355), and values stay inside', async () => {
    const asked = (ctx: Ctx, of: string) =>
      svc.list(ctx, 'session', { filter: { 'trainer.user': of } }).then((r) => r.total);
    expect(await asked(who.office, who.bo.userId)).toBeGreaterThan(0);
    expect(await asked(who.ann, who.ann.userId)).toBeGreaterThan(0);
    expect(await asked(who.ann, who.bo.userId)).toBe(0);
    // A role that sees the sessions by its rule, but no trainer, learns nothing of them.
    const blind: Ctx = { ...who.bo, roles: ['r0'] };
    expect((await svc.list(blind, 'session')).total).toBeGreaterThan(0);
    expect(await asked(blind, who.bo.userId)).toBe(0);
    // Over two links (D-362) the same: as many as a rule finds, and none past an object unread.
    const inBonn = (ctx: Ctx) =>
      svc.list(ctx, 'session', { filter: { 'trainer.school.city': 'Bonn' } }).then((r) => r.total);
    const byRule: Ctx = {
      ...who.office,
      roles: [`r${RULES.indexOf('trainer.school.city=Bonn')}`],
    };
    const found = (await svc.list(byRule, 'session')).total;
    expect(found).toBeGreaterThan(0);
    expect(await inBonn(who.office)).toBe(found);
    // A trainer reads their sessions and trainers, but no school.
    expect((await svc.list(who.ann, 'session')).total).toBeGreaterThan(0);
    expect(await inBonn(who.ann)).toBe(0);
    expect(await inBonn(blind)).toBe(0);
    await expect(
      svc.list(who.office, 'session', { filter: { 'trainer.school.nope': 'Bonn' } }),
    ).rejects.toThrow(/trainer\.school\.nope/);
    const doc = (await svc.get(who.ann, 'session', session['Safety']!))!;
    expect(Object.keys(doc).filter((k) => k.includes('.'))).toEqual([]);
  });

  it('hold for writing: no record outside, none moved outside', async () => {
    const { ann } = who;
    const mine = await svc.insert(ann, 'session', { title: 'Mine', trainer: trainer['ann'] });
    await expect(
      svc.insert(ann, 'session', { title: 'Theirs', trainer: trainer['bo'] }),
    ).rejects.toThrow(/PE004|outside/);
    await expect(
      svc.update(ann, 'session', mine.id, { version: 1, trainer: trainer['bo'] }),
    ).rejects.toThrow(/PE004|outside/);
    await expect(
      svc.update(ann, 'session', session['Driving']!, { version: 1, title: 'x' }),
    ).rejects.toThrow(/DA003/);
    await svc.update(ann, 'session', mine.id, { version: 1, title: 'Mine too' });
    await svc.remove(who.office, 'session', mine.id, 2);
  });

  it('hold for search, activity, comments, assignments and proposals', async () => {
    const { ann, bo, office } = who;
    const id = session['Safety']!;
    const found = async (ctx: Ctx) => JSON.stringify(await searchApp(svc, model, ctx, 'Safety'));
    expect(await found(ann)).toContain(id);
    expect(await found(bo)).not.toContain(id);

    const timeline = createTimeline(db, model);
    expect((await timeline.record(ann, 'session', id)).data.length).toBeGreaterThan(0);
    await expect(timeline.record(bo, 'session', id)).rejects.toThrow(/DA003/);

    const comments = createComments(db, model);
    await comments.add(ann, 'session', id, 'Bring a coat');
    await expect(comments.list(bo, 'session', id)).rejects.toThrow(/DA003/);

    const assignments = createAssignments(db, model);
    await assignments.assign(ann, 'session', id, { user: 'ann@x.test' });
    await expect(assignments.assign(ann, 'session', id, { user: 'bo@x.test' })).rejects.toThrow();

    const proposals = createProposals(db, model, {
      records: (tx) => createRecordService(tx, model),
      comments: (tx) => createComments(tx, model),
    });
    await proposals.propose(office, {
      object: 'session',
      operation: 'update',
      id,
      values: { title: 'Safety first' },
      version: 1,
      reason: 'clearer',
    });
    expect((await proposals.list(ann)).length).toBe(1);
    expect((await proposals.list(bo)).length).toBe(0);
  });

  it('live updates reach who sees the record before or after', async () => {
    const hub = createLiveHub(db);
    const events: LiveEvent[] = [];
    const stop = await hub.subscribe((e) => void events.push(e));
    const doc = (await svc.get(who.office, 'session', session['Open']!))!;
    await svc.update(who.office, 'session', doc.id, {
      version: doc.version,
      trainer: trainer['bo'],
    });
    await vi.waitFor(() => expect(events.length).toBeGreaterThan(0));
    stop();
    await hub.close();
    expect(maySee(model, who.bo, events[0]!)).toBe(true);
    expect(maySee(model, who.ann, events[0]!)).toBe(false);
  });
});

describe('fetch over two links', () => {
  it('fills the record and its rows, before computing', async () => {
    const doc = await svc.insert(who.office, 'session', {
      title: 'F',
      trainer: trainer['ann'],
      lines: [{ trainer: trainer['bo'] }, { trainer: trainer['ann'], fee: '3' }],
    });
    expect(doc).toMatchObject({ fee: '100.0000', total: '200.0000' });
    expect((doc['lines'] as { fee: string }[]).map((l) => l.fee)).toEqual(['7.5000', '3.0000']);
  });

  it('stays empty when a link on the way is, and says so when it is required', async () => {
    const doc = await svc.insert(who.office, 'session', { title: 'E', trainer: trainer['empty'] });
    expect(doc['fee']).toBeNull();
    await expect(
      svc.insert(who.office, 'session', { title: 'E', lines: [{ trainer: trainer['empty'] }] }),
    ).rejects.toThrow(/nothing to fetch from trainer\.school\.fee/);
  });
});
