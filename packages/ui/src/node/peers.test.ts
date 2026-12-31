// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** What stands out from the others on a page and in a notice (faz-35/04, D-349): the odd cellar. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  lookAtWatches,
  sql,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import type { ChartModel, DashboardModel } from '../model/dashboard-models.js';
import { readings, signalChart, type SignalModel } from '../model/signal-values.js';
import { limitWords } from '../model/peers.js';
import { watchNotice } from '../model/watch-notice.js';
import { renderDashboard } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const spec = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: dairy\nroles: [master]\nlanguages: [en, tr]\nsignals: { heat: { type: decimal, of: cellar, stale_after: 1m, unit: "°C", write: [master] } }\n',
  },
  {
    path: 'objects/cellar.yaml',
    text: 'object: cellar\ntitle_field: name\nfields: { name: text }\npermissions: { master: all }\n',
  },
  {
    path: 'objects/weighing.yaml',
    text: 'object: weighing\nfields:\n  cellar: { type: link, to: cellar }\n  loss: { type: decimal, scale: 1 }\npermissions: { master: all }\n',
  },
  {
    path: 'views/weighing.yaml',
    text: `object: weighing
views:
  losses:
    type: report
    label: { en: Losses, tr: Fireler }
    group_by: [cellar]
    measures: [{ measure: 'avg:loss', marks: { above_peers: 30% }, watch: { to: master, back: 0.5 } }]
`,
  },
  {
    path: 'views/_app.yaml',
    text: `pages:
  home:
    type: dashboard
    blocks:
      - chart: { object: weighing, chart: bar, group: cellar, measure: 'avg:loss', marks: { above_peers: 30%, danger: '>9' } }
      - chart: { object: weighing, chart: hbar, limit: 2, group: cellar, measure: 'avg:loss', marks: { above_peers: 30%, below_peers: 30% } }
      - chart: { object: weighing, chart: hbar, group: cellar, filter: 'loss[gt]=4', marks: { above_peers: 30% } }
      - chart: { signal: heat, chart: bar, marks: { above_peers: 20%, danger: '>30' } }
`,
  },
]);
const model = spec.model!;
const LOSS = [4, 4.2, 6, 3.9, 4.1, 2];
let db: Db;
let ctx: Ctx;
let odd = '';
let page: DashboardModel;
const o = { lang: 'en' as const, roles: ['master'] };
const load = () => loadDashboard(createRecordSource(db, model, ctx), model, model.pages![0]!, o);
beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  ctx = { tenantId: (await pf.createTenant('T')).id };
  const u = await pf.createUser({ email: 'ann@x.test' });
  await pf.addMember(ctx.tenantId, u.id, ['master']);
  const svc = createRecordService(db, model);
  for (const [i, loss] of LOSS.entries()) {
    const c = await svc.insert(ctx, 'cellar', { name: `Cellar ${i + 1}` });
    const w = await svc.insert(ctx, 'weighing', { cellar: c.id, loss });
    if (i === 2) odd = w.id;
  }
  page = await load();
}, 60_000);
afterAll(() => db.close());

const texts = (c: ChartModel) => c.points.map((p) => `${p.label} ${p.text}`);
it('is seen in the bars of records', () => {
  const [all, top, few] = page.blocks as ChartModel[];
  expect(texts(all!).filter((x) => x.includes('!'))).toEqual(['Cellar 3 ! 6']);
  expect(all!.points.find((p) => p.mark)).toMatchObject({ label: 'Cellar 3', mark: 'warning' });
  expect(all!.note).toBe('Average Loss: ! is 30% or more above the median of 4.1');
  // Two are shown, all six are compared.
  expect(texts(top!)).toEqual(['Cellar 3 ! 6', 'Cellar 2 4.2']);
  expect(top!.note).toMatch(/30% or more below or 30% or more above the median of 4.1/);
  expect(few!.note).toBe('Count: nothing stands out among fewer than 5 values');
  expect(renderDashboard(page)).toContain('(Average Loss: ! is 30% or more above');
});

it('is seen in the bars of signals, without those that are old', () => {
  const b = page.blocks[3] as SignalModel;
  const now = Date.parse('2028-01-01T12:00:00Z');
  const at = (values: number[], old: number[] = []) => {
    const known = b.keys!.map((k, i) => ({
      signal: 'heat',
      key: k.key,
      value: values[i]!,
      at: new Date(now).toISOString(),
      since: old.includes(i) ? now - 600_000 : now,
    }));
    return signalChart(
      b,
      readings(
        b,
        (k) => known.find((v) => v.key === k),
        () => known,
        now,
        'en',
      ),
      'en',
    );
  };
  const c = at([10, 10, 13, 10, 31, 11]);
  expect(c.points.map((p) => p.text)).toEqual([
    '10 °C',
    '10 °C',
    '! 13 °C',
    '10 °C',
    '!! 31 °C',
    '11 °C',
  ]);
  expect(c.note).toMatch(/above the median of 10.5 °C/);
  const stale = at([10, 10, 13, 10, 31, 11], [2]);
  expect(stale.points[2]).toMatchObject({ text: '13 °C', old: true });
  expect(at([10, 10, 13, 10, 31, 11], [0, 1]).note).toMatch(/fewer than 5/);
});

it('tells once when a cellar begins to stand out, and closes when it is over', async () => {
  let said: string[] = [];
  const look = async (minute: number) => {
    said = [];
    return lookAtWatches(db, model, new Date(Date.parse('2028-01-01T00:00Z') + minute * 60_000), {
      say: async (tx, news, lang) => {
        const text = await watchNotice(
          createRecordSource(tx, model, ctx),
          model,
          news,
          lang === 'tr' ? 'tr' : 'en',
        );
        said.push(text);
        return text;
      },
    });
  };
  const svc = createRecordService(db, model);
  const set = async (loss: number) => {
    const { version } = (await svc.get(ctx, 'weighing', odd))!;
    await svc.update(ctx, 'weighing', odd, { loss, version });
  };
  const open = async () =>
    (
      await db.query<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM sd_core.watches WHERE closed_at IS NULL AND tone IS NOT NULL`,
      )
    )[0]!.n;
  expect(await look(0)).toBe(1);
  expect(said).toEqual(['Warning: Losses · Cellar 3: 6 (30% or more above the median)']);
  expect(await look(10)).toBe(0);
  // 30% above 4.05 is 5.3: 5 is not `back` yet, 4 is.
  await set(5);
  expect([await look(20), await open()]).toEqual([0, 1]);
  await set(4);
  expect([await look(30), await open()]).toEqual([0, 0]);
  await set(7);
  expect(await look(40)).toBe(1);
});

it('says which limit it was', () => {
  const both = { warning: '>8', above_peers: '30%' };
  expect(limitWords(both, 'warning', 9, 'en')).toBe('limit >8');
  expect(limitWords(both, 'warning', 6, 'tr')).toBe('ortancanın 30% veya daha çok üstünde');
  expect(limitWords({ danger: '<1' }, 'danger', 0, 'en')).toBe('limit <1');
});
