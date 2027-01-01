// SPDX-License-Identifier: AGPL-3.0-or-later
/** Permissions by row value (faz-17/04b1, D-195): no read path shows a row outside the rule. */
import { access, allows, loadSpec, type ReportViewDef, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { createFileService } from '../files/service.js';
import { memoryStore } from '../files/store.js';
import { createLiveHub, maySee, type LiveEvent } from '../live/live.js';
import { applyMigration } from '../migrate/index.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/index.js';
import { createAssignments } from './assignments.js';
import { createComments } from './comments.js';
import { exportRows } from './export.js';
import { createProposals } from './proposals.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { runReport } from './report.js';
import { searchApp } from './search.js';
import { createTimeline } from './timeline.js';
import { uuidv7 } from './uuid.js';

const model: SpecModel = (() => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: rr\nroles: [reader, writer, mover, lead, both]\n' },
    {
      path: 'objects/article.yaml',
      text: `object: article
title_field: title
search: [title, body]
fields:
  title: { type: text, required: true }
  body: longtext
  status: { type: select, options: [draft, published], default: draft }
  rank: int
  price: { type: decimal, scale: 2 }
  due: date
  at: datetime
  flag: bool
  owner: { type: link, to: user }
  file: attachment
permissions:
  reader: { ops: [read], where: status=published }
  writer: { ops: [read, create, update], where: status=draft&owner=$user }
  both: { ops: [read, update, delete], only: own, where: 'rank[gte]=5' }
  lead: all
`,
    },
    {
      path: 'objects/ref.yaml',
      text: `object: ref
fields:
  article: { type: link, to: article }
  copied: { type: longtext, fetch: article.body }
  note: text
permissions:
  reader: all
  lead: all
`,
    },
    {
      path: 'objects/job.yaml',
      text: `object: job
fields:
  state: { type: select, options: [open, done], default: open, readonly: true }
workflow:
  field: state
  transitions:
    finish: { from: open, to: done, roles: [mover] }
permissions:
  mover: { ops: [read, update], where: state=open }
  lead: all
`,
    },
    {
      path: 'views/article.yaml',
      text: 'object: article\nviews:\n  sums:\n    type: report\n    group_by: status\n    measures: [count]\n    totals: true\n',
    },
  ]);
  expect(r.diagnostics).toEqual([]);
  return r.model!;
})();
const def = model.objects.find((o) => o.name === 'article')!;

let db: Db;
let svc: RecordService;
let tenantId: string;
const who = {} as Record<'reader' | 'writer' | 'mover' | 'lead' | 'both', Ctx & { userId: string }>;
let draft: string;
let shown: string;

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  tenantId = (await pf.createTenant('T')).id;
  for (const role of ['reader', 'writer', 'mover', 'lead', 'both'] as const) {
    const u = await pf.createUser({ email: `${role}@x.test` });
    await pf.addMember(tenantId, u.id, [role]);
    who[role] = { tenantId, userId: u.id, roles: [role] };
  }
  svc = createRecordService(db, model);
  draft = (await svc.insert(who.lead, 'article', { title: 'Secret plan', body: 'hush' })).id;
  shown = (await svc.insert(who.lead, 'article', { title: 'Early title', body: 'help' })).id;
  await svc.update(who.lead, 'article', shown, {
    version: 1,
    title: 'Help page',
    status: 'published',
  });
});
afterAll(() => db.close());

const missing = /DA003/;

