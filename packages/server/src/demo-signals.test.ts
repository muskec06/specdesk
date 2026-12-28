// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpec, type SignalDef } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer } from './app.js';
import { demoValue } from './demo-signals.js';

const model = loadSpec([
  {
    path: 'app.yaml',
    text: `app: plant
roles: [chief, sensor]
signals:
  heat: { type: decimal, of: room, write: [sensor], stale_after: 2s, sample: [20.5, 60] }
  queue: { type: int, read: [chief], write: [sensor], stale_after: 2s, sample: [3, 0, 8] }
  silent: { type: int, read: [chief], write: [sensor] }
`,
  },
  {
    path: 'objects/room.yaml',
    text: 'object: room\nfields: { name: text }\npermissions: { chief: all, sensor: [read] }\n',
  },
]).model!;

describe('values of a demo (D-332)', () => {
  const def = (more: Partial<SignalDef>) => ({ name: 's', ...more }) as SignalDef;
  const run = (d: SignalDef, i: number) =>
    Array.from({ length: 120 }, (_, s) => demoValue(d, i, 1_800_000_000_000 + s * 2000));

  it('swing around their samples', () => {
    const heat = run(def({ type: 'decimal', sample: [20.5, 60] }), 1) as number[];
    expect(new Set(heat).size).toBeGreaterThan(40);
    expect(Math.min(...heat)).toBeGreaterThanOrEqual(55.2);
    expect(Math.max(...heat)).toBeLessThanOrEqual(64.8);
    expect(heat.every((v) => Number(v.toFixed(1)) === v)).toBe(true);

    const speed = def({ type: 'int', sample: [1, 0, 900] });
    expect((run(speed, 0) as number[]).every((v) => Number.isInteger(v) && v >= 0)).toBe(true);
    // What stands still in the samples stands still here.
    expect(new Set(run(speed, 1))).toEqual(new Set([0]));
    expect(new Set(run(def({ type: 'select', sample: ['on', 'off'] }), 0))).toEqual(
      new Set(['on', 'off']),
    );
  });

  let db: Db;
  beforeAll(async () => {
    db = await testDb();
    await applyMigration(db, toPhysical(model), { model });
  });
  afterAll(() => db.close());

  it('are there without a source, only in a demo and only with samples', async () => {
    const pf = createPlatform(db);
    const tenantId = (await pf.createTenant('Demo')).id;
    const chief = (await pf.createUser({ email: 'chief@demo.example' })).id;
    await pf.addMember(tenantId, chief, ['chief']);
    const room = await createRecordService(db, model).insert({ tenantId }, 'room', { name: 'A' });
    const headers = {
      authorization: `Bearer ${(await pf.issueToken(tenantId, chief, { kind: 'session' })).token}`,
    };
    const read = async (app: Awaited<ReturnType<typeof createServer>>) =>
      (await app.inject({ url: '/api/v1/_signals', headers })).json().data as {
        signal: string;
        key: string;
        value: number;
      }[];

    const demo = await createServer({ db, model, demo: { tenantId, users: { chief } } });
    try {
      await vi.waitFor(async () => expect(await read(demo)).toHaveLength(4));
      const first = await read(demo);
      expect(first.map((v) => `${v.signal}:${v.key}`).sort()).toEqual([
        `heat:${room.id}`,
        'queue:queue 1',
        'queue:queue 2',
        'queue:queue 3',
      ]);
      await vi.waitFor(async () => expect(await read(demo)).not.toEqual(first), 5000);
    } finally {
      await demo.close();
    }
    const plain = await createServer({ db, model });
    try {
      await new Promise((r) => setTimeout(r, 300));
      expect(await read(plain)).toEqual([]);
    } finally {
      await plain.close();
    }
  });
});
