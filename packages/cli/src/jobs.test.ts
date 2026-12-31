// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';
import { jobsCommand } from './jobs.js';

const EXAMPLE = relative(
  process.cwd(),
  fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
);
const at = () => new Date('2026-03-01T07:00:00Z');

describe('specdesk jobs', () => {
  it('lists jobs with their next run, and the last run with a database', async () => {
    const own = [
      'reminders  10 6 * * *  next 2026-03-02T06:10:00.000Z',
      '  purchase_order.late  1 day after delivery_date where status=sent  to $creator',
    ];
    const r = await jobsCommand(['list', EXAMPLE], {}, at);
    expect(r).toEqual({
      code: 0,
      stdout: [
        'overdue_orders  0 6 * * *  flag_overdue  next 2026-03-02T06:00:00.000Z',
        ...own,
      ].join('\n'),
      stderr: '',
    });
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-jobs-')), 'pg');
    try {
      expect((await run(['db', 'apply', EXAMPLE, '--pglite', data])).code).toBe(0);
      const ran = await jobsCommand(['run', EXAMPLE, 'overdue_orders', '--pglite', data], {}, at);
      expect(ran).toEqual({ code: 0, stdout: 'overdue_orders: 0/0 tenant(s) ok', stderr: '' });
      const listed = await jobsCommand(['list', EXAMPLE, '--pglite', data], {}, at);
      expect(listed.stdout).toMatch(/flag_overdue {2}next 2026-03-02T06:00:00.000Z {2}never run$/m);
    } finally {
      rmSync(join(data, '..'), { recursive: true, force: true });
    }
  }, 60_000);

  it('explains usage errors', async () => {
    expect((await jobsCommand(['run', EXAMPLE, 'overdue_orders'], {})).stderr).toMatch(
      /^jobs: no database: pass --pglite <path> or set DATABASE_URL/,
    );
    expect((await jobsCommand(['go', EXAMPLE], {})).stderr).toMatch(
      /^jobs: unknown jobs command 'go'/,
    );
    expect((await jobsCommand(['run', EXAMPLE], {})).code).toBe(2);
  });
});
