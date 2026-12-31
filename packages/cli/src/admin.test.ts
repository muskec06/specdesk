// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPgliteDb, createPlatform, sql } from '@specdesk/core';
import { describe, expect, it } from 'vitest';
import { adminCommand } from './admin.js';
import { run } from './index.js';

describe('specdesk admin', () => {
  it('lists what a keeping time would take and changes nothing (faz-26/04)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'specdesk-keeping-'));
    const app = join(dir, 'app');
    mkdirSync(join(app, 'objects'), { recursive: true });
    writeFileSync(join(app, 'app.yaml'), 'app: keepcli\nroles: [clerk]\n');
    const note = (keep: string) =>
      writeFileSync(
        join(app, 'objects/note.yaml'),
        `object: note\ntitle_field: name\n${keep}fields:\n  name: { type: text }\n  day: { type: date }\npermissions:\n  clerk: all\n`,
      );
    const data = ['--pglite', join(dir, 'pg')];
    const list = () => run(['admin', 'keeping', app, ...data]);
    note('');
    await run(['admin', 'create-tenant', 'Acme', ...data]);
    expect((await list()).stdout).toBe('no object with a keeping time (keep in the object file)');
    note('keep: { after: day, for: 1 year, then: delete }\n');
    expect((await run(['db', 'apply', app, ...data])).code).toBe(0);
    const db = await createPgliteDb(data[1]!);
    await db.exec(`INSERT INTO app_keepcli.note (id, tenant_id, record_name, name, day)
      SELECT ('0193a000-0000-7000-8000-00000000000' || n)::uuid, t.id, 'N' || n, 'N' || n, d::date
      FROM sd_core.tenants t, (VALUES (1, '2001-02-03'), (2, '2999-01-01')) v (n, d)`);
    await db.close();
    for (let i = 0; i < 2; i++)
      expect((await list()).stdout).toBe(
        [
          'Acme: note delete 1 year after day: off; 1 past the time, 0 more in 30 days',
          '  2001-02-03 0193a000-0000-7000-8000-000000000001 N1',
          'turn on: specdesk admin keeping <app-dir> on <object> --user <admin>, or at /admin/personal',
        ].join('\n'),
      );
  }, 30_000);

  it('sets up a tenant, a user, a membership and an API key', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-admin-')), 'pg');
    const db = ['--pglite', data];
    const t = await run(['admin', 'create-tenant', 'Acme', ...db]);
    expect(t.stdout).toMatch(/^tenant [0-9a-f-]{36} Acme$/);
    const tenant = t.stdout.split(' ')[1]!;

    const u = await adminCommand(['create-user', 'ann@acme.test', '--name', 'Ann', ...db], {
      SPECDESK_PASSWORD: 'secret-pw',
    });
    expect(u.stdout).toMatch(/^user [0-9a-f-]{36} ann@acme\.test$/);
    const agent = await run(['admin', 'create-user', 'bot@acme.test', '--lang', 'tr', ...db]);
    expect(
      (await run(['admin', 'create-user', 'x@acme.test', '--lang', 'turkish', ...db])).stderr,
    ).toMatch(/^cli --lang is a language of two letters/);
    expect(agent.stdout).toContain('(no password: API keys only)');
    expect((await run(['admin', 'create-user', 'ann@acme.test', ...db])).stderr).toBe(
      "user.email PL002 'ann@acme.test' is already registered",
    );

    expect(
      (await run(['admin', 'add-member', tenant, 'ann@acme.test', 'buyer,approver', ...db])).stdout,
    ).toBe('member ann@acme.test roles buyer,approver');
    const k = await run([
      'admin',
      'create-key',
      tenant,
      'ann@acme.test',
      '--roles',
      'buyer',
      '--days',
      '7',
      ...db,
    ]);
    const [head, key] = k.stdout.split('\n');
    expect(head).toMatch(/^key [0-9a-f-]{36} expires \d{4}-/);
    expect(key).toMatch(/^sdk_/);
    expect(
      (await run(['admin', 'create-key', tenant, 'ann@acme.test', '--agent', ...db])).stdout,
    ).toMatch(/^agent key [0-9a-f-]{36}\nsdk_/);
    expect(
      (await run(['admin', 'create-key', tenant, 'ann@acme.test', '--roles', 'admin', ...db]))
        .stderr,
    ).toBe('token.roles PL003 user does not have role(s) admin');
    expect((await run(['admin', 'create-key', tenant, 'zed@acme.test', ...db])).stderr).toBe(
      "user.email PL004 no user 'zed@acme.test'",
    );
    expect(
      (
        await run([
          'admin',
          'add-member',
          '0190a5d6-4e3f-7c2b-9a1d-1234567890ab',
          'ann@acme.test',
          'x',
          ...db,
        ])
      ).stderr,
    ).toBe('tenant PL005 no such tenant');

    // Ann's password may be known to the admin of Acme (D-230).
    const other = (await run(['admin', 'create-tenant', 'Other', ...db])).stdout.split(' ')[1]!;
    const add = ['admin', 'add-member', other, 'ann@acme.test', 'buyer', ...db];
    expect((await run(add)).stderr).toMatch(/^member PL029 ann@acme\.test belongs to another/);
    expect((await run([...add, '--shared'])).code).toBe(0);
  }, 30_000);

  it('sets up a first tenant and an admin once (admin init)', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-admin-')), 'pg');
    const app = fileURLToPath(new URL('../../../examples/purchasing', import.meta.url));
    const r = await adminCommand(['init', app, '--email', 'boss@acme.test', '--pglite', data], {});
    const [tenant, admin, password, note] = r.stdout.split('\n');
    expect(tenant).toMatch(/^tenant [0-9a-f-]{36} Acme Trading Ltd$/);
    expect(admin).toBe('admin boss@acme.test roles requester,buyer,approver,admin');
    expect(password).toMatch(/^password [\w-]{16}$/);
    expect(note).toBe('(shown once; store it now)');
    const again = await adminCommand(
      ['init', app, '--email', 'x@acme.test', '--tenant', 'B', '--pglite', data],
      { SPECDESK_PASSWORD: 'given-pw' },
    );
    expect(again.stderr).toBe('tenant PL009 the database already has tenants');
    expect((await adminCommand(['init', app, '--pglite', data], {})).stderr).toMatch(
      /^cli init needs --email/,
    );
  }, 30_000);

  it('backs up an app with its files and restores it into an empty database', async () => {
    const root = mkdtempSync(join(tmpdir(), 'specdesk-admin-'));
    const app = fileURLToPath(new URL('../../../examples/purchasing', import.meta.url));
    const src = ['--pglite', join(root, 'src')];
    await adminCommand(['init', app, '--email', 'boss@acme.test', ...src], {
      SPECDESK_PASSWORD: 'pw-1234',
    });
    // An attachment at key tenant/object/id.
    mkdirSync(join(root, 'src.files', 't-1', 'supplier'), { recursive: true });
    writeFileSync(join(root, 'src.files', 't-1', 'supplier', 'a-1'), 'hello');
    const out = join(root, 'acme.sdbackup');
    const b = await adminCommand(['backup', app, '--out', out, ...src], {});
    expect(b.stdout).toMatch(/^backup .*acme\.sdbackup: \d+ tables, 3 rows, 1 files$/);

    const dst = ['--pglite', join(root, 'dst'), '--files', join(root, 'dst-files')];
    const r = await adminCommand(['restore', app, out, ...dst], {});
    expect(r.stdout).toMatch(
      /^restored .*acme\.sdbackup \(purchasing, .*\): \d+ tables, 3 rows, 1 files$/,
    );
    expect(readFileSync(join(root, 'dst-files', 't-1', 'supplier', 'a-1'), 'utf8')).toBe('hello');
    expect((await adminCommand(['restore', app, out, ...dst], {})).stderr).toMatch(
      /acme\.sdbackup BK004 the database has tenants; restore needs an empty database$/,
    );
    expect((await adminCommand(['backup', app, ...src], {})).stderr).toMatch(
      /^cli backup needs --out/,
    );
  }, 60_000);

  it('takes an organisation out and builds it again from the file (faz-26/05)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'specdesk-takeout-'));
    const app = fileURLToPath(new URL('../../../examples/inventory', import.meta.url));
    const db = ['--pglite', join(dir, 'pg')];
    await adminCommand(['init', app, '--email', 'ann@acme.test', '--tenant', 'Acme', ...db], {
      SPECDESK_PASSWORD: 'a long password',
    });
    expect((await run(['db', 'apply', app, ...db])).code).toBe(0);
    await run(['admin', 'create-tenant', 'Other', ...db]);
    const zip = join(dir, 'acme.zip');
    const many = await run(['admin', 'take-out', app, '--out', zip, ...db]);
    expect(many.stderr).toMatch(
      /^2 organisations; name one with --tenant <id>\n {2}[0-9a-f-]{36} Acme/,
    );
    const tenant = many.stderr.split('\n')[1]!.trim().split(' ')[0]!;
    const made = await run(['admin', 'take-out', app, '--out', zip, '--tenant', tenant, ...db]);
    expect(made.stdout).toMatch(/: \d+ rows, 0 files\nit holds everything of the organisation/);
    const out = join(dir, 'out');
    execFileSync('unzip', ['-q', zip, '-d', out]);

    // As README.txt in the file says; the packages came along.
    const spec = join(out, 'spec');
    expect((await run(['check', spec])).code).toBe(0);
    expect(existsSync(join(spec, 'packages/contacts/specdesk.yaml'))).toBe(true);
    const fresh = ['--pglite', join(dir, 'fresh')];
    expect((await run(['admin', 'restore', spec, out, ...fresh])).stdout).toMatch(/^restored /);
    const login = async () => {
      const x = await createPgliteDb(fresh[1]!);
      const u = await createPlatform(x).checkPassword('ann@acme.test', 'a long password');
      await x.close();
      return u?.email;
    };
    expect(await login()).toBeUndefined();
    const set = await adminCommand(['set-password', 'ann@acme.test', ...fresh], {
      SPECDESK_PASSWORD: 'a long password',
    });
    expect(set.stdout).toBe('password of ann@acme.test is set; their sessions have ended');
    expect(await login()).toBe('ann@acme.test');
    rmSync(dir, { recursive: true, force: true });
  }, 60_000);

  it('lists backup files without a database (faz-13/02)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'specdesk-admin-'));
    const app = fileURLToPath(new URL('../../../examples/purchasing', import.meta.url));
    const src = ['--pglite', join(root, 'db')];
    await adminCommand(['create-tenant', 'Acme', ...src], {});
    const dir = join(root, 'backups');
    mkdirSync(dir);
    expect((await adminCommand(['backups', dir], {})).stdout).toBe(`${dir}: no backups`);
    await adminCommand(
      ['backup', app, '--out', join(dir, 'purchasing-20260301-020000.sdbackup'), ...src],
      {},
    );
    writeFileSync(join(dir, 'broken.sdbackup'), 'x');
    const out = (await adminCommand(['backups'], { BACKUP_DIR: dir })).stdout.split('\n');
    expect(out[0]).toMatch(
      /^purchasing-20260301-020000\.sdbackup {2}[\d.]+ K?B {2}purchasing {2}20\d\d-/,
    );
    expect(out[1]).toMatch(/^broken\.sdbackup {2}1 B {2}unreadable: BK001/);
    expect(out[2]).toBe(
      `2 backup(s) in ${dir}; restore with specdesk admin restore <app-dir> <file>`,
    );
    expect((await adminCommand(['backups'], {})).stderr).toMatch(/^cli backups needs a directory/);
  }, 30_000);

  it('lists the outbox and queues failed emails again (faz-11/01)', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-admin-')), 'pg');
    const t = await run(['admin', 'create-tenant', 'Acme', '--pglite', data]);
    const tenant = t.stdout.split(' ')[1]!;
    expect((await run(['admin', 'outbox', '--pglite', data])).stdout).toBe('outbox: empty');
    const db = await createPgliteDb(data);
    const id = '01a27e6d-ac49-7000-814c-1b4b3eea7c45';
    await db.query(sql`INSERT INTO sd_core.outbox
      (id, tenant_id, channel, recipient, subject, body, status, attempts, last_error)
      VALUES (${id}, ${tenant}, 'email', 'ann@acme.test', 'PO-1 was approved', 'PO-1 was approved',
        'failed', 5, '550 no such user')`);
    await db.close();
    expect((await run(['admin', 'outbox', '--status', 'failed', '--pglite', data])).stdout).toBe(
      `${id} failed 5x ann@acme.test "PO-1 was approved"  550 no such user`,
    );
    expect((await run(['admin', 'outbox-retry', 'failed', '--pglite', data])).stdout).toBe(
      '1 message(s) queued again',
    );
    expect((await run(['admin', 'outbox', '--pglite', data])).stdout).toMatch(/ queued 0x /);
    expect((await run(['admin', 'webhooks', '--pglite', data])).stdout).toBe(
      'webhooks: no deliveries',
    );
    const db2 = await createPgliteDb(data);
    await db2.query(sql`INSERT INTO sd_core.outbox
      (id, tenant_id, channel, recipient, subject, body, status, attempts, response)
      VALUES ('01a27e6d-ac49-7000-814c-1b4b3eea7c46', ${tenant}, 'webhook', 'erp',
        'purchase_order.approve', '{}', 'sent', 1, '200 ok')`);
    await db2.close();
    expect((await run(['admin', 'webhooks', '--pglite', data])).stdout).toBe(
      '01a27e6d-ac49-7000-814c-1b4b3eea7c46 sent 1x erp purchase_order.approve  200 ok',
    );
    expect((await run(['admin', 'outbox', '--status', 'x', '--pglite', data])).stderr).toMatch(
      /^cli invalid --status 'x'/,
    );
  }, 30_000);

  it('adds, lists, rotates and revokes an integration key (faz-11/03a)', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-admin-')), 'pg');
    const db = ['--pglite', data];
    const tenant = (await run(['admin', 'create-tenant', 'Acme', ...db])).stdout.split(' ')[1]!;
    const add = await run([
      'admin',
      'integration',
      'add',
      tenant,
      'erp',
      '--roles',
      'buyer',
      '--read',
      'purchase_order',
      '--write',
      'supplier',
      '--rate',
      '60',
      ...db,
    ]);
    const [head, key, line, note] = add.stdout.split('\n');
    expect(head).toBe('integration erp');
    expect(key).toMatch(/^key [0-9a-f-]{36}$/);
    expect(line).toMatch(/^sdk_/);
    expect(note).toBe('(shown once; store it now)');
    expect((await run(['admin', 'integration', 'list', tenant, ...db])).stdout).toMatch(
      /^erp roles buyer read purchase_order write supplier rate 60\/min key [0-9a-f-]{36} used 0x last never$/,
    );
    expect((await run(['admin', 'integration', 'rotate', tenant, 'erp', ...db])).stdout).toMatch(
      /^integration erp: old key revoked\nkey /,
    );
    expect((await run(['admin', 'integration', 'revoke', tenant, 'erp', ...db])).stdout).toBe(
      'integration erp: 1 key(s) revoked',
    );
    expect((await run(['admin', 'integration', 'list', tenant, ...db])).stdout).toMatch(
      /no live key$/,
    );
    expect((await run(['admin', 'integration', 'add', tenant, 'x', ...db])).stderr).toMatch(
      /^cli integration add needs --roles a,b/,
    );
    expect(
      (await run(['admin', 'integration', 'add', tenant, 'Bad Name', '--roles', 'buyer', ...db]))
        .stderr,
    ).toBe("integration.name PL011 invalid integration name 'Bad Name'");
  }, 30_000);

  it('prints usage and checks arguments', async () => {
    expect((await run(['admin'])).stdout).toMatch(/^usage: specdesk admin/);
    expect((await run(['admin', 'drop-all'])).stderr).toMatch(
      /^cli unknown admin command 'drop-all'/,
    );
    expect((await run(['admin', 'add-member', 'x'])).stderr).toMatch(
      /^cli add-member needs 3 argument/,
    );
    expect((await adminCommand(['create-tenant', 'A'], {})).stderr).toMatch(/^cli no database/);
  });
});
