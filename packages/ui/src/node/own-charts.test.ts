// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** Funnel and scatter chart (faz-32/06b, D-321): states by the history, and numbers of records. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  readXlsx,
  parseAggregate,
  sql,
  testDb,
  toPhysical,
  uuidv7,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec, modelFor } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import type { ChartModel } from '../model/dashboard-models.js';
import { axisOf } from '../model/own-charts.js';
import { renderDashboard, renderReport } from '../text/render.js';
import { loadReportView } from '../model/report.js';
import { reportMail } from '../text/report-mail.js';
import { reportSheet } from '../text/report-sheet.js';
import { createRecordSource } from './record-source.js';

const files = (blocks: string) => [
  { path: 'app.yaml', text: 'app: fs\nroles: [office, desk, half]\nlanguages: [en, tr]\n' },
  {
    path: 'objects/deal.yaml',
    text: `object: deal
title_field: name
fields:
  name: text
  hours: { type: decimal, scale: 1 }
  price: { type: decimal, scale: 2, read: [office, desk] }
  state: { type: select, options: [lead, offer, won, lost], default: lead, readonly: true }
permissions: { office: all, desk: { ops: [read, create, update], only: own }, half: [read] }
workflow:
  field: state
  final: [won, lost]
  transitions:
    send: { from: lead, to: offer, roles: [office, desk] }
    back: { from: offer, to: lead, roles: [office, desk] }
    win: { from: offer, to: won, roles: [office, desk] }
    lose: { from: [lead, offer], to: lost, roles: [office, desk] }
`,
  },
  {
    path: 'views/deal.yaml',
    text: `object: deal
views:
  steps: { type: report, label: By state, group_by: [state], totals: true, chart: funnel }
  worth: { type: report, label: Worth, filter: "state[ne]=won", chart: scatter, x: hours, y: price }
`,
  },
  {
    path: 'objects/note.yaml',
    text: 'object: note\nfields: { n: int }\npermissions: { office: all }\n',
  },
  {
    path: 'views/_app.yaml',
    text: `pages:\n  home:\n    type: dashboard\n    blocks:\n${blocks}`,
  },
];
const chart = (more: string, object = 'deal') => `      - chart: { object: ${object}, ${more} }\n`;
const spec = loadSpec(
  files(
    chart('chart: funnel, label: Steps') +
      chart('chart: funnel, steps: [lead, lost], filter: "hours[gt]=1", label: Lost') +
      chart('chart: scatter, x: hours, y: price, label: Worth it') +
      '      - list: { object: deal }\n',
  ),
);
const model = spec.model!;

let db: Db;
let tenantId: string;
const office = (): Ctx => ({ tenantId, roles: ['office'], userId: OFFICE });
const [OFFICE, DESK] = [uuidv7(), uuidv7()];
beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  tenantId = (await createPlatform(db).createTenant('T')).id;
  const svc = createRecordService(db, model);
  const make = async (userId: string, name: string, n: [string, string | null], path: string[]) => {
    const ctx: Ctx = { tenantId, userId, roles: ['office'] };
    let r = await svc.insert(ctx, 'deal', { name, hours: n[0], price: n[1] });
    for (const t of path) r = await svc.transition(ctx, 'deal', r.id, t, r.version);
    return r;
  };
  await make(OFFICE, 'Ash', ['1', '100'], []);
  await make(OFFICE, 'Birch', ['2.5', '250'], ['send']);
  // To and fro: once in each state, however often it was there.
  await make(OFFICE, 'Cedar', ['3', '90'], ['send', 'back', 'send', 'win']);
  await make(DESK, 'Dogwood', ['8', null], ['send', 'lose']);
  await make(DESK, 'Elm', ['4', '400'], ['lose']);
  const gone = await make(OFFICE, 'Fir', ['5', '10'], ['send', 'win']);
  await svc.remove(office(), 'deal', gone.id);
  // Moved in from elsewhere: a state without any history.
  const old = await make(OFFICE, 'Gum', ['0.5', '20'], []);
  await db.query(sql`DELETE FROM sd_core.audit WHERE record_id = ${old.id}`);
  await db.query(sql`UPDATE app_fs.deal SET state = 'won' WHERE id = ${old.id}`);
  // A line of another organisation, and of another app, about the same record says nothing here.
  for (const [tenant, app] of [
    [uuidv7(), 'fs'],
    [tenantId, 'other'],
  ])
    await db.query(sql`INSERT INTO sd_core.audit (id, tenant_id, app, object, record_id, action, changes)
      VALUES (${uuidv7()}, ${tenant!}, ${app!}, 'deal', ${old.id}, 'transition', '{"state":["offer","lost"]}')`);
});
afterAll(() => db.close());

