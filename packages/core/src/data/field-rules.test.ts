// SPDX-License-Identifier: AGPL-3.0-or-later
/** Permissions by field (faz-17/04b2, D-196): no path shows or writes a field against its roles. */
import { loadSpec, type ReportViewDef, type SpecModel } from '@specdesk/spec';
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
import { importRows, parseCsv, type CsvRow } from './import.js';
import { createProposals } from './proposals.js';
import { parseQuery } from './query.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { runReport } from './report.js';
import { createSavedFilters } from './saved-filters.js';
import { searchApp } from './search.js';
import { createTimeline } from './timeline.js';

const model: SpecModel = (() => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: fr\nroles: [guest, agent, open_only]\n' },
    {
      path: 'objects/ticket.yaml',
      text: `object: ticket
title_field: title
search: [title, notes]
fields:
  title: { type: text, required: true }
  notes: { type: longtext, read: [agent] }
  code: { type: text, unique: true, read: [agent] }
  cost: { type: int, read: [agent] }
  level: { type: select, options: [low, high], default: low, write: [agent] }
  files: { type: attachment, multiple: true, read: [agent] }
  photo: { type: attachment, write: [agent] }
  parts: { type: table, read: [agent], fields: { name: text, qty: int } }
  state: { type: select, options: [open, done], default: open, readonly: true }
permissions:
  guest: [read, create, update]
  agent: all
  open_only: { ops: [read], where: 'cost[gte]=1' }
workflow:
  field: state
  transitions:
    finish: { from: open, to: done, roles: [guest, agent] }
`.replace('read: [agent] }\n  level', 'read: [agent, open_only] }\n  level'),
    },
    {
      path: 'objects/ref.yaml',
      text: 'object: ref\nfields:\n  ticket: { type: link, to: ticket }\npermissions:\n  guest: all\n  agent: all\n',
    },
    {
      path: 'views/ticket.yaml',
      text: `object: ticket
views:
  costs: { type: report, group_by: title, measures: ['sum:cost'] }
`,
    },
  ]);
  expect(r.diagnostics).toEqual([]);
  return r.model!;
})();
const def = model.objects.find((o) => o.name === 'ticket')!;

let db: Db;
let svc: RecordService;
let tenantId: string;
const who = {} as Record<'guest' | 'agent' | 'open_only', Ctx & { userId: string }>;
let id: string;
const HIDDEN = /SECRET|"notes"|"code"|"cost"|"files"|"parts"/;
const proposals = () =>
  createProposals(db, model, {
    records: (tx) => createRecordService(tx, model),
    comments: (tx) => createComments(tx, model),
  });

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  tenantId = (await pf.createTenant('T')).id;
  for (const role of ['guest', 'agent', 'open_only'] as const) {
    const u = await pf.createUser({ email: `${role}@x.test` });
    await pf.addMember(tenantId, u.id, [role]);
    who[role] = { tenantId, userId: u.id, roles: [role] };
  }
  svc = createRecordService(db, model);
  const t = await svc.insert(who.agent, 'ticket', {
    title: 'Printer',
    notes: 'SECRET note',
    code: 'SECRET-1',
    cost: 42,
    parts: [{ name: 'SECRET part', qty: 1 }],
  });
  id = t.id;
  await svc.update(who.agent, 'ticket', id, { version: 1, notes: 'SECRET two' });
});
afterAll(() => db.close());

const text = (v: unknown) => JSON.stringify(v);

