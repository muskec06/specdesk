// SPDX-License-Identifier: AGPL-3.0-or-later
/** examples/workshop (faz-33/05): machines with values that move, on a page and in a component (D-332). */
import {
  applyMigration,
  createIntegrations,
  createPlatform,
  createRecordService,
  createSignalAlerts,
  sql,
  testDb,
  toPhysical,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpecDir } from '@specdesk/spec';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { alertWords } from './alert-words.js';
import { run } from './index.js';

const APP = resolve(import.meta.dirname, '../../../examples/workshop');
const FIXTURES = resolve(import.meta.dirname, '../fixtures/render-workshop');
const UPDATE = process.env['UPDATE_GOLDEN'] === '1';

const CASES: [string, string][] = [
  ['home', '/p/home'],
  ['south', '/p/home?hall=south'],
  ['hall', '/p/hall'],
  ['heat', '/p/heat?hall=south'],
  ['round', '/p/round?hall=south'],
  ['machine', '/machine'],
  ['fault', '/fault/@1'],
];

describe('examples/workshop', () => {
  it('checks clean', async () => {
    expect((await run(['check', APP])).stdout).toMatch(/^ok workshop: 2 objects/);
  });

  it.each(CASES)(
    'renders %s',
    async (name, route) => {
      const r = await run(['render', '--text', APP, route]);
      expect(r.stderr).toBe('');
      const file = join(FIXTURES, `${name}.txt`);
      const text = r.stdout + '\n';
      if (UPDATE || !existsSync(file)) writeFileSync(file, text);
      expect(text).toBe(readFileSync(file, 'utf8'));
    },
    30_000,
  );

  it('is told values by the script of the docs', async () => {
    const { model } = await loadSpecDir(APP);
    const db = await testDb();
    await applyMigration(db, toPhysical(model!), { model: model! });
    const tenantId = (await createPlatform(db).createTenant('Plant')).id;
    const { id } = await createRecordService(db, model!).insert({ tenantId }, 'machine', {
      name: 'Lathe',
      hall: 'north',
    });
    const { token } = await createIntegrations(db).add(tenantId, 'plc', { roles: ['sensor'] });
    const app = await createServer({ db, model: model! });
    const url = await app.listen({ port: 0, host: '127.0.0.1' });
    const script = spawn('node', [join(APP, 'send.mjs')], {
      env: { ...process.env, SPECDESK_URL: url, SPECDESK_TOKEN: token },
    });
    let said = '';
    script.stderr.on('data', (d) => (said += String(d)));
    try {
      await vi.waitFor(
        async () => {
          const r = await fetch(`${url}/api/v1/_signals`, {
            headers: { authorization: `Bearer ${token}` },
          });
          const { data } = (await r.json()) as { data: { key: string; value: number }[] };
          expect(data).toEqual([expect.objectContaining({ signal: 'temperature', key: id })]);
        },
        { timeout: 20_000, interval: 250 },
      );
      expect(said).toBe('');
    } finally {
      script.kill();
      await app.close();
      await db.close();
    }
  }, 40_000);
  it('tells the chief once of a machine that stays too hot (faz-34/06)', async () => {
    const { model } = await loadSpecDir(APP);
    const db = await testDb();
    await applyMigration(db, toPhysical(model!), { model: model! });
    const pf = createPlatform(db);
    const tenantId = (await pf.createTenant('Plant')).id;
    for (const [name, role, lang] of [
      ['ann', 'chief', 'en'],
      ['can', 'chief', 'tr'],
      ['dee', 'fitter', 'en'],
    ] as const) {
      const u = await pf.createUser({ email: `${name}@x.test` });
      await pf.addMember(tenantId, u.id, [role]);
      await db.query(sql`UPDATE sd_core.users SET lang = ${lang} WHERE id = ${u.id}`);
    }
    const records = createRecordService(db, model!);
    const ids: string[] = [];
    for (const name of ['Press 1', 'Press 2', 'Saw 1', 'Saw 2'])
      ids.push(
        (
          await records.insert({ tenantId }, 'machine', {
            name,
            hall: 'north',
            // Each machine is judged by its own limit (35/01a).
            max_temperature: name === 'Press 2' ? 90 : 80,
          })
        ).id,
      );
    let now = Date.UTC(2027, 4, 20, 9);
    const alerts = createSignalAlerts(db, model!, { now: () => now, say: alertWords(model!) });
    const heat = model!.app.signals!.find((s) => s.name === 'temperature')!;
    const run = async (seconds: number, value: number, keys: string[]) => {
      for (let i = 0; i < seconds; i += 5) {
        for (const key of keys) alerts.heard(tenantId, heat, key, value, now);
        now += 5000;
        await alerts.look({ sure: () => Promise.resolve(true) });
      }
      const rows = await db.query<{ title: string }>(
        sql`WITH n AS (DELETE FROM sd_core.notifications RETURNING *) SELECT n.title FROM n
          JOIN sd_core.users u ON u.id = n.user_id ORDER BY u.email, n.id`,
      );
      return rows.map((r) => r.title);
    };
    expect(await run(55, 83.2, [ids[0]!])).toEqual([]);
    expect(await run(300, 83.2, ids.slice(0, 2))).toEqual([
      'Limit passed: Temperature · Press 1: 83.2 °C, limit >80 °C (for 1 min)',
      'Sınır aşıldı: Sıcaklık · Press 1: 83,2 °C, sınır >80 °C (1 dk boyunca)',
    ]);
    expect(await run(120, 71, ids)).toEqual([
      'All well again: Temperature · Press 1: 71.0 °C',
      'Yeniden normal: Sıcaklık · Press 1: 71,0 °C',
    ]);
    now += 11 * 60_000;
    const [silent] = await run(5, 71, []);
    expect(silent).toMatch(
      /^No values: Temperature · \w+ \d; \w+ \d; \w+ \d; 1 more \(for 10 min\)$/,
    );
    // A choice: the value is said first, in the language of each (35/01b).
    const mode = model!.app.signals!.find((s) => s.name === 'mode')!;
    for (let i = 0; i < 62; i++) {
      alerts.heard(tenantId, mode, ids[0]!, 'stopped', now);
      now += 5000;
      await alerts.look({ sure: () => Promise.resolve(true) });
    }
    const stopped = await db.query<{ title: string }>(
      sql`SELECT title FROM sd_core.notifications WHERE title LIKE '%: %topped%' OR title LIKE '%Durdu%' ORDER BY title`,
    );
    expect(stopped.map((r) => r.title)).toEqual([
      'Durum: Durdu · Press 1 (5 dk boyunca)',
      'Mode: Stopped · Press 1 (for 5 min)',
    ]);
    await db.close();
  }, 60_000);

  it('has its script in the docs', () => {
    const docs = readFileSync(resolve(APP, '../../docs/site/signals.md'), 'utf8');
    const script = readFileSync(join(APP, 'send.mjs'), 'utf8');
    expect(docs).toContain(script.slice(script.indexOf('const api')));
  });
});