const page = async (ctx: Ctx) => {
  const seen = modelFor(model, ctx.roles);
  return loadDashboard(
    createRecordSource(db, model, ctx),
    seen,
    seen.pages!.find((p) => p.name === 'home')!,
    { lang: 'en' },
  );
};
const charts = async (ctx: Ctx): Promise<ChartModel[]> =>
  (await page(ctx)).blocks.filter((b): b is ChartModel => b.kind === 'chart');
const counts = (c: ChartModel) => c.points.map((p) => [p.key, p.value, p.share?.percent]);

describe('a funnel', () => {
  it('counts each record once in every state it was ever in', async () => {
    const [all, lost] = await charts(office());
    // By hand: lead Ash, Birch, Cedar, Dogwood, Elm; offer Birch, Cedar, Dogwood; won Cedar, Gum.
    expect(counts(all!)).toEqual([
      ['lead', 5, undefined],
      ['offer', 3, 60],
      ['won', 2, 66.7],
    ]);
    expect(all!.points[1]!.share!.text).toBe('60% of Lead');
    // Steps of one's own, and a filter: Birch, Cedar, Dogwood, Elm.
    expect(counts(lost!)).toEqual([
      ['lead', 4, undefined],
      ['lost', 2, 50],
    ]);
  });

  it('tells who can still go on from who ended otherwise, and leads to exactly those', async () => {
    const [all, lost] = await charts(office());
    const stayed = (c: ChartModel) =>
      c.points.map((p) => p.stayed && [p.stayed.open.value, p.stayed.ended.value]);
    // Lead: Ash open, Elm lost. Offer: Birch open, Dogwood lost.
    expect(stayed(all!)).toEqual([[1, 1], [1, 1], undefined]);
    // Cedar was won, which is no step here: ended otherwise.
    expect(stayed(lost!)).toEqual([[1, 1], undefined]);
    for (const roles of [['office'], ['desk']]) {
      const ctx: Ctx = { tenantId, roles, userId: roles[0] === 'desk' ? DESK : OFFICE };
      const source = createRecordSource(db, model, ctx);
      const names = async (href: string) => {
        const { rows, total } = await source.list('deal', href.split('?')[1]!);
        expect(rows).toHaveLength(total);
        return rows.map((r) => String(r['name'])).sort();
      };
      for (const c of (await charts(ctx)).slice(0, 2)) {
        let before: string[] = [];
        for (const p of c.points.toReversed()) {
          const here = await names(p.href!);
          expect(here).toHaveLength(p.value);
          if (p.stayed) {
            const [open, ended] = [
              await names(p.stayed.open.href),
              await names(p.stayed.ended.href),
            ];
            expect([open.length, ended.length]).toEqual([
              p.stayed.open.value,
              p.stayed.ended.value,
            ]);
            // Those of this step are those of a later one and those that stayed.
            expect([...new Set([...here, ...before])].sort()).toEqual(
              [...new Set([...before, ...open, ...ended])].sort(),
            );
          }
          before = [...new Set([...before, ...here])];
        }
      }
    }
    expect(renderDashboard(await page(office()))).toContain(
      'a step opens its records: /deal?state[was]=lead',
    );
  });

  it('is asked of lists and counts alone, and only about the states there are', () => {
    const def = model.objects[0]!;
    const codes = (q: string) => {
      const got = parseAggregate(def, new URLSearchParams(q));
      return Array.isArray(got) ? got.map((x) => x.code) : [];
    };
    expect(codes('state[was]=offer,won&state[never]=lost')).toEqual([]);
    expect(codes('created_at[weekday]=1,7&created_at[hour]=09')).toEqual([]);
    expect(codes('state[was]=gone')).toEqual(['QL004']);
    expect(codes('name[was]=lead')).toEqual(['QL003']);
    expect(codes('hours[hour]=09')).toEqual(['QL003']);
    expect(codes('created_at[weekday]=0')).toEqual(['QL004']);
    expect(codes('created_at[hour]=24')).toEqual(['QL004']);
    expect(codes('_steps=lead')).toHaveLength(1);
    expect(codes('_reached=state&_steps=lead,lead')).toHaveLength(1);
    const { diagnostics } = loadSpec(
      files('      - list: { object: deal, filter: "state[was]=won" }\n'),
    );
    expect(diagnostics.map((d) => d.message).join()).toContain("unknown operator 'was'");
  });

  it('counts only the records a role may read', async () => {
    const [mine] = await charts({ tenantId, userId: DESK, roles: ['desk'] });
    expect(counts(mine!)).toEqual([
      ['lead', 2, undefined],
      ['offer', 1, 50],
      ['won', 0, 0],
    ]);
  });
});

