// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Approval by two people in a real browser (faz-24/03b, nightly): a large purchase order waits for
 * the second approver, a change takes the first approval back, and a stand-in approves for somebody
 * who is away (faz-24/03c), and the orders in another calendar (faz-24/05). Axe and pictures in light and
 * dark at desktop and phone width go to approvals-out/. Needs `pnpm -s build` and build:app first.
 * Usage: node scripts/ui-approvals.mjs [port]
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3750);
const base = `http://127.0.0.1:${port}`;
const out = 'approvals-out';
const db = join(mkdtempSync(join(tmpdir(), 'specdesk-approvals-')), 'db');
const password = 'approval-password';
mkdirSync(out, { recursive: true });
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const step = (name) => console.log(`approvals: ${name}`);
const must = (cond, what) => {
  if (!cond) throw new Error(`approvals: ${what}`);
};
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args, '--pglite', db], {
    env: { ...process.env, SPECDESK_PASSWORD: password },
    encoding: 'utf8',
  }).trim();
cli('db', 'apply', 'examples/purchasing');
const tenant = cli('admin', 'create-tenant', 'Workshop').split(' ')[1];
for (const [name, full, role] of [
  ['bea', 'Bea Buyer', 'buyer'],
  ['ada', 'Ada Approver', 'approver'],
  ['cem', 'Cem Chief', 'approver'],
  ['dia', 'Dia Deputy', 'buyer'],
]) {
  cli('admin', 'create-user', `${name}@example.com`, '--name', full);
  cli('admin', 'add-member', tenant, `${name}@example.com`, role);
}
const server = spawn(
  'node',
  // prettier-ignore
  ['packages/cli/bin/specdesk.js', 'serve', 'examples/purchasing', '--pglite', db, '--port', String(port)],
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
  const problems = [];
  /** Somebody signed in, with a page and calls of their own. */
  const person = async (name) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(String(e)));
    await page.goto(base);
    await page.getByLabel('Email').fill(`${name}@example.com`);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('navigation').first().waitFor();
    const api = async (method, url, data) => {
      // A connection of its own: one kept open may be closed by the server just as it is used again.
      const headers = { connection: 'close' };
      const r = await context.request.fetch(`${base}/api/v1${url}`, { method, data, headers });
      return { status: r.status(), body: await r.json() };
    };
    return { page, api };
  };
  const bea = await person('bea');
  const ada = await person('ada');
  const cem = await person('cem');
  const dia = await person('dia');
  const { page } = ada;
  const look = async (name, page = ada.page) => {
    for (const theme of ['light', 'dark'])
      for (const [size, width] of [
        ['desktop', 1280],
        ['phone', 390],
      ]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate((t) => (globalThis.document.documentElement.dataset.theme = t), theme);
        await page.waitForTimeout(250);
        const wide = await page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth >
            globalThis.document.documentElement.clientWidth,
        );
        must(!wide, `${name} scrolls sideways at ${width}px`);
        await page.screenshot({ path: `${out}/${name}-${theme}-${size}.png` });
        await page.evaluate(axeSource);
        const bad = await page.evaluate(async () =>
          (await globalThis.axe.run()).violations
            .filter((v) => ['serious', 'critical'].includes(v.impact))
            .map((v) => `${v.id}: ${v.nodes[0].html}`),
        );
        must(!bad.length, `${name} ${theme} ${size}: ${bad.join('; ')}`);
      }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => (globalThis.document.documentElement.dataset.theme = 'light'));
  };

  step('a large order waits for two approvers');
  const make = async (object, values) => {
    const r = await bea.api('POST', `/${object}`, values);
    must(r.status === 201, JSON.stringify(r.body));
    return r.body.data;
  };
  const supplier = await make('supplier', { supplier_name: 'Steel Works' });
  const item = await make('item', { item_code: 'BEAM', item_name: 'Steel beam' });
  const order = await make('purchase_order', {
    supplier: supplier.id,
    lines: [{ item: item.id, qty: '100', price: '900' }],
  });
  const at = `/purchase_order/${order.id}`;
  const now = async () => (await bea.api('GET', at)).body.data;
  const run = async (who, name) => {
    const r = await who.api('POST', `${at}/_transition/${name}`, {
      version: (await now()).version,
    });
    must(r.status === 200, `${name}: ${JSON.stringify(r.body)}`);
  };
  await run(bea, 'submit');
  await page.goto(`${base}${at}`);
  const steps = page.getByRole('region', { name: 'Approvals' });
  await steps.getByText('0 of 2 approvals').waitFor();
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await steps.getByText(/1 of 2 approvals · Ada Approver/).waitFor();
  must(await page.getByRole('button', { name: 'Approve', exact: true }).isDisabled(), 'twice');
  must((await now()).status === 'pending_approval', `status ${(await now()).status}`);
  await look('one-of-two');

  step('sent back and changed: the approval counts no more');
  await run(cem, 'send_back');
  const { version } = await now();
  const changed = await bea.api('PATCH', at, {
    version,
    lines: [{ item: item.id, qty: '120', price: '900' }],
  });
  must(changed.status === 200, JSON.stringify(changed.body));
  await run(bea, 'submit');
  await page.reload();
  await steps.getByText('0 of 2 approvals').waitFor();
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await steps.getByText(/1 of 2 approvals · Ada Approver/).waitFor();

  step('the second one approves it; the first one sees that at once');
  await cem.page.goto(`${base}${at}`);
  await cem.page.getByText(/1 of 2 approvals · Ada Approver/).waitFor();
  await cem.page.getByRole('button', { name: 'Approve', exact: true }).click();
  await cem.page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await cem.page.getByText(/locked in its state/).waitFor();
  await page.getByText(/locked in its state/).waitFor();
  await page
    .getByText(/gave an approval: Approve/)
    .first()
    .waitFor();
  await look('approved');

  step('somebody away names a stand-in, who finds the approval in My work and gives it');
  await cem.page.goto(`${base}/_work`);
  const today = new Date().toISOString().slice(0, 10);
  const later = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await cem.page.getByLabel('Stand-in').selectOption({ label: 'Dia Deputy' });
  await cem.page.getByLabel('From').fill(today);
  await cem.page.getByLabel('To', { exact: true }).fill(later);
  await look('away', cem.page);
  await cem.page.getByRole('button', { name: 'Name stand-in' }).click();
  await cem.page.getByText(/Dia Deputy stands in for you/).waitFor();
  const second = await make('purchase_order', {
    supplier: supplier.id,
    lines: [{ item: item.id, qty: '80', price: '900' }],
  });
  const there = `/purchase_order/${second.id}`;
  const go = async (who, name) => {
    const { version } = (await bea.api('GET', there)).body.data;
    const r = await who.api('POST', `${there}/_transition/${name}`, { version });
    must(r.status === 200, `${name}: ${JSON.stringify(r.body)}`);
  };
  await go(bea, 'submit');
  await go(ada, 'approve');
  await dia.page.goto(`${base}/_work`);
  await dia.page.getByText(/You stand in for Cem Chief/).waitFor();
  await dia.page.getByText('Approve for Cem Chief').waitFor();
  await look('work', dia.page);
  await dia.page.locator('section[aria-labelledby=work-approvals] a').click();
  const forCem = dia.page.getByRole('button', { name: 'Approve for Cem Chief' });
  await forCem.waitFor();
  await look('for-somebody', dia.page);
  await forCem.click();
  const sure = dia.page.getByRole('dialog').getByRole('button', { name: /Approve/ });
  await sure.click();
  await dia.page.getByText(/locked in its state/).waitFor();
  const history = (await bea.api('GET', `${there}/_timeline`)).body;
  must(JSON.stringify(history).includes('"behalf_of"'), 'on whose behalf is not recorded');

  step('an address of the calendar shows the orders to another program until it is taken back');
  const cal = bea.page;
  await cal.goto(`${base}/purchase_order/views/schedule`);
  await cal.getByRole('button', { name: 'Subscribe' }).click();
  await cal.getByRole('button', { name: 'Make address' }).click();
  const address = await cal.getByRole('textbox', { name: 'Address' }).inputValue();
  await cal.getByText('not used yet').waitFor();
  await look('calendar', cal);
  // Without the person's cookie, as a calendar program asks.
  const feed = await (await fetch(address)).text();
  must(feed.split('BEGIN:VEVENT').length === 3, `two orders in the calendar: ${feed}`);
  writeFileSync(`${out}/calendar.ics`, feed);
  await cal.getByRole('button', { name: /^Take back/ }).click();
  await cal.getByText('Your addresses').waitFor({ state: 'detached' });
  must((await fetch(address)).status === 404, 'the address still answers');
  must(!problems.length, `errors on the page: ${problems.join('; ')}`);
  step('ok');
} finally {
  await browser?.close();
  server.kill();
}