describe('reading through a where rule', () => {
  it('get, list, filters, aggregates, reports and exports', async () => {
    const r = who.reader;
    expect(await svc.get(r, 'article', draft)).toBeUndefined();
    expect((await svc.get(r, 'article', shown))!['title']).toBe('Help page');
    expect((await svc.list(r, 'article')).total).toBe(1);
    const filter = { status: 'draft' };
    expect(await svc.list(r, 'article', { filter })).toEqual({ rows: [], total: 0 });
    expect(await svc.aggregate(r, 'article', { measures: [{ fn: 'count' }] })).toMatchObject([
      { values: [1] },
    ]);
    const view = model.views!.find((v) => v.name === 'sums') as ReportViewDef;
    expect(await runReport(svc, r, def, view)).toMatchObject({
      rows: [{ keys: ['published'], values: [1] }],
      totals: [1],
    });
    let csv = '';
    const o = { format: 'csv', headers: 'names', lang: 'en' } as const;
    for await (const part of exportRows(svc, model, r, 'article', {}, o)) csv += part;
    expect(csv).toContain('Help page');
    expect(csv).not.toContain('Secret');
  });

  it('search', async () => {
    expect(await searchApp(svc, model, who.reader, 'secret')).toEqual([]);
    expect(await searchApp(svc, model, who.reader, 'help')).toMatchObject([{ total: 1 }]);
  });

  it('history, timeline, comments and assignments', async () => {
    const r = who.reader;
    const t = createTimeline(db, model);
    await expect(svc.history(r, 'article', draft)).rejects.toThrow(missing);
    await expect(t.record(r, 'article', draft)).rejects.toThrow(missing);
    await expect(createComments(db, model).list(r, 'article', draft)).rejects.toThrow(missing);
    await expect(createAssignments(db, model).list(r, 'article', draft)).rejects.toThrow(missing);
    // The shown record does not tell what it said while it was a draft.
    const ideas = createProposals(db, model, {
      records: (tx) => createRecordService(tx, model),
      comments: (tx) => createComments(tx, model),
    });
    await ideas.propose(who.lead, {
      object: 'article',
      operation: 'update',
      id: shown,
      version: 2,
      values: { title: 'Planned title' },
      reason: 'later',
    });
    for (const text of [
      JSON.stringify(await svc.history(r, 'article', shown)),
      JSON.stringify(await t.record(r, 'article', shown)),
      JSON.stringify(await t.object(r, 'article')),
      JSON.stringify(await ideas.list(r)),
    ])
      expect(text).not.toMatch(/Early title|Planned title|Secret plan/);
    const all = await t.object(r, 'article');
    expect(new Set(all.data.map((e) => e.record_id))).toEqual(new Set([shown]));
    // Someone without a rule still sees both.
    expect(JSON.stringify(await t.object(who.lead, 'article'))).toMatch(/Early title/);
    expect(JSON.stringify(await svc.history(who.lead, 'article', shown))).toMatch(/Early title/);
  });

  it('proposals for records outside the rule', async () => {
    const ideas = createProposals(db, model, {
      records: (tx) => createRecordService(tx, model),
      comments: (tx) => createComments(tx, model),
    });
    const base = { object: 'article', reason: 'x' };
    const p = await ideas.propose(who.lead, {
      ...base,
      operation: 'insert',
      values: { title: 'New secret' },
    });
    await ideas.propose(who.lead, {
      ...base,
      operation: 'update',
      id: draft,
      version: 1,
      values: { title: 'Other' },
    });
    expect(await ideas.list(who.reader)).toEqual([]);
    await expect(ideas.get(who.reader, p.id)).rejects.toThrow('PL024');
    // A writer may create only drafts of their own, so this one is not theirs to decide.
    expect(await ideas.list(who.writer)).toEqual([]);
    expect((await ideas.list(who.lead)).length).toBeGreaterThanOrEqual(2);
  });

  it('files', async () => {
    const files = createFileService(model, svc, memoryStore());
    const input = { name: 'a.txt', type: 'text/plain', data: new TextEncoder().encode('hi') };
    const doc = await files.upload(who.lead, 'article', draft, 'file', input);
    const id = (doc['file'] as { id: string }).id;
    expect(await files.download(who.lead, 'article', draft, 'file', id)).toBeTruthy();
    await expect(files.download(who.reader, 'article', draft, 'file', id)).rejects.toThrow();
  });

  it('live updates, also when a record enters or leaves the rows', async () => {
    const hub = createLiveHub(db);
    const seen: LiveEvent[] = [];
    const off = await hub.subscribe((e) => seen.push(e));
    const a = await svc.insert(who.lead, 'article', { title: 'L', body: 'hidden text' });
    await svc.update(who.lead, 'article', a.id, { version: 1, body: 'x' });
    await svc.update(who.lead, 'article', a.id, { version: 2, status: 'published' });
    await createComments(db, model).add(who.lead, 'article', a.id, 'Hi');
    await svc.update(who.lead, 'article', a.id, { version: 3, status: 'draft' });
    await svc.remove(who.lead, 'article', a.id);
    await vi.waitFor(() => expect(seen).toHaveLength(6));
    off();
    await hub.close();
    const sees = (c: Ctx) => seen.map((e) => maySee(model, c, e));
    expect(sees(who.reader)).toEqual([false, false, true, true, true, false]);
    expect(sees(who.lead)).toEqual([true, true, true, true, true, true]);
    expect(JSON.stringify(seen)).not.toContain('hidden text');
  });

  it('links and link keys: only records the user may read', async () => {
    const r = who.reader;
    await expect(svc.insert(r, 'ref', { article: draft })).rejects.toThrow('DV010');
    await expect(svc.insert(r, 'ref', { article: 'Secret plan' })).rejects.toThrow('DV019');
    expect((await svc.insert(r, 'ref', { article: 'Help page' }))['copied']).toBe('help');
    // A link someone else stored does not stop an unrelated change, or saving it again.
    const kept = await svc.insert(who.lead, 'ref', { article: draft });
    const again = { version: 1, note: 'n', article: draft };
    expect((await svc.update(r, 'ref', kept.id, again)).version).toBe(2);
  });
});