describe('as the chart of a report', () => {
  const report = (view: string, query = '', ctx = office()) => {
    const seen = modelFor(model, ctx.roles);
    return loadReportView(createRecordSource(db, seen, ctx), seen, 'deal', view, query, {
      lang: 'en',
      roles: [...ctx.roles!],
    });
  };
  const lines = (b: Buffer, sheet: string) =>
    readXlsx(b, { sheet, budget: 1e6, rows: 100 }).rows.map((r) => r.cells.join('|'));

  it('is a funnel of the same records, with a filter of the reader too', async () => {
    const vm = await report('steps');
    const [page] = await charts(office());
    expect(counts(vm.chartModel!)).toEqual(counts(page!));
    expect(vm.chartModel!.points[1]!.stayed).toEqual(page!.points[1]!.stayed);
    // The table says where they are now.
    expect(vm.rows.map((r) => r.cells)).toEqual([
      ['Lead', '1'],
      ['Offer', '1'],
      ['Won', '2'],
      ['Lost', '2'],
    ]);
    const some = await report('steps', 'hours[gt]=1');
    expect(counts(some.chartModel!)[0]).toEqual(['lead', 4, undefined]);
    expect(some.chartModel!.points[1]!.href).toBe('/deal?hours[gt]=1&state[was]=offer');
    expect(renderReport(vm)).toContain('a step opens its records: /deal?state[was]=lead');
  });

  it('is a scatter chart without any group, and only for who may read both numbers', async () => {
    const vm = await report('worth');
    expect(vm.chartModel!.points.map((p) => p.label).sort()).toEqual(['Ash', 'Birch', 'Elm']);
    expect(vm.rows).toHaveLength(1);
    const half = await report('worth', '', { tenantId, roles: ['half'] });
    expect([half.chart, half.chartModel, half.rows.length]).toEqual([undefined, undefined, 1]);
  });

  it('has its numbers on a second sheet, and steps in the email', async () => {
    const steps = await report('steps');
    const file = await reportSheet(steps, 'en');
    expect(lines(file, 'By state')).toContain('Lost|2');
    // 60% of the leads became an offer: one of them is open, one ended.
    expect(lines(file, 'Chart')).toContain('Offer|3|0.6|1|1');
    const mail = reportMail(steps, { lang: 'en', app: 'Deals' });
    expect(mail.text).toMatch(/\| Offer +\| +3 \| +60% \| +1 \| +1 \|/);
    expect(mail.html).toContain('Ended otherwise');
    const worth = await report('worth');
    expect(lines(await reportSheet(worth, 'tr'), 'Grafik')).toContain('Birch|2.5|250');
    expect(reportMail(worth, { lang: 'en', app: 'Deals' }).text).not.toContain('Birch');
  });

  it('is told what does not fit', () => {
    const says = (view: string) =>
      loadSpec([
        ...files(chart('chart: funnel')).filter((f) => f.path !== 'views/deal.yaml'),
        { path: 'views/deal.yaml', text: `object: deal\nviews:\n  r: { type: report, ${view} }\n` },
      ]).diagnostics.map((d) => `${d.code} ${d.message}`);
    expect(says('chart: funnel, steps: [lead, won]')).toEqual([]);
    expect(says('chart: funnel, steps: [lead, gone]')).toEqual([
      "VW004 'gone' is no state of the workflow",
    ]);
    expect(says('chart: scatter, x: hours')).toEqual(['VW004 a scatter chart needs y']);
    expect(says('chart: scatter, x: hours, y: name')).toHaveLength(1);
    expect(says('chart: scatter, x: hours, y: price, steps: [lead, won]')).toEqual([
      'VW004 chart: scatter takes no steps',
    ]);
    expect(says('group_by: [state], chart: bar, x: hours')).toEqual([
      'VW004 chart: bar takes no x',
    ]);
    expect(says('group_by: [state], steps: [lead, won]')).toEqual([
      'VW004 steps goes with a chart',
    ]);
    expect(says('chart: bar')).toEqual(['VW004 a chart needs group_by']);
  });
});

