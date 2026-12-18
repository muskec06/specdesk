// SPDX-License-Identifier: AGPL-3.0-or-later
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';

const EXAMPLE = relative(
  process.cwd(),
  fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
);

describe('specdesk db', () => {
  it('plans, applies and re-plans the example on a PGlite file database', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-db-')), 'pg');
    const plan = await run(['db', 'plan', EXAMPLE, '--pglite', data]);
    expect(plan.code).toBe(0);
    expect(plan.stdout.split('\n').at(-1)).toBe('8 changes planned');

    const apply = await run(['db', 'apply', EXAMPLE, '--pglite', data]);
    expect(apply.stdout.split('\n').slice(0, 2)).toEqual([
      '+ schema app_purchasing',
      '+ table contact',
    ]);
    expect(apply.stdout.split('\n').at(-1)).toBe('8 changes applied');

    expect((await run(['db', 'plan', EXAMPLE, '--pglite', data])).stdout).toBe('no changes');
  }, 30_000);

  it('refuses a destructive change and says how to allow it', async () => {
    const app = join(mkdtempSync(join(tmpdir(), 'specdesk-app-')), 'app');
    cpSync(EXAMPLE, app, { recursive: true });
    const data = join(app, '..', 'pg');
    await run(['db', 'apply', app, '--pglite', data]);
    rmSync(join(app, 'views', 'item.yaml'));
    writeFileSync(
      join(app, 'objects', 'item.yaml'),
      'object: item\ntitle_field: item_name\nfields:\n  item_code: text\n  item_name: text\n  last_price: money\n  image: attachment\n  active: bool\n',
    );
    const r = await run(['db', 'plan', app, '--pglite', data]);
    expect(r.code).toBe(1);
    expect(r.stdout).toMatch(
      /^item\.unit MG002 column 'unit' is not in the spec any more\n {2}hint: /m,
    );
    const forced = await run(['db', 'apply', app, '--pglite', data, '--allow-destructive']);
    expect(forced.code).toBe(0);
    expect(forced.stdout).toMatch(/- column item\.unit/);
  }, 30_000);

  it('prints SQL with --sql', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-db-')), 'pg');
    const r = await run(['db', 'plan', EXAMPLE, '--pglite', data, '--sql']);
    expect(r.stdout.split('\n')[0]).toBe('CREATE SCHEMA IF NOT EXISTS "app_purchasing";');
  }, 30_000);

  it('needs a database and a known subcommand', async () => {
    const saved = process.env['DATABASE_URL'];
    delete process.env['DATABASE_URL'];
    expect((await run(['db', 'plan', EXAMPLE])).stderr).toMatch(/no database/);
    if (saved !== undefined) process.env['DATABASE_URL'] = saved;
    expect((await run(['db', 'push', EXAMPLE])).stderr).toMatch(/unknown db command 'push'/);
    expect((await run(['db', 'plan', EXAMPLE, '--nope'])).code).toBe(2);
  });
});