describe('writing through a where rule', () => {
  it('a written record must meet the rule (PE004)', async () => {
    const w = who.writer;
    const mine = { title: 'W', owner: w.userId };
    await expect(svc.insert(w, 'article', { title: 'W' })).rejects.toThrow('PE004');
    await expect(svc.insert(w, 'article', { ...mine, status: 'published' })).rejects.toThrow(
      'PE004',
    );
    const a = await svc.insert(w, 'article', mine);
    await expect(
      svc.update(w, 'article', a.id, { version: 1, status: 'published' }),
    ).rejects.toThrow('PE004');
    expect((await svc.get(who.lead, 'article', a.id))!.version).toBe(1);
    expect((await svc.update(w, 'article', a.id, { version: 1, title: 'W2' })).version).toBe(2);
    // The rule is known by its text, the outside record is not found.
    await expect(svc.update(w, 'article', shown, { version: 2, title: 'x' })).rejects.toThrow(
      missing,
    );
    await expect(svc.remove(w, 'article', a.id)).rejects.toThrow('PE001');
  });

  it('only: own and where both apply; several roles add up', async () => {
    const b = who.both;
    const low = await svc.insert(who.lead, 'article', { title: 'low', rank: 9 });
    expect(await svc.get(b, 'article', low.id)).toBeUndefined(); // not theirs
    const two = { ...b, roles: ['both', 'reader'] };
    expect((await svc.list(two, 'article')).rows.map((x) => x.id)).toEqual([shown]);
    // They read it, so it is not missing: the rule is named, as on an update (faz-45/01).
    await expect(svc.remove(two, 'article', shown)).rejects.toThrow('PE004');
  });

  it('a transition may take the record out of the rows', async () => {
    const j = await svc.insert(who.lead, 'job', {});
    const done = await svc.transition(who.mover, 'job', j.id, 'finish', undefined);
    expect(done['state']).toBe('done');
    expect(await svc.get(who.mover, 'job', j.id)).toBeUndefined();
  });
});

describe('one record and the database decide alike', () => {
  it('for every operator and type, empty values included', async () => {
    const tenant = { tenantId: uuidv7() };
    const me = uuidv7();
    const rows = [
      {},
      { rank: 5, price: '10.50', due: '2027-01-15', at: '2027-01-15T09:00:00Z', flag: true },
      { rank: 7, price: '9', due: '2027-01-14', at: '2027-01-15T10:00:00Z', flag: false },
      { rank: -1, price: '100', due: '2026-12-31', body: 'Ünal', status: 'published' },
    ];
    for (const [i, x] of rows.entries())
      await svc.insert(tenant, 'article', { title: `t${i}`, ...x });
    const docs = (await svc.list(tenant, 'article')).rows;
    const rules = [
      'rank=5',
      'rank[ne]=5',
      'rank[gt]=5',
      'rank[gte]=5',
      'rank[lt]=5',
      'rank[lte]=5',
      'rank[in]=5,7',
      'rank[null]=true',
      'rank[null]=false',
      'price=10.5',
      'price[lt]=10.50',
      'price[gt]=9.0',
      'due[lte]=2027-01-14',
      'due=2027-01-15',
      'due[ne]=2027-01-15',
      'due[gt]=$today-1000w',
      'at=2027-01-15T09:00:00Z',
      'at[gt]=2027-01-15T09:00:00Z',
      'at[lt]=$now',
      'created_at[lte]=$now',
      'flag=true',
      'flag[ne]=true',
      'status=published&rank[lt]=0',
      'status[in]=draft,published',
      'status[ne]=draft',
      'body=Ünal',
      'body=ünal',
      'body[ne]=x',
      'owner=$user',
      'owner[ne]=$user',
      'version=1',
      'nope=1',
      '',
    ];
    for (const where of rules) {
      const permissions = { r: { ops: ['read' as const], where } };
      const m = {
        ...model,
        objects: model.objects.map((o) => (o === def ? { ...o, permissions } : o)),
      };
      const d = m.objects.find((o) => o.name === 'article')!;
      const c = { ...tenant, userId: me, roles: ['r'] };
      const inDb = (await createRecordService(db, m).list(c, 'article')).rows.map(
        (x) => x['title'],
      );
      const inMemory = docs
        .filter((x) => allows(d, access(d, c.roles, 'read'), x, { userId: me }))
        .map((x) => x['title']);
      expect([where, inMemory]).toEqual([where, inDb]);
    }
  });
});