describe('a scatter chart', () => {
  it('has a point for each record with both numbers, leading to it', async () => {
    const c = (await charts(office()))[2]!;
    expect(c.points.map((p) => [p.label, p.x!.text, p.text]).sort()).toEqual([
      ['Ash', '1', '100'],
      ['Birch', '2.5', '250'],
      ['Cedar', '3', '90'],
      ['Elm', '4', '400'],
      ['Gum', '0.5', '20'],
    ]);
    expect(c.points[0]!.href).toBe(`/deal/${c.points[0]!.key}`);
    expect([c.scatter!.x.from, c.scatter!.x.to, c.scatter!.y.from, c.scatter!.y.to]).toEqual([
      0, 4, 0, 400,
    ]);
    expect(renderDashboard(await page(office()))).toContain('| Elm   |     4 |   400 |');
  });

  it('shows a role only the records and fields it may read', async () => {
    const mine = (await charts({ tenantId, userId: DESK, roles: ['desk'] }))[2]!;
    expect(mine.points.map((p) => p.label)).toEqual(['Elm']);
    // Without the price there is no such chart, and the server refuses the question.
    expect(await charts({ tenantId, roles: ['half'] })).toHaveLength(2);
    const seen = modelFor(model, ['half']).objects.find((o) => o.name === 'deal')!;
    expect(parseAggregate(seen, new URLSearchParams('_points=hours,price'))).toMatchObject([
      { target: '_points', message: "'price' is not a number field" },
    ]);
    const svc = createRecordService(db, model);
    const priced = parseAggregate(model.objects[0]!, new URLSearchParams('_points=hours,price'));
    await expect(
      svc.aggregate({ tenantId, roles: ['half'] }, 'deal', priced as never),
    ).rejects.toThrow(/cannot aggregate/);
  });

  it('has sides from one round number to another', () => {
    const at = (...v: number[]) => axisOf('x', v, String).ticks.map((t) => t.value);
    expect(at(3, 97)).toEqual([0, 50, 100]);
    expect(at(-0.3, 0.4)).toEqual([-0.4, -0.2, 0, 0.2, 0.4]);
    expect(axisOf('x', [0, 2], String, true).ticks.map((t) => t.value)).toEqual([0, 1, 2]);
    expect(axisOf('x', [3], String, true).ticks.map((t) => t.value)).toEqual([3, 4]);
    expect(at(7)).toEqual([6, 8]);
    expect(at(0)).toEqual([0, 0.5]);
    expect(at(10010, 10030)).toEqual([10010, 10015, 10020, 10025, 10030]);
  });
});

describe('questions that are refused', () => {
  it.each([
    ['_reached=name', "'name' is not the field of a workflow"],
    ['_reached=state&group=name', 'goes without groups and measures, only with filters'],
    ['_points=hours', 'two number fields: _points=<x>,<y>'],
    ['_points=hours,name', "'name' is not a number field"],
    ['_points=hours,price&count', 'goes without groups and measures, only with filters'],
  ])('%s', (q, message) => {
    expect(parseAggregate(model.objects[0]!, new URLSearchParams(q))).toMatchObject([{ message }]);
  });

  it.each([
    [chart('chart: bar'), 'chart: bar needs group'],
    [chart('chart: bar, group: name, x: hours'), 'chart: bar takes no x'],
    [chart('chart: funnel, by: month'), 'chart: funnel takes no by'],
    [chart('chart: funnel, group: name'), "a funnel goes by the states of the workflow, 'state'"],
    [chart('chart: funnel, steps: [lead, gone]'), "'gone' is no state of the workflow"],
    [chart('chart: funnel, steps: [lead, lead]'), "'lead' is listed twice"],
    [chart('chart: funnel, steps: [lead]'), 'a funnel has two steps or more'],
    [chart('chart: funnel', 'note'), 'note has no workflow'],
    [chart('chart: scatter, x: hours'), 'a scatter chart needs y'],
    [
      chart('chart: scatter, x: hours, y: price, measure: count'),
      'chart: scatter takes no measure',
    ],
  ])('%s', (block, message) => {
    const { diagnostics } = loadSpec(files(block));
    expect(diagnostics.map((d) => d.message)).toEqual([message]);
  });
});
