// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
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
  ['search', ['/_search?q=alpha']],
  ['search-requester-tr', ['/_search?q=a', '--as', 'requester', '--lang', 'tr']],
  ['integrations', ['/admin/integrations']],
  ['people', ['/admin/people']],
  ['organisation', ['/admin/organisation']],
  ['dashboard', ['/p/overview']],
  ['dashboard-picked', ['/p/overview?_pick=purchase_order.status:draft']],
  ['dashboard-filtered-tr', ['/p/overview?period=this_month', '--lang', 'tr']],
  ['activity', ['/p/activity']],
  ['catalog', ['/p/catalog']],
  ['home-page', ['/p/home']],
  ['home-page-approver-tr', ['/p/home', '--as', 'approver', '--lang', 'tr']],
  ['po-list', ['/purchase_order']],
  ['po-form', ['/purchase_order/@1']],
  ['po-board', ['/purchase_order/views/board']],
  ['po-calendar', ['/purchase_order/views/schedule']],
  ['po-gantt', ['/purchase_order/views/deliveries']],
  [
    'po-calendar-week-tr',
    ['/purchase_order/views/schedule?_mode=week&_at=2027-01-14', '--lang', 'tr'],
  ],
  ['po-report', ['/purchase_order/views/spend']],
  ['po-report-months', ['/purchase_order/views/spend_by_month']],
  [
    'po-report-tr-filtered',
    ['/purchase_order/views/spend?order_date[gte]=2027-01-10', '--lang', 'tr'],
  ],
  ['po-report-items', ['/purchase_order/views/items_bought']],
  ['po-report-items-filtered', ['/purchase_order/views/items_bought?lines.qty[gte]=100']],
  ['po-print', ['/purchase_order/@1/print']],
  ['po-print-tr', ['/purchase_order/@2/print/order_print', '--lang', 'tr']],
  ['supplier-print-default', ['/supplier/@1/print']],
  ['supplier-browse', ['/supplier/views/browse/@1']],
  [
    'pr-list-requester-tr',
    ['/purchase_request?sort=-request_date&limit=3', '--as', 'requester', '--lang', 'tr'],
  ],
  ['pr-new', ['/purchase_request/new']],
  ['po-copy', ['/purchase_order/new?_copy=@2']],
  ['supplier-copy', ['/supplier/new?_copy=@1']],
  ['pr-form', ['/purchase_request/@1']],
  ['item-list', ['/item?sort=item_code&limit=8']],
  ['supplier-list', ['/supplier']],
  ['item-deleted', ['/item/_deleted']],
  ['pr-repeats', ['/purchase_request/_repeats', '--as', 'requester']],
  ['supplier-form', ['/supplier/@1']],
  ['item-form-approver', ['/item/@2', '--as', 'approver']],
];

/** The third app (faz-17/04c1): row and field rules, dynamic filters, a colored board. */
const HELPDESK: [string, string[]][] = [
  ['nav', ['/']],
  ['home', ['/p/home']],
  ['tickets', ['/ticket']],
  ['ticket-new-requester', ['/ticket/new', '--as', 'requester']],
  ['ticket', ['/ticket/@1']],
  ['public-form', ['/f/contact']],
  ['ticket-from-form', ['/ticket/@3']],
  ['board', ['/ticket/views/board']],
  ['mine', ['/ticket/views/mine']],
  ['monthly', ['/ticket/views/monthly']],
  ['articles-requester', ['/article', '--as', 'requester']],
];

describe('specdesk render --text examples/helpdesk', () => {
  it.each(HELPDESK)(
    '%s',
    async (name, args) => {
      const app = fileURLToPath(new URL('../../../examples/helpdesk', import.meta.url));
      const r = await run(['render', '--text', app, ...args]);
      expect(r.stderr).toBe('');
      const file = join(FIXTURES, 'helpdesk', `${name}.txt`);
      if (UPDATE) writeFileSync(file, `${r.stdout}\n`);
      expect(`${r.stdout}\n`).toBe(readFileSync(file, 'utf8'));
    },
    30_000,
  );
});

