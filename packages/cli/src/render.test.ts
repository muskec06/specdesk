// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';

const EXAMPLE = relative(
  process.cwd(),
  fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
);
const FIXTURES = fileURLToPath(new URL('../fixtures/render/', import.meta.url));
const UPDATE = process.env['UPDATE_GOLDEN'] === '1';

const CASES: [string, string[]][] = [
  ['nav', ['/']],
  ['inbox', ['/_inbox']],
  ['dashboard', ['/p/overview']],
  ['home-page', ['/p/home']],
  ['home-page-approver-tr', ['/p/home', '--as', 'approver', '--lang', 'tr']],
  ['po-list', ['/purchase_order']],
  ['po-form', ['/purchase_order/@1']],
  ['po-board', ['/purchase_order/views/board']],
  ['po-calendar', ['/purchase_order/views/schedule']],
  [
    'po-calendar-week-tr',
    ['/purchase_order/views/schedule?_mode=week&_at=2027-01-14', '--lang', 'tr'],
  ],
  ['po-report', ['/purchase_order/views/spend']],
  [
    'po-report-tr-filtered',
    ['/purchase_order/views/spend?order_date[gte]=2027-01-10', '--lang', 'tr'],
  ],
  ['po-print', ['/purchase_order/@1/print']],
  ['po-print-tr', ['/purchase_order/@2/print/order_print', '--lang', 'tr']],
  ['supplier-print-default', ['/supplier/@1/print']],
  ['supplier-browse', ['/supplier/views/browse/@1']],
  [
    'pr-list-requester-tr',
    ['/purchase_request?sort=-request_date&limit=3', '--as', 'requester', '--lang', 'tr'],
  ],
  ['pr-new', ['/purchase_request/new']],
  ['pr-form', ['/purchase_request/@1']],
  ['item-list', ['/item?sort=item_code&limit=8']],
  ['supplier-list', ['/supplier']],
  ['supplier-form', ['/supplier/@1']],
  ['item-form-approver', ['/item/@2', '--as', 'approver']],
];

describe('specdesk render --text', () => {
  it.each(CASES)(
    '%s',
    async (name, args) => {
      const r = await run(['render', '--text', EXAMPLE, ...args]);
      expect(r.stderr).toBe('');
      expect(r.code).toBe(0);
      const file = join(FIXTURES, `${name}.txt`);
      const text = r.stdout + '\n';
      if (UPDATE || !existsSync(file)) writeFileSync(file, text);
      expect(text).toBe(readFileSync(file, 'utf8'));
      expect(text.split('\n').length).toBeLessThan(45);
    },
    30_000,
  );

  it('renders screens of a real database for a user', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-render-')), 'pg');
    await run(['db', 'apply', EXAMPLE, '--pglite', data]);
    const tenant = (await run(['admin', 'create-tenant', 'Acme', '--pglite', data])).stdout.split(
      ' ',
    )[1]!;
    await run(['admin', 'create-user', 'rita@acme.test', '--pglite', data]);
    await run(['admin', 'add-member', tenant, 'rita@acme.test', 'requester', '--pglite', data]);
    const r = await run([
      'render',
      '--text',
      EXAMPLE,
      '/purchase_order',
      '--pglite',
      data,
      '--user',
      'rita@acme.test',
    ]);
    expect(r.stdout).toBe('[list purchase_order] 0 of 0 · sort -order_date,record_name\n(no rows)');
    const nobody = await run([
      'render',
      '--text',
      EXAMPLE,
      '/',
      '--pglite',
      data,
      '--user',
      'x@acme.test',
    ]);
    expect(nobody.stderr).toMatch(/^cli no user 'x@acme.test'/);
  }, 30_000);

  it('explains bad arguments and routes', async () => {
    const r = (...a: string[]) => run(['render', ...a]);
    expect((await r(EXAMPLE, '/')).stderr).toMatch(/^cli only --text output exists so far/);
    expect((await r('--text', EXAMPLE, '/nothing')).stderr).toMatch(
      /^cli unknown object 'nothing'/,
    );
    expect((await r('--text', EXAMPLE, '/item/xyz')).stderr).toMatch(
      /^cli 'xyz' is not an id, @n or new/,
    );
    expect((await r('--text', EXAMPLE, '/', '--as', 'boss')).stderr).toMatch(
      /^cli unknown role 'boss'; roles: /,
    );
    expect((await r('--text', EXAMPLE, '/', '--lang', 'de')).stderr).toMatch(
      /^cli unknown language 'de'/,
    );
    const q = await r('--text', EXAMPLE, '/item?colour=red');
    expect(q).toMatchObject({ code: 1, stdout: "colour QL001 unknown field 'colour'" });
    expect((await r('--text', EXAMPLE, '/item/@99')).stdout).toBe('item DA003 no record @99');
  }, 60_000);
});
