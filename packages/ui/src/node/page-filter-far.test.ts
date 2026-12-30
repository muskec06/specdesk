// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** A page narrowed by a text of a linked record, as each role may read it (faz-37/04, D-362). */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec, modelFor, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import { renderDashboard } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const model: SpecModel = (() => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: lifts\nroles: [office, technician, reception]\n' },
    {
      path: 'objects/building.yaml',
      text: 'object: building\ntitle_field: name\nfields: { name: text, street: text }\npermissions: { office: all, technician: [read] }\n',
    },
    {
      path: 'objects/lift.yaml',
      text: `object: lift
title_field: code
fields:
  code: text
  city: text
  building: { type: link, to: building }
  installed: date
  ours: bool
permissions: { office: all, technician: { ops: [read], where: ours=true } }
`,
    },
    {
      path: 'objects/call.yaml',
      text: `object: call
fields:
  lift: { type: link, to: lift }
  problem: text
  status: { type: select, options: [open, fixed] }
permissions: { office: all, technician: [read], reception: [read] }
`,
    },
    {
      path: 'views/call.yaml',
      text: 'object: call\nviews:\n  list: { type: list, columns: [problem, status] }\n',
    },
    {
      path: 'views/_app.yaml',
      text: `pages:
  home:
    type: dashboard
    filters:
      city: { on: { call: lift.city, lift: city } }
      street: { on: { call: lift.building.street } }
      since: { on: { call: lift.installed } }
      problem: { on: { call: problem } }
    blocks:
      - kpi: { object: call, measure: count, label: Calls }
      - chart: { object: call, chart: bar, group: status }
      - chart: { object: call, chart: bar, group: lift.city }
      - list: { object: call, sort: problem }
      - kpi: { object: lift, measure: count, label: Lifts }
`,
    },
  ]);
  expect(r.diagnostics).toEqual([]);
  return r.model!;
})();

let db: Db;
let tenantId: string;
const as = (role: string): Ctx => ({ tenantId, roles: [role] });
beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  tenantId = (await createPlatform(db).createTenant('T')).id;
  const svc = createRecordService(db, model);
  const add = async (object: string, doc: object) =>
    (await svc.insert(as('office'), object, { ...doc })).id;
  const quay = await add('building', { name: 'Tower', street: 'Quay 1' });
  const lift = (code: string, city: string, ours: boolean, more = {}) =>
    add('lift', { code, city, ours, ...more });
  const a = await lift('A', 'Izmir', true, { building: quay, installed: '2026-03-01' });
  const b = await lift('B', 'Izmir', false, { installed: '2020-03-01' });
  const c = await lift('C', 'Ankara', true);
  await lift('D', 'Bursa', false);
  for (const [problem, at, status] of [
    ['1 door', a, 'open'],
    ['2 noise', a, 'fixed'],
    ['3 door', b, 'open'],
    ['4 light', c, 'open'],
    ['5 lost', undefined, 'open'],
  ] as const)
    await add('call', { problem, status, ...(at ? { lift: at } : {}) });
});
afterAll(() => db.close());

const load = (role: string, query = '') => {
  const m = modelFor(model, [role]);
  return loadDashboard(
    createRecordSource(db, m, as(role)),
    m,
    m.pages!.find((p) => p.name === 'home')!,
    { lang: 'en', roles: [role], now: new Date('2026-06-15T09:00:00Z') },
    query,
  );
};
/** Calls of the figure, the bars and the list, and the lifts. */
const seen = async (role: string, query: string) => {
  const { blocks } = await load(role, query);
  const kpis = blocks.flatMap((b) => (b.kind === 'kpi' ? [[b.label, b.value]] : []));
  const charts = blocks.flatMap((b) =>
    b.kind === 'chart' ? [b.points.reduce((n, p) => n + (p.value ?? 0), 0)] : [],
  );
  const list = blocks.find((b) => b.kind === 'list')!;
  if (list.kind !== 'list') throw new Error('list');
  return {
    ...Object.fromEntries(kpis),
    charts,
    // The number each problem begins with.
    list: list.list.rows
      .flatMap((r) => /\b\d(?= [a-z])/.exec(r.cells.map((c) => c.text).join('|')) ?? '?')
      .join(''),
  } as Record<string, unknown>;
};

describe('a page with the city as filter', () => {
  it('narrows its figures, charts and lists alike, for each role', async () => {
    expect(await seen('office', 'city=Izmir')).toEqual({
      Calls: '3',
      Lifts: '2',
      charts: [3, 3],
      list: '123',
    });
    // The lift of the third call is not theirs, so its city is unknown to them.
    expect(await seen('technician', 'city=Izmir')).toEqual({
      Calls: '2',
      Lifts: '1',
      charts: [2, 2],
      list: '12',
    });
    // No lift may be read: there is no such filter, and the address does not narrow either.
    const none = await load('reception', 'city=Izmir');
    expect(none.filters!.map((f) => f.name)).toEqual(['problem']);
    expect(await seen('reception', 'city=Izmir')).toEqual({
      Calls: '5',
      charts: [5, 5],
      list: '12345',
    });
  });

  it('offers the values each role finds, in order', async () => {
    const offered = async (role: string, name = 'city', query = '') =>
      (await load(role, query))
        .filters!.find((f) => f.name === name)
        ?.options?.map((x) => x.label)
        .join(' ');
    // Bursa has a lift and no call.
    expect(await offered('office')).toBe('Ankara Bursa Izmir');
    expect(await offered('technician')).toBe('Ankara Izmir');
    expect(await offered('reception')).toBeUndefined();
    expect(await offered('office', 'street')).toBe('Quay 1');
    // What is chosen stays to be seen, and finds nothing.
    expect(await offered('office', 'city', 'city=Rome')).toBe('Ankara Bursa Izmir Rome');
    expect(await seen('office', 'city=Rome')).toMatchObject({ Calls: '0', list: '' });
  });

  it('goes over two links, and reads the period of a linked record', async () => {
    expect(await seen('office', 'street=Quay+1')).toMatchObject({ Calls: '2', list: '12' });
    expect(await seen('technician', 'since=this_year')).toMatchObject({ Calls: '2', list: '12' });
    expect(await seen('office', 'city=Izmir&problem=3+door')).toMatchObject({ list: '3' });
  });

  it('offers fifty of many values, and says so', async () => {
    const svc = createRecordService(db, model);
    const made: { id: string; version: number }[] = [];
    for (let i = 0; i < 52; i++)
      made.push(await svc.insert(as('office'), 'lift', { code: `X${i}`, city: `Town ${i}` }));
    const city = (await load('office')).filters!.find((f) => f.name === 'city')!;
    expect(city.options).toHaveLength(50);
    expect(city.more).toBe(true);
    // The most frequent ones are among them.
    expect(city.options!.map((x) => x.value)).toEqual(expect.arrayContaining(['Izmir', 'Ankara']));
    expect(renderDashboard(await load('office'))).toContain('City: All (?city= of Ankara, ');
    for (const { id, version } of made) await svc.remove(as('office'), 'lift', id, version);
  });
});
