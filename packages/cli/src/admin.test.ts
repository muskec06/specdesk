// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adminCommand } from './admin.js';
import { run } from './index.js';

describe('specdesk admin', () => {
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
    const agent = await run(['admin', 'create-user', 'bot@acme.test', ...db]);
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
