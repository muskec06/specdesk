// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records from before `naming` get numbers, and a title stands for a record (faz-36/02). */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPgliteDb, createPlatform, createRecordService, sql } from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { dataCommand } from './data.js';
import { run } from './index.js';
import { renderCommand } from './render.js';

it('numbers a hundred records in the order they were made', async () => {
  const root = mkdtempSync(join(tmpdir(), 'specdesk-number-'));
  const app = join(root, 'bakery');
  const db = ['--pglite', join(root, 'db')];
  await run(['scaffold', 'app', app, '--roles', 'chief']);
  await run(['scaffold', 'object', app, 'oven', '--fields', 'name:text!,place:text']);
  await run(['scaffold', 'workflow', app, 'oven', '--states', 'cold > heat:hot']);
  await run(['db', 'apply', app, ...db]);
  const tenant = (await run(['admin', 'create-tenant', 'T', ...db])).stdout.split(' ')[1]!;
  await run(['admin', 'create-user', 'cy@x.test', ...db]);
  await run(['admin', 'add-member', tenant, 'cy@x.test', 'chief', ...db]);
  const { model } = await loadSpecDir(app);
  let pg = await createPgliteDb(join(root, 'db'));
  const user = (await createPlatform(pg).findUserByEmail('cy@x.test'))!;
  const ctx = { tenantId: tenant, userId: user.id, roles: ['chief'] };
  const svc = createRecordService(pg, model!);
  const ids: string[] = [];
  for (let i = 1; i <= 100; i++)
    ids.push((await svc.insert(ctx, 'oven', { name: i > 98 ? 'Twin' : `Deck ${i}` })).id);
  // Made in the order of the ids, but the first of them last year.
  await pg.query(
    sql`UPDATE app_bakery.oven SET created_at = '2025-03-01T00:00:00Z' WHERE id = ${ids[1]!}`,
  );
  await pg.close();

  const cy = [...db, '--user', 'cy@x.test'];
  const heat = (ref: string) => dataCommand(['transition', app, 'oven', ref, 'heat', ...cy], {});
  expect((await heat('Deck 2')).stderr).toBe('');
  expect((await heat('Deck')).stderr).toBe('oven DA003 record Deck not found');
  expect((await heat('Twin')).stderr).toMatch(
    /^oven DA003 record Twin is not one alone\n {2}hint: /,
  );

  expect((await run(['db', 'number', app, 'oven', ...db])).stderr).toMatch(/oven has no naming/);
  const file = join(app, 'objects/oven.yaml');
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace('fields:', 'naming: "OV-{YYYY}-{###}"\nfields:'),
  );
  expect((await run(['db', 'apply', app, ...db])).stdout).toContain(
    `! oven: 100 records have no number; specdesk db number ${app} oven gives them one`,
  );
  const done = await run(['db', 'number', app, 'oven', ...db]);
  expect(done.stdout).toMatch(/^oven: 100 numbered, OV-2025-001 to OV-\d{4}-099$/);
  expect((await run(['db', 'number', app, 'oven', ...db])).stdout).toBe('oven: 0 numbered');
  expect((await run(['db', 'verify', ...db])).stdout).toMatch(/all fit/);
  expect((await run(['db', 'apply', app, ...db])).stdout).not.toContain('no number');

  pg = await createPgliteDb(join(root, 'db'));
  const now = createRecordService(pg, (await loadSpecDir(app)).model!);
  const names = [];
  for (const i of [0, 1, 2, 99]) names.push((await now.get(ctx, 'oven', ids[i]!))!.record_name);
  expect(names.map((n) => n.slice(-3))).toEqual(['001', '001', '002', '099']);
  // The next one goes on from there, and the history tells of the number.
  expect((await now.insert(ctx, 'oven', { name: 'New' })).record_name).toMatch(/-100$/);
  expect((await now.history(ctx, 'oven', ids[1]!))[0]).toMatchObject({
    changes: { record_name: [null, 'OV-2025-001'] },
  });
  await pg.close();
  const page = await renderCommand(['--text', app, `/oven/${ids[1]!}`, ...cy], {});
  expect(page.stdout).toContain('OV-2025-001');
  expect(page.stdout).toMatch(/Number: — → OV-2025-001/);
}, 60_000);
