// SPDX-License-Identifier: AGPL-3.0-or-later
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PLATFORM_SCHEMA_VERSION,
  applyMigration,
  toPhysical,
  createPgliteDb,
  createPlatform,
  createRecordService,
} from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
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

  it('tells how many records break a new rule between fields, and keeps them', async () => {
    const app = join(mkdtempSync(join(tmpdir(), 'specdesk-rule-')), 'app');
    mkdirSync(join(app, 'objects'), { recursive: true });
    writeFileSync(join(app, 'app.yaml'), 'app: r\nroles: [a]\n');
    const object = (more: string) =>
      writeFileSync(
        join(app, 'objects', 'trip.yaml'),
        `object: trip\nnaming: T-{###}\nfields: { from_day: date, to_day: date }\npermissions: { a: all }\n${more}`,
      );
    const data = join(app, '..', 'pg');
    object('');
    await run(['db', 'apply', app, '--pglite', data]);
    const db = await createPgliteDb(data);
    await db.exec(`INSERT INTO app_r.trip (id, tenant_id, record_name, from_day, to_day)
      SELECT gen_random_uuid(), gen_random_uuid(), 'T-' || n, '2027-01-05', '2027-01-04'::date + n
      FROM generate_series(0, 3) n`);
    await db.close();
    object('checks: { order: { must: to_day >= from_day, message: It ends first } }\n');
    const line =
      "! trip: 1 record breaks the rule 'order', e.g. T-0; kept until one of its values changes";
    for (const sub of ['plan', 'apply'])
      expect((await run(['db', sub, app, '--pglite', data])).stdout).toBe(`${line}\nno changes`);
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

  it('finds a history that was changed in the database itself', async () => {
    const pglite = join(mkdtempSync(join(tmpdir(), 'specdesk-verify-')), 'pg');
    expect((await run(['db', 'apply', EXAMPLE, '--pglite', pglite])).code).toBe(0);
    const db = await createPgliteDb(pglite);
    const model = (await loadSpecDir(EXAMPLE)).model!;
    const tenant = await createPlatform(db).createTenant('T');
    const ctx = { tenantId: tenant.id, roles: ['buyer'] };
    const s = await createRecordService(db, model).insert(ctx, 'supplier', { supplier_name: 'A' });
    await db.close();
    const verify = () => run(['db', 'verify', '--pglite', pglite]);
    expect(await verify()).toMatchObject({ code: 0, stdout: '1 entries of 1 histories: all fit' });
    const again = await createPgliteDb(pglite);
    await again.exec("UPDATE sd_core.audit SET action = 'update'");
    await again.close();
    const r = await verify();
    expect(r.code).toBe(1);
    expect(r.stdout).toContain(`! purchasing/supplier/${s.id}: the entry of `);
    expect(r.stdout).toMatch(/was changed \(entry .*\n1 entries of 1 histories: 1 do not fit$/);
    expect((await run(['db', 'verify', EXAMPLE])).code).toBe(2);
  }, 30_000);

  it('gives back what a rename by an earlier version left (faz-41/01)', async () => {
    const at = mkdtempSync(join(tmpdir(), 'specdesk-names-'));
    const [app, pglite] = [join(at, 'app'), join(at, 'pg')];
    const object = (text: string, name: string) => {
      mkdirSync(join(app, 'objects'), { recursive: true });
      writeFileSync(join(app, 'objects', `${name}.yaml`), `object: ${name}\n${text}`);
    };
    object('fields: { size: int }\npermissions: { boss: all }\n', 'hall');
    writeFileSync(join(app, 'app.yaml'), 'app: party\nroles: [boss]\n');
    const say = async (...args: string[]) => {
      const r = await run(['db', ...args, '--pglite', pglite]);
      return `${r.code} ${r.stdout}${r.stderr}`;
    };
    await say('apply', app);
    const db = await createPgliteDb(pglite);
    const tenant = await createPlatform(db).createTenant('T');
    const old = (await loadSpecDir(app)).model!;
    const ctx = { tenantId: tenant.id, roles: ['boss'] };
    await createRecordService(db, old).insert(ctx, 'hall', { size: 3 });
    rmSync(join(app, 'objects', 'hall.yaml'));
    object('renamed_from: hall\nfields: { size: int }\npermissions: { boss: all }\n', 'venue');
    // As it was done before: without the names of the platform.
    await applyMigration(db, toPhysical((await loadSpecDir(app)).model!));
    await db.close();
    object('fields: { size: int }\npermissions: { boss: all }\n', 'venue');
    expect(await say('apply', app)).toBe(
      `0 ! hall: 1 row of history, comments and settings, of records of venue; specdesk db names ${app} --give hall=venue gives them back\nno changes`,
    );
    expect(await say('names', app, '--give', 'hall')).toMatch(/^2 cli --give takes/);
    expect(await say('names', app, '--give', 'hall=nix')).toMatch(/^2 cli no object 'nix'/);
    expect(await say('names', app, '--give', 'hall=venue')).toBe(
      '0 hall -> venue: given\nevery name is one of the spec',
    );
    expect(await say('verify')).toBe('0 1 entries of 1 histories: all fit');
  }, 60_000);

  it('needs a database and a known subcommand', async () => {
    const saved = process.env['DATABASE_URL'];
    delete process.env['DATABASE_URL'];
    expect((await run(['db', 'plan', EXAMPLE])).stderr).toMatch(/no database/);
    if (saved !== undefined) process.env['DATABASE_URL'] = saved;
    expect((await run(['db', 'push', EXAMPLE])).stderr).toMatch(/unknown db command 'push'/);
    expect((await run(['db', 'plan', EXAMPLE, '--nope'])).code).toBe(2);
  });
});

describe('a database of a newer release', () => {
  it('is left alone with a short message', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-newer-')), 'pg');
    const db = await createPgliteDb(data);
    await db.exec(`CREATE SCHEMA sd_core; CREATE TABLE sd_core.meta (key text PRIMARY KEY, value text);
      INSERT INTO sd_core.meta VALUES ('platform_schema', '999')`);
    await db.close();
    const r = await run(['db', 'apply', EXAMPLE, '--pglite', data]);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(
      /^database:sd_core\.meta PL010 platform schema 999 is newer[^\n]*\n {2}hint: /,
    );
  }, 30_000);
});