describe('specdesk render --text', () => {
  it('chooses a page filter by record and says what else there is (faz-30/02a)', async () => {
    const at = (route: string) => run(['render', '--text', EXAMPLE, route]);
    const [one, name, value, part, none] = await Promise.all([
      at('/p/overview?supplier=@2'),
      at('/p/overview?perod=today'),
      at('/p/overview?period=soon'),
      at('/p/overview?_pick=purchase_order.status:nope'),
      at('/p/catalog?period=today'),
    ]);
    expect(one!.stdout).toContain('Supplier: Safeline Workwear (?supplier=');
    expect(one!.stdout).toContain('[list supplier] 1 of 1');
    expect(name!.stderr).toContain("has no filter 'perod'; filters: period, supplier");
    expect(value!.stderr).toContain("'soon' is no choice of filter 'period'");
    expect(part!.stderr).toContain('is no part of a chart of /p/overview');
    expect(none!.stderr).toContain('filters: none');
  }, 60_000);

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
      // 45 → 70: the overview dashboard has a header, a section and three tabs (faz-12/02);
      // → 85: the activity page has twelve blocks (faz-31/06c).
      expect(text.split('\n').length).toBeLessThan(85);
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

  it('opens a record by its number (faz-19/05)', async () => {
    const r = await run(['render', '--text', EXAMPLE, '/purchase_order/PO-2027-00001']);
    expect(r.stdout).toMatch(/^\[form purchase_order PO-2027-00001\]/);
  });

  it('explains bad arguments and routes', async () => {
    const r = (...a: string[]) => run(['render', ...a]);
    expect((await r(EXAMPLE, '/')).stderr).toMatch(
      /^cli pass --text \(or --pdf <file> on a print route or a report\)/,
    );
    expect((await r('--text', EXAMPLE, '/nothing')).stderr).toMatch(
      /^cli unknown object 'nothing'/,
    );
    expect((await r('--text', EXAMPLE, '/item/xyz')).stderr).toMatch(
      /^cli 'xyz' is not an id, the number, title or unique value of a record/,
    );
    expect((await r('--text', EXAMPLE, '/', '--as', 'boss')).stderr).toMatch(
      /^cli unknown role 'boss'; roles: /,
    );
    expect((await r('--text', EXAMPLE, '/', '--lang', 'de')).stderr).toMatch(
      /^cli unknown language 'de'/,
    );
    const q = await r('--text', EXAMPLE, '/item?colour=red');
    expect(q.code).toBe(1);
    expect(q.stdout).toMatch(/^colour QL001 unknown field 'colour'\n {2}hint: \S/);
    expect((await r('--text', EXAMPLE, '/item/@99')).stdout).toBe('item DA003 no record @99');
  }, 60_000);
});

describe('specdesk print', () => {
  it('writes a record as a PDF file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sd-print-'));
    const out = join(dir, 'po.pdf');
    const r = await run(['print', EXAMPLE, 'purchase_order', '@1', '--out', out, '--lang', 'tr']);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(
      /^wrote .*po\.pdf: purchase_order PO-\d{4}-\d{5}, 1 page\(s\), \d+ KB$/,
    );
    expect(readFileSync(out).subarray(0, 5).toString()).toBe('%PDF-');
    const letter = join(dir, 'sup.pdf');
    const s = await run(['print', EXAMPLE, 'supplier', '@1', '--out', letter, '--paper', 'Letter']);
    expect(s.code).toBe(0);
    expect(readFileSync(letter).toString('latin1')).toContain('/MediaBox [0 0 612 792]');
  }, 60_000);

  it('writes a label as ZPL (D-341)', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'sd-zpl-')), 'item.zpl');
    const label = [resolve(EXAMPLE, '../inventory'), 'item', '@1', '--out', out];
    const p = (...a: string[]) => run(['print', ...label, ...a]);
    const r = await p('--view', 'roll', '--format', 'zpl', '--dpi', '300');
    expect(r.stderr).toBe('');
    expect(r.stdout).toMatch(/^wrote .*item\.zpl: item .+, ZPL 62 x 29 mm, 300 dpi$/);
    expect(readFileSync(out, 'latin1')).toMatch(/^\^XA\^CI28\^PW732\^LL343[^]*\^BCN[^]*\^XZ\n$/);
    expect((await p('--view', 'label', '--format', 'zpl')).stderr).toMatch(
      /^cli --format zpl needs a print view with paper/,
    );
    expect((await p('--view', 'roll', '--format', 'zpl', '--dpi', '600')).stderr).toMatch(
      /^cli unknown dpi '600'; 203 or 300/,
    );
    expect((await p('--dpi', '300')).stderr).toMatch(/^--dpi goes with --format zpl/);
    expect((await p('--format', 'epl')).stderr).toMatch(/^unknown format 'epl'; pdf or zpl/);
  }, 60_000);

  it('refuses bad arguments', async () => {
    const out = join(tmpdir(), 'never.pdf');
    const p = (...a: string[]) => run(['print', ...a]);
    expect((await p(EXAMPLE, 'purchase_order', '@1')).stderr).toMatch(/usage: specdesk print/);
    expect(
      (await p(EXAMPLE, 'purchase_order', '@1', '--out', out, '--view', 'spend')).stderr,
    ).toMatch(/^cli unknown print view 'spend' of purchase_order/);
    expect(
      (await p(EXAMPLE, 'purchase_order', '@1', '--out', out, '--paper', 'A3')).stderr,
    ).toMatch(/^cli unknown paper 'A3'/);
    expect((await run(['render', EXAMPLE, '/item', '--pdf', out])).stderr).toMatch(
      /^cli --pdf needs a print route/,
    );
    expect(existsSync(out)).toBe(false);
  }, 60_000);
});
