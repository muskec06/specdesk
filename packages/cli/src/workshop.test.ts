// SPDX-License-Identifier: AGPL-3.0-or-later
/** examples/workshop (faz-33/05): machines with values that move, on a page and in a component (D-332). */
import {
  applyMigration,
  createIntegrations,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpecDir } from '@specdesk/spec';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { run } from './index.js';

const APP = resolve(import.meta.dirname, '../../../examples/workshop');
const FIXTURES = resolve(import.meta.dirname, '../fixtures/render-workshop');
const UPDATE = process.env['UPDATE_GOLDEN'] === '1';

const CASES: [string, string][] = [
  ['home', '/p/home'],
  ['south', '/p/home?hall=south'],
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
  it('has its script in the docs', () => {
    const docs = readFileSync(resolve(APP, '../../docs/site/signals.md'), 'utf8');
    const script = readFileSync(join(APP, 'send.mjs'), 'utf8');
    expect(docs).toContain(script.slice(script.indexOf('const api')));
  });
});
