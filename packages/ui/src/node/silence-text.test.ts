// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** One of ten bars is silent, and the text form of the page says so (faz-37/06). */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec, modelFor } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import { fillSilence } from '../model/silence.js';
import type { SignalValue } from '../model/source.js';
import { renderDashboard } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const model = loadSpec([
  {
    path: 'app.yaml',
    text: `app: plant
roles: [chief, clerk, own]
signals:
  heat: { type: int, of: machine, write: [chief], alerts: [{ when: '>80', to: chief }] }
  queue: { type: int, read: [chief, clerk], write: [chief], alerts: [{ when: '>8', to: chief }] }
`,
  },
  {
    path: 'objects/machine.yaml',
    text: 'object: machine\ntitle_field: name\nfields: { name: text }\npermissions: { chief: all, clerk: [read], own: { ops: [read], only: own } }\n',
  },
  {
    path: 'views/_app.yaml',
    text: `pages:
  home:
    type: dashboard
    blocks:
      - chart: { signal: queue, chart: hbar }
      - chart: { signal: heat, chart: bar }
      - kpi: { signal: heat, filter: name=M7 }
      - kpi: { signal: queue, key: k77 }
`,
  },
]).model!;
const now = new Date('2027-05-20T09:00:00Z');
let db: Db;
let tenantId = '';
const ids: string[] = [];
const who: Record<string, Ctx> = {};
beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  tenantId = (await pf.createTenant('T')).id;
  for (const role of ['chief', 'clerk', 'own']) {
    const u = await pf.createUser({ email: `${role}@x.test`, full_name: `The ${role}` });
    await pf.addMember(tenantId, u.id, [role]);
    who[role] = { tenantId, userId: u.id, roles: [role] };
  }
  const svc = createRecordService(db, model);
  for (let i = 1; i <= 10; i++)
    ids.push((await svc.insert(who['chief']!, 'machine', { name: `M${i}` })).id);
}, 60_000);
afterAll(() => db.close());

const sourceOf = (role: string) => {
  const mine = modelFor(model, [role]);
  const source = createRecordSource(db, model, who[role]!);
  source.signals = () =>
    Promise.resolve(
      Array.from({ length: 10 }, (_, i): SignalValue[] => [
        {
          signal: 'queue',
          key: `k${i + 1}`,
          value: i,
          at: now.toISOString(),
          age: 0,
          stale: false,
        },
        { signal: 'heat', key: ids[i]!, value: 60, at: now.toISOString(), age: 0, stale: false },
      ]).flat(),
    );
  return { mine, source };
};
const page = async (role: string) => {
  const { mine, source } = sourceOf(role);
  const home = mine.pages!.find((p) => p.name === 'home')!;
  const o = { lang: 'en' as const, now };
  const vm = await loadDashboard(source, mine, home, o);
  await fillSilence(
    source,
    mine,
    vm.blocks.flatMap((b) => (b.kind === 'signal' ? [b] : [])),
    o,
  );
  return renderDashboard(vm, { now });
};
const silent = (text: string) => text.split('\n').filter((l) => l.includes('Silenced'));

it('says which one is silent, by whom and until when', async () => {
  expect(silent(await page('chief'))).toEqual([]);
  const { source } = sourceOf('chief');
  await source.setKeySilence!('queue', ['k3'], 4);
  await source.setSilence!('machine', ids[6]!, 24);
  const text = await page('chief');
  expect(silent(text)).toEqual([
    expect.stringMatching(/^k3: Silenced by The chief until /),
    expect.stringMatching(/^M7: Silenced by The chief until /),
    expect.stringMatching(/^Silenced by The chief until /),
  ]);
  expect(text).toContain('(alerts can be silenced, one or all, or told again)');
  expect(text).toContain('(keys there are: k1, k2, k3, k4, k5, k6, k7, k8, …)');
  // Who is not told reads it all the same, and is offered nothing.
  const clerk = await page('clerk');
  expect(silent(clerk)).toHaveLength(3);
  expect(clerk).not.toContain('(alerts:');
});

it('is not told of a record one may not read', async () => {
  const all = await sourceOf('own').source.keySilences!();
  expect(all).toEqual([{ signal: 'heat', told: false, silenced: [] }]);
  expect((await sourceOf('clerk').source.keySilences!()).at(-1)!.silenced).toMatchObject([
    { key: ids[6] },
  ]);
});