describe('a field the role cannot read', () => {
  it('is not in records, lists, exports, history or the timeline', async () => {
    const g = who.guest;
    const t = createTimeline(db, model);
    expect((await svc.get(g, 'ticket', id))!['title']).toBe('Printer');
    let files = '';
    for (const format of ['csv', 'json'] as const)
      for await (const part of exportRows(
        svc,
        model,
        g,
        'ticket',
        {},
        { format, headers: 'names' },
      ))
        files += part;
    expect(files).toContain('Printer');
    for (const out of [
      text(await svc.get(g, 'ticket', id)),
      text(await svc.list(g, 'ticket')),
      files,
      text(await svc.history(g, 'ticket', id)),
      text(await t.record(g, 'ticket', id)),
      text(await t.object(g, 'ticket')),
      text(await searchApp(svc, model, g, 'printer')),
    ])
      expect(out).not.toMatch(HIDDEN);
    // The update of notes alone is no event for them; the agent sees everything.
    expect((await svc.history(g, 'ticket', id)).map((e) => e.action)).toEqual(['insert']);
    expect(text(await svc.get(who.agent, 'ticket', id))).toMatch(/SECRET two.*SECRET part/);
    expect(text(await svc.history(who.agent, 'ticket', id))).toContain('SECRET two');
    await expect(
      exportRows(svc, model, g, 'ticket', {}, { format: 'csv', columns: ['cost'] }).next(),
    ).rejects.toThrow('DA002');
  });

  it('is not in what writes and transitions answer', async () => {
    const g = who.guest;
    const agent = await svc.insert(who.agent, 'ticket', { title: 'W', notes: 'SECRET', cost: 1 });
    const a = await svc.insert(g, 'ticket', { title: 'G' });
    const b = await svc.update(g, 'ticket', agent.id, { version: 1, title: 'W2' });
    const c = await svc.transition(g, 'ticket', agent.id, 'finish', 2);
    expect(text([a, b, c])).not.toMatch(HIDDEN);
    // The write of the others does not lose it.
    expect((await svc.get(who.agent, 'ticket', agent.id))!['notes']).toBe('SECRET');
  });

  it('cannot be guessed by filters, sorts, search, groups, measures or link keys', async () => {
    const g = who.guest;
    const where = [{ field: 'cost', op: 'eq' as const, value: 42 }];
    const refused = [
      svc.list(g, 'ticket', { where }),
      svc.list(g, 'ticket', { filter: { code: 'SECRET-1' } }),
      svc.list(g, 'ticket', { sort: { field: 'cost', dir: 'asc' } }),
      svc.aggregate(g, 'ticket', { measures: [{ fn: 'sum', field: 'cost' }] }),
      svc.aggregate(g, 'ticket', { measures: [{ fn: 'count' }], where }),
      svc.aggregate(g, 'ticket', { measures: [{ fn: 'count', where }] }),
      svc.aggregate(g, 'ticket', { group: { field: 'cost' }, measures: [{ fn: 'count' }] }),
      svc.aggregate(g, 'ticket', { group: { field: 'parts.name' }, measures: [{ fn: 'count' }] }),
      runReport(svc, g, def, model.views!.find((v) => v.name === 'costs') as ReportViewDef),
    ];
    for (const p of refused) await expect(p).rejects.toThrow('DA005');
    // Parsed with the full object, as the server does.
    const q = parseQuery(def, { q: 'secret' });
    if (Array.isArray(q)) throw new Error('query');
    expect((await svc.list(g, 'ticket', q)).total).toBe(0);
    const n = [{ fn: 'count' as const }];
    expect((await svc.aggregate(g, 'ticket', { ...q, measures: n }))[0]!.values).toEqual([0]);
    expect(await searchApp(svc, model, g, 'secret')).toEqual([]);
    expect((await svc.list(who.agent, 'ticket', q)).total).toBeGreaterThan(0);
    await expect(svc.insert(g, 'ref', { ticket: 'SECRET-1' })).rejects.toThrow('DV019');
    expect((await svc.insert(who.agent, 'ref', { ticket: 'SECRET-1' }))['ticket']).toBe(id);
  });

  it('is unknown to writes and imports', async () => {
    const g = who.guest;
    await expect(svc.insert(g, 'ticket', { title: 'x', notes: 'n' })).rejects.toThrow('DA002');
    await expect(svc.update(g, 'ticket', id, { version: 2, cost: 1 })).rejects.toThrow('DA002');
    const csv = parseCsv('title,cost\nx,1\n') as CsvRow[];
    const load = (c: Ctx) =>
      importRows(db, model, (tx) => createRecordService(tx, model), c, 'ticket', csv, {
        dryRun: true,
      });
    expect((await load(g)).issues).toMatchObject([{ code: 'IM001' }]);
    expect((await load(who.agent)).issues).toEqual([]);
  });

  it('files of it cannot be read or added', async () => {
    const files = createFileService(model, svc, memoryStore());
    const input = { name: 'a.txt', type: 'text/plain', data: new TextEncoder().encode('hi') };
    const doc = await files.upload(who.agent, 'ticket', id, 'files', input);
    const file = (doc['files'] as { id: string }[])[0]!.id;
    const g = who.guest;
    await expect(files.download(g, 'ticket', id, 'files', file)).rejects.toThrow('DA003');
    await expect(files.upload(g, 'ticket', id, 'files', input)).rejects.toThrow('DA002');
    await expect(files.remove(g, 'ticket', id, 'files', file)).rejects.toThrow('DA003');
    await expect(files.upload(g, 'ticket', id, 'photo', input)).rejects.toThrow('DV009');
  });

  it('proposals that name it are for those who read it', async () => {
    const ideas = proposals();
    const t = createTimeline(db, model);
    const version = (await svc.get(who.agent, 'ticket', id))!.version;
    const base = { object: 'ticket', id, version, operation: 'update' as const };
    await expect(
      ideas.propose(who.guest, { ...base, values: { cost: 1 }, reason: 'r' }),
    ).rejects.toThrow('DA002');
    const p = await ideas.propose(who.agent, {
      ...base,
      values: { title: 'New', cost: 77 },
      reason: 'SECRET reason',
    });
    expect(await ideas.list(who.guest)).toEqual([]);
    await expect(ideas.get(who.guest, p.id)).rejects.toThrow('PL024');
    expect(text(await t.record(who.guest, 'ticket', id))).not.toMatch(/SECRET|\b77\b/);
    expect(text(await t.object(who.guest, 'ticket'))).not.toMatch(/SECRET|\b77\b/);
    expect(text(await t.record(who.agent, 'ticket', id))).toContain('SECRET reason');
    // A field the reader sees but may not set: visible, not theirs to decide.
    const q = await ideas.propose(who.guest, { ...base, values: { level: 'high' }, reason: 'r' });
    expect((await ideas.list(who.guest)).map((x) => x.id)).toEqual([q.id]);
    expect(await ideas.list(who.guest, { decidable: true })).toEqual([]);
    await expect(ideas.reject(who.guest, q.id)).rejects.toThrow('PE001');
    await expect(ideas.approve(who.guest, q.id)).rejects.toThrow('DV009');
    expect((await ideas.approve(who.agent, q.id)).record!['level']).toBe('high');
  });

  it('shared list views that need it are not offered', async () => {
    const saved = createSavedFilters(db, model);
    const a = { object: 'ticket', shared: true };
    await saved.create(who.agent, { ...a, name: 'costly', query: 'cost[gt]=40' });
    await saved.create(who.agent, { ...a, name: 'by cost', query: 'sort=-cost' });
    await saved.create(who.agent, {
      ...a,
      name: 'fine',
      query: 'level=high',
      columns: ['title', 'cost'] as never,
    });
    expect(await saved.list(who.guest, 'ticket')).toMatchObject([
      { name: 'fine', columns: [{ field: 'title' }] },
    ]);
    await expect(
      saved.create(who.guest, { object: 'ticket', name: 'x', query: 'cost=42' }),
    ).rejects.toThrow('PL008');
  });

  it('row rules on it still decide who hears of a comment', async () => {
    const hub = createLiveHub(db);
    const seen: LiveEvent[] = [];
    const off = await hub.subscribe((e) => seen.push(e));
    await createComments(db, model).add(who.guest, 'ticket', id, 'Hi');
    await createAssignments(db, model).assign(who.guest, 'ticket', id, { user: 'agent@x.test' });
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    off();
    await hub.close();
    expect(seen.map((e) => maySee(model, who.open_only, e))).toEqual([true, true]);
  });
});

describe('a field the role cannot write', () => {
  it('is refused on insert and update, keeps its default, and imports skip it', async () => {
    const g = who.guest;
    const bad = "ticket.level DV009 'level' can be set by agent only";
    await expect(svc.insert(g, 'ticket', { title: 'x', level: 'high' })).rejects.toThrow(bad);
    const t = await svc.insert(g, 'ticket', { title: 'x' });
    expect(t['level']).toBe('low');
    await expect(svc.update(g, 'ticket', t.id, { version: 1, level: 'high' })).rejects.toThrow(bad);
    const up = await svc.update(who.agent, 'ticket', t.id, { version: 1, level: 'high' });
    expect(up['level']).toBe('high');
    const both = { ...g, roles: ['guest', 'agent'] };
    expect((await svc.update(both, 'ticket', t.id, { version: 2, level: 'low' })).version).toBe(3);
    const csv = parseCsv('title,level\nimported,high\n') as CsvRow[];
    const service = (tx: Db) => createRecordService(tx, model);
    expect((await importRows(db, model, service, g, 'ticket', csv)).inserted).toBe(1);
    const { rows } = await svc.list(g, 'ticket', { filter: { title: 'imported' } });
    expect(rows[0]!['level']).toBe('low');
  });
});
