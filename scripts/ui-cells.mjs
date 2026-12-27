// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Writing into the cells of a list in a real browser (faz-31/03, nightly): `serve --demo` with
 * quotes. Rates are changed by keyboard alone, two people change the same record at once, a link is
 * picked in the last row, what is wrong is said at its cell. Axe and pictures in light and dark go
 * to cells-out/. Needs `pnpm -s build` and build:app first.
 * Usage: node scripts/ui-cells.mjs [port]
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3720);
const base = `http://127.0.0.1:${port}`;
const out = 'cells-out';
mkdirSync(out, { recursive: true });
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const step = (name) => console.log(`cells: ${name}`);
const must = (cond, what) => {
  if (!cond) throw new Error(`cells: ${what}`);
};
// The example with a list of quotes to type in besides its rates.
const app = mkdtempSync(join(tmpdir(), 'specdesk-cells-'));
cpSync('examples/quotes', app, { recursive: true });
const quotes = join(app, 'views/quote.yaml');
writeFileSync(
  quotes,
  `${readFileSync(quotes, 'utf8').trimEnd()}
  quick:
    type: list
    label: Quick
    columns: [record_name, customer, quote_date, valid_until, currency, total, status]
    sort: record_name
    edit: true
`,
);
const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', app, '--demo', '--port', String(port)],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);
let browser;
try {
  for (let i = 0; ; i++) {
    const up = await fetch(`${base}/api/v1/_health`).then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    must(i < 120, 'the server did not start');
    await new Promise((r) => setTimeout(r, 500));
  }
  browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  const as = async (role) => {
    const r = await context.request.post(`${base}/api/v1/_demo/login`, { data: { role } });
    must(r.ok(), `demo sign-in ${r.status()}`);
  };
  const api = async (method, url, data) => {
    const r = await context.request.fetch(`${base}/api/v1${url}`, { method, data });
    return { status: r.status(), body: await r.json() };
  };
  /** A phone has cards without cells: going there and back would close the open one. */
  const look = async (name, width = 1280) => {
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => (globalThis.document.documentElement.dataset.theme = t), theme);
      await page.waitForTimeout(250);
      const wide = await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth >
          globalThis.document.documentElement.clientWidth,
      );
      must(!wide, `${name} scrolls sideways at ${width}px`);
      await page.screenshot({ path: `${out}/${name}-${theme}.png` });
      await page.evaluate(axeSource);
      const bad = await page.evaluate(async () =>
        (await globalThis.axe.run()).violations
          .filter((v) => ['serious', 'critical'].includes(v.impact))
          .map((v) => `${v.id}: ${v.nodes[0].html}`),
      );
      must(!bad.length, `${name} ${theme}: ${bad.join('; ')}`);
    }
    await page.evaluate(() => (globalThis.document.documentElement.dataset.theme = 'light'));
  };

  const cell = (id, field) => page.locator(`[data-cell="${id}/${field}"]`);
  const at = () => page.evaluate(() => globalThis.document.activeElement?.dataset?.cell ?? '');
  const until = async (what, ask) => {
    for (let i = 0; !(await ask()); i++) {
      must(i < 50, what);
      await page.waitForTimeout(100);
    }
  };

  step('rates are changed by keyboard alone');
  await as('manager');
  const load = async () => (await api('GET', '/exchange_rate?sort=-date,currency')).body.data;
  const rates = await load();
  must(rates.length >= 3, `${rates.length} rates`);
  await page.goto(`${base}/exchange_rate`);
  await page.getByRole('grid').waitFor();
  await cell(rates[0].id, 'rate').waitFor();
  await page.waitForLoadState('networkidle');
  await page.keyboard.press('ArrowDown');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  must((await at()) === `${rates[0].id}/rate`, `the arrows went to '${await at()}'`);
  for (const n of ['0.71', '0.72', '0.73']) {
    await page.keyboard.press('Enter');
    await page.keyboard.type(n);
    await page.keyboard.press('Enter');
  }
  await until('the rates were not saved', async () => {
    const now = await load();
    return ['0.71', '0.72', '0.73'].every((n, i) => Number(n) === Number(now[i].rate));
  });

  step('two people at once');
  const [one] = rates;
  await cell(one.id, 'rate').dblclick();
  const theirs = await api('GET', `/exchange_rate/${one.id}`);
  const patch = { rate: '0.5', version: theirs.body.data.version };
  must((await api('PATCH', `/exchange_rate/${one.id}`, patch)).status === 200, 'their change');
  await page.keyboard.type('0.9');
  await page.keyboard.press('Enter');
  await cell(one.id, 'rate').getByRole('alert').waitFor();
  must(Number((await load())[0].rate) === 0.5, 'it was written over');
  await look('changed');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Escape');
  await until('their value is not shown', async () =>
    (await cell(one.id, 'rate').innerText()).includes('0.5'),
  );

  step('what is wrong is said at its cell');
  await page.keyboard.press('Enter');
  await page.keyboard.type('-1');
  await page.keyboard.press('Enter');
  await cell(one.id, 'rate').getByRole('alert').waitFor();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await look('refused');
  await page.keyboard.press('Escape');

  step('a customer is picked in the last row');
  await as('sales');
  await page.goto(`${base}/quote/views/quick?limit=5`);
  await page.getByRole('grid').waitFor();
  await page.waitForLoadState('networkidle');
  const last = page.locator('[data-cell$="/customer"]').last();
  const key = await last.getAttribute('data-cell');
  await last.focus();
  await page.keyboard.press('Enter');
  const options = page.getByRole('option');
  await options.nth(1).waitFor();
  await options.nth(1).scrollIntoViewIfNeeded();
  await look('pick');
  await page.keyboard.press('ArrowDown');
  const name = (await options.nth(1).innerText()).split('\n')[0];
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await until(`${name} is not in the cell`, async () =>
    name.includes((await page.locator(`[data-cell="${key}"]`).innerText()).trim()),
  );
  await look('next');
  await page.keyboard.press('Escape');

  step('a phone has the form, as before');
  await page.setViewportSize({ width: 390, height: 900 });
  await page.reload();
  await page.getByText(name).first().waitFor();
  must((await page.locator('[data-cell]').count()) === 0, 'cells on a phone');
  await look('phone', 390);
  must(!problems.length, `errors on the page: ${problems.join('; ')}`);
  step('ok');
} finally {
  await browser?.close();
  server.kill();
  rmSync(app, { recursive: true, force: true });
}
