// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** One block with late orders, items below their limit and approvals waiting (faz-32/03). */
import {
  applyMigration,
  createOpenWatches,
  createPlatform,
  createRecordService,
  lookAtWatches,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec, modelFor } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import type { AttentionModel } from '../model/dashboard-models.js';
import { renderDashboard } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const spec = loadSpec([
  { path: 'app.yaml', text: 'app: shop\nroles: [boss, clerk, own, blind, none]\n' },
  {
    path: 'objects/part.yaml',
    text: 'object: part\ntitle_field: name\nfields: { name: { type: text, required: true } }\npermissions: { boss: all, clerk: [read], own: [read] }\n',
  },
  {
    path: 'objects/move.yaml',
    text: 'object: move\nfields: { part: { type: link, to: part }, qty: int }\npermissions: { boss: all, clerk: [read], own: { ops: [read], only: own } }\n',
  },
  {
    path: 'objects/order.yaml',
    text: `object: order
title_field: what
fields:
  what: { type: text, required: true }
  due: { type: date, read: [boss, clerk, own] }
  total: int
  state: { type: select, options: [draft, asked, sent], default: draft, readonly: true }
workflow:
  field: state
  transitions:
    ask: { from: draft, to: asked, roles: [boss, clerk] }
    ok: { from: asked, to: sent, roles: [boss], approvals: { need: 1, if: total > 0 } }
permissions: { boss: all, clerk: [read, create, update], own: { ops: [read, create, update], only: own }, blind: [read] }
`,
  },
  {
    path: 'views/move.yaml',
    text: `object: move
views:
  stock:
    type: report
    label: Below its limit
    group_by: [part]
    measures:
      - { measure: 'sum:qty', marks: { danger: '<3', warning: '<10' }, watch: { to: boss } }
`,
  },
  {
    path: 'views/_app.yaml',
    text: `pages:
  home:
    type: dashboard
    blocks:
      - attention:
          limit: 5
          from:
            - { object: order, where: 'due[lt]=$today&state[ne]=sent', why: { en: Late, tr: Gecikti }, sort: due, show: [due, state] }
            - { object: move, report: stock }
            - { object: order, approvals: true, tone: danger }
`,
  },
]);
const model = spec.model!;
let db: Db;
let tenantId: string;
const users: Record<string, string> = {};
const as = (role: string): Ctx => ({ tenantId, userId: users[role]!, roles: [role] });
const page = (role: string) => {
  const seen = modelFor(model, [role]);
  const o = { lang: 'en' as const, roles: [role], userId: users[role]!, timeZone: 'UTC' };
  return loadDashboard(createRecordSource(db, seen, as(role)), seen, seen.pages![0]!, o);
};
const block = async (role: string) => (await page(role)).blocks[0] as AttentionModel | undefined;
const parts = (b: AttentionModel | undefined) => b?.parts.map((p) => [p.why, p.count]);

beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  tenantId = (await pf.createTenant('T')).id;
  for (const role of model.app.roles) {
    users[role] = (await pf.createUser({ email: `${role}@example.com` })).id;
    await pf.addMember(tenantId, users[role], [role]);
  }
  const svc = createRecordService(db, model);
  const boss = as('boss');
  for (const [name, qty] of [
    ['Bolt', 7],
    ['Nut', 1],
    ['Gear', 50],
  ] as const) {
    const part = await svc.insert(boss, 'part', { name });
    await svc.insert(boss, 'move', { part: part.id, qty });
  }
  for (let i = 1; i <= 9; i++)
    await svc.insert(as(i === 9 ? 'own' : 'clerk'), 'order', {
      what: `Late ${i}`,
      due: `2020-01-0${i}`,
      total: 1,
    });
  const asked = await svc.insert(as('clerk'), 'order', { what: 'Asked', total: 5, due: null });
  await svc.transition(as('clerk'), 'order', asked.id, 'ask', asked.version);
  await lookAtWatches(db, model, new Date());
}, 60_000);
afterAll(() => db.close());

describe('what needs attention', () => {
  it('has records of several objects with their reason, the worst first, each to its record', async () => {
    const b = (await block('boss'))!;
    expect([b.total, b.more]).toEqual([12, undefined]);
    expect(b.rows.map((r) => [r.tone, r.title, r.why])).toEqual([
      ['danger', 'Part · Nut', 'Below its limit'],
      ['danger', 'Order · Asked', 'Waits for your approval'],
      ['warning', 'Order · Late 1', 'Late'],
      ['warning', 'Order · Late 2', 'Late'],
      ['warning', 'Part · Bolt', 'Below its limit'],
    ]);
    expect(parts(b)).toEqual([
      ['Late', 9],
      ['Below its limit', 2],
      ['Waits for your approval', 1],
    ]);
    const svc = createRecordService(db, model);
    for (const r of b.rows) {
      const [, object, id] = r.href.split('/');
      const doc = (await svc.get(as('boss'), object!, id!))!;
      expect(r.title).toContain(String(doc['name'] ?? doc['what']));
    }
    // What stands beside a reason opens as many records.
    const [late] = b.parts;
    const there = await createRecordSource(db, model, as('boss')).list(
      'order',
      late!.href.split('?')[1]!,
    );
    expect(there.total).toBe(late!.count);
  });

  it('says and counts only what the reader may see', async () => {
    expect(parts(await block('clerk'))).toEqual([
      ['Late', 9],
      ['Below its limit', 2],
    ]);
    // Only their own order, and no number made of others' moves.
    expect(parts(await block('own'))).toEqual([['Late', 1]]);
    // Late is said by a field they may not read.
    expect(JSON.stringify(modelFor(model, ['blind']).pages)).not.toContain('due');
    expect(parts(await block('blind'))).toEqual([]);
    expect(await block('none')).toBeUndefined();
  });

  it('is quiet about a number somebody silenced', async () => {
    const watches = createOpenWatches(db, model);
    const nut = (await watches.mine(as('boss'), 9)).find((w) => w.tone === 'danger')!;
    await watches.silence(as('boss'), nut.id, 4);
    expect((await block('boss'))!.parts[1]).toMatchObject({ count: 1, tone: 'warning' });
    await watches.silence(as('boss'), nut.id, null);
  });

  it('is in the text form', async () => {
    const text = renderDashboard(await page('boss')).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>');
    expect(text).toMatchInlineSnapshot(`
      "[page home] Home
      grid: 4 columns
      row: [2] Needs attention
      ## Needs attention (12)
        !! Part · Nut | Below its limit | 1 (limit <3)
        !! Order · Asked | Waits for your approval | Ok
        ! Order · Late 1 | Late | Due: Jan 1, 2020 | State: Draft
        ! Order · Late 2 | Late | Due: Jan 2, 2020 | State: Draft
        ! Part · Bolt | Below its limit | 7 (limit <10)
      all: Late 9 -> /order?due[lt]=$today&state[ne]=sent | Below its limit 2 -> /move/views/stock | Waits for your approval 1 -> /_work"
    `);
    expect(renderDashboard(await page('blind'))).toContain('(Nothing needs attention.)');
  });
});