describe('specdesk upgrade --check', () => {
  it('reports what upgrading a Phase 8 database would change, then nothing', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-upgrade-')), 'pg');
    const db = await createPgliteDb(data);
    await db.exec(
      readFileSync(
        new URL('../../core/fixtures/release-faz8-platform-v1.sql', import.meta.url),
        'utf8',
      ),
    );
    await db.close();

    const check = await run(['upgrade', EXAMPLE, '--check', '--pglite', data]);
    expect(check.code).toBe(1);
    expect(check.stdout.split('\n')).toEqual([
      `platform schema: 1 -> ${PLATFORM_SCHEMA_VERSION}`,
      'app: 7 changes pending',
      '  + table contact',
      '  + column purchase_order.amends uuid',
      '  + column purchase_order.replaced_by uuid',
      '  + index item (created_at, id)',
      '  + index purchase_order (created_at, id)',
      '  + index purchase_request (created_at, id)',
      '  + index supplier (created_at, id)',
      expect.stringMatching(/^take a backup first: specdesk admin backup /),
    ]);

    expect((await run(['db', 'apply', EXAMPLE, '--pglite', data])).code).toBe(0);
    const after = await run(['upgrade', EXAMPLE, '--check', '--pglite', data]);
    expect(after).toMatchObject({ code: 0 });
    expect(after.stdout).toBe(
      `platform schema: ${PLATFORM_SCHEMA_VERSION} (up to date)\napp: no changes`,
    );
  }, 30_000);

  it('needs --check and a database', async () => {
    expect((await run(['upgrade', EXAMPLE])).stderr).toMatch(/pass --check/);
    const saved = process.env['DATABASE_URL'];
    delete process.env['DATABASE_URL'];
    expect((await run(['upgrade', EXAMPLE, '--check'])).stderr).toMatch(/no database/);
    if (saved !== undefined) process.env['DATABASE_URL'] = saved;
  });
});
