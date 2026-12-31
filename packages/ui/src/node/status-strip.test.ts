// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** The counts above a list and on a page (faz-32/01) are those of the lists behind them. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  sql,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec, modelFor } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import type { DataSource, SavedFilter } from '../model/source.js';
import type { StripModel } from '../model/status.js';
import { loadListView } from '../model/list-view.js';
import { renderDashboard, renderList } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const spec = loadSpec([
  { path: 'app.yaml', text: 'app: desk\nroles: [boss, asker, half, blind]\n' },
  {
    path: 'objects/job.yaml',
    text: `object: job
title_field: what
search: [what]
fields:
  what: { type: text, required: true }
  size: { type: select, options: [small, big], read: [boss, asker, half] }
  state: { type: select, options: [new, open, waiting, closed], default: new, readonly: true }
workflow:
  field: state
  final: [closed]
  transitions: { go: { from: new, to: open }, wait: { from: open, to: waiting }, end: { from: [open, waiting], to: closed } }
permissions: { boss: all, asker: { ops: [read, create, update], only: own }, half: { ops: [read], where: size=big }, blind: [read] }
`,
  },
  {
    path: 'views/job.yaml',
    text: `object: job
views:
  list: { type: list, columns: [what, state], sort: what, page_size: 2, strip: state }
  going: { type: list, columns: [what], filter: 'state[ne]=closed', strip: state }
  sizes: { type: list, columns: [what], strip: size }
`,
  },
  {
    path: 'views/_app.yaml',
    text: `pages:
  home:
    type: dashboard
    filters: { size: { on: { job: size } } }
    blocks:
      - status: { object: job }
      - status: { object: job, field: size, filter: 'state[in]=new,open', label: Sizes }
      - list: { object: job }
`,
  },
]);
const model = spec.model!;
let db: Db;
let tenantId: string;
let me: string;
const as = (role: string): Ctx => ({ tenantId, userId: me, roles: [role] });
const source = (role: string) => createRecordSource(db, modelFor(model, [role]), as(role));
const list = (role: string, view = 'list', query = '', from: DataSource = source(role)) =>
  loadListView(from, modelFor(model, [role]), 'job', query, { lang: 'en', roles: [role] }, view);
const page = (role: string, query = '') => {
  const seen = modelFor(model, [role]);
  return loadDashboard(source(role), seen, seen.pages![0]!, { lang: 'en', roles: [role] }, query);
};
const counts = (s: StripModel) => Object.fromEntries(s.parts.map((p) => [p.label, p.count]));

beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  tenantId = (await pf.createTenant('T')).id;
  me = (await pf.createUser({ email: 'me@example.com' })).id;
  const other = (await pf.createUser({ email: 'other@example.com' })).id;
  const svc = createRecordService(db, model);
  for (const [i, state] of ['new', 'new', 'open', 'open', 'open', 'waiting', 'closed'].entries())
    for (const size of ['small', 'big', null]) {
      const by = { ...as('boss'), userId: i % 2 ? me : other };
      const doc = await svc.insert(by, 'job', { what: `${state} ${i}`, size });
      await db.query(sql`UPDATE app_desk.job SET state = ${state} WHERE id = ${doc.id}`);
    }
}, 60_000);
afterAll(() => db.close());

describe('how many are where', () => {
  it('is for every role, view and filter what the filtered list has', async () => {
    const queries = ['', 'state=open', 'state[in]=new,open&size=big', 'q=new', 'size[null]=true'];
    for (const role of ['boss', 'asker', 'half'])
      for (const view of ['list', 'going', 'sizes'])
        for (const query of [...queries, 'size=small&sort=-what&offset=2', 'q=nothing']) {
          const at = `${role} ${view} ${query}`;
          const vm = await list(role, view, query);
          if (!vm.strip) {
            expect(vm.total, at).toBe(0);
            continue;
          }
          const chosen = vm.strip.parts.filter((p) => p.chosen);
          const shown = chosen.reduce((n, p) => n + p.count, 0);
          for (const p of vm.strip.parts) {
            const next = p.href.replace(/^\?/, '');
            const there = await list(role, view, next);
            // One that is chosen leads back to all.
            expect(there.total, `${at} ${p.label}`).toBe(p.chosen ? vm.strip.total : p.count);
            if (!p.chosen)
              expect(there.strip!.parts.find((x) => x.chosen)!.label, at).toBe(p.label);
          }
          expect(chosen.length ? shown : vm.strip.total, at).toBe(vm.total);
        }
  }, 60_000);

  it('counts what a role sees, and not at all by a field it may not read', async () => {
    expect(counts((await list('boss')).strip!)).toEqual({ New: 6, Open: 9, Waiting: 3, Closed: 3 });
    expect(counts((await list('asker')).strip!)).toEqual({ New: 3, Open: 3, Waiting: 3 });
    expect(counts((await list('half')).strip!)).toEqual({ New: 2, Open: 3, Waiting: 1, Closed: 1 });
    expect(counts((await list('blind')).strip!)).toEqual({
      New: 6,
      Open: 9,
      Waiting: 3,
      Closed: 3,
    });
    expect((await list('blind', 'sizes')).strip).toBeUndefined();
    expect((await page('blind')).blocks.map((b) => b.kind)).toEqual(['status', 'list']);
    // Records without a value stand at the end.
    const sizes = (await list('boss', 'sizes')).strip!;
    expect(sizes.parts.map((p) => [p.label, p.count, p.percent])).toEqual([
      ['Small', 7, 33],
      ['Big', 7, 33],
      ['(none)', 7, 33],
    ]);
  });

  it('on a page opens the lists with the same numbers, under its filters too', async () => {
    for (const role of ['boss', 'asker'])
      for (const query of ['', 'size=big'])
        for (const b of (await page(role, query)).blocks) {
          if (b.kind !== 'status') continue;
          for (const p of b.strip.parts) {
            const there = await list(role, 'list', p.href.split('?')[1]);
            expect(there.total, `${role} ${query} ${p.href}`).toBe(p.count);
          }
          const all = await list(role, 'list', b.href.split('?')[1] ?? '');
          expect(all.total).toBe(b.strip.total);
        }
  });

  it('goes on from a saved view that is the default', async () => {
    const from = source('boss');
    from.filters = () =>
      Promise.resolve([{ id: 'f', name: 'Big', query: 'size=big', default: true } as SavedFilter]);
    const { strip, total } = await list('boss', 'list', '', from);
    expect([total, strip!.total]).toEqual([7, 7]);
    const open = strip!.parts.find((p) => p.value === 'open')!;
    expect(open.href).toBe('?size=big&state=open');
    expect((await list('boss', 'list', open.href.slice(1), from)).total).toBe(open.count);
  });

  it('shows the list where the counts cannot be had', async () => {
    const from = source('boss');
    from.aggregate = () => Promise.reject(new Error('offline'));
    const vm = await list('boss', 'list', '', from);
    expect([vm.total, vm.strip]).toEqual([21, undefined]);
  });

  it('is in the text form', async () => {
    expect(renderList(await list('boss', 'list', 'state=open'))).toContain(
      '\nstate: New 6 (29%) | * Open 9 (43%) | Waiting 3 (14%) | Closed 3 (14%)\n',
    );
    const text = renderDashboard(await page('boss'));
    expect(text).toContain('## Job (21)\nstate: New 6 (29%) | Open 9 (43%)');
    expect(text).toContain('## Sizes (15)\nsize: Small 5 (33%)');
    // A list on a page has no counts of its own.
    expect(text.match(/state: /g)).toHaveLength(1);
  });
});
