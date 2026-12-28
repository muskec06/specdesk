// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * UI smoke test in a real browser (nightly CI, D-011): a temp PGlite database with the
 * purchasing example, `specdesk serve` with the built UI, then sign in, open a list and a form,
 * a board and the dashboard, a workflow transition and the notification bell (faz-5/09).
 * Screenshots go to smoke-out/. Needs `pnpm -s build` and the UI build (build:app) first.
 * Usage: node scripts/ui-smoke.mjs [port]
 */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3100);
const base = `http://127.0.0.1:${port}`;
const out = 'smoke-out';
const app = 'examples/purchasing';
const db = join(mkdtempSync(join(tmpdir(), 'specdesk-smoke-')), 'db');
const env = { ...process.env, SPECDESK_PASSWORD: 'smoke-password' };
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args, '--pglite', db], {
    env,
    encoding: 'utf8',
  }).trim();

mkdirSync(out, { recursive: true });
cli('db', 'apply', app);
const tenant = cli('admin', 'create-tenant', 'Smoke Co').split(' ')[1];
cli('admin', 'create-user', 'bob@example.com', '--name', 'Bob Buyer');
cli('admin', 'add-member', tenant, 'bob@example.com', 'buyer');
cli('admin', 'create-user', 'ada@example.com', '--name', 'Ada Approver');
cli('admin', 'add-member', tenant, 'ada@example.com', 'approver');

const server = spawn(
  'node',
  [
    'packages/cli/bin/specdesk.js',
    'serve',
    app,
    '--pglite',
    db,
    '--port',
    String(port),
    '--studio',
    '--studio-role',
    'buyer',
  ],
  {
    stdio: ['ignore', 'pipe', 'inherit'],
    // Nobody answers there: "Email me" on reports needs a mail server to be set, not to work.
    env: { ...process.env, SMTP_URL: 'smtp://127.0.0.1:9', MAIL_FROM: 'smoke@example.com' },
  },
);
const step = (name) => console.log(`smoke: ${name}`);
let browser;
let demo;
try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${base}/`)).ok) break;
    } catch {
      // not up yet
    }
    if (i > 100) throw new Error('server did not start');
    await new Promise((r) => setTimeout(r, 200));
  }
  step('server up');
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // A blocked script, style or request shows up as a console error (faz-14/03b).
  page.on('console', (m) => /Content.Security.Policy/i.test(m.text()) && errors.push(m.text()));

  await page.goto(`${base}/`);
  await page.getByLabel('Email').fill('bob@example.com');
  await page.getByLabel('Password').fill('smoke-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Home', level: 1 }).waitFor();
  await page.screenshot({ path: `${out}/1-home.png` });
  step('signed in');

  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Supplier' })
    .click();
  await page.getByText('Nothing here yet').waitFor();
  await page.getByRole('button', { name: 'New Supplier' }).click();
  await page.getByLabel('Name').fill('Smoke Supplies');
  await page.keyboard.press('Control+s');
  await page.getByRole('heading', { name: 'Smoke Supplies' }).waitFor();
  await page.screenshot({ path: `${out}/2-form.png` });
  step('created a record');

  await page.goto(`${base}/supplier`);
  await page.getByRole('table', { name: 'Supplier' }).getByText('Smoke Supplies').waitFor();
  await page.screenshot({ path: `${out}/3-list.png` });
  step('list after reload (SPA fallback)');

  // Sample rows through the API with the browser's session.
  const api = (object, data) =>
    page.request.post(`${base}/api/v1/${object}`, { data }).then(async (r) => {
      if (!r.ok()) throw new Error(`create ${object}: ${r.status()} ${await r.text()}`);
      return (await r.json()).data;
    });
  const items = [];
  for (const [code, name, unit] of [
    ['B-10', 'Bolt M10', 'pcs'],
    ['N-8', 'Nut M8', 'kg'],
    ['C-1', 'Cable 3x1.5', 'm'],
    ['O-5', 'Oil 5W30', 'l'],
  ])
    items.push(await api('item', { item_code: code, item_name: name, unit }));

  // An image on an item: upload through the form's file input, then the preview loads.
  const dot =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await page.goto(`${base}/item/${items[0].id}`);
  await page.getByRole('tab', { name: 'Details' }).click();
  await page.getByTestId('file-image').setInputFiles({
    name: 'bolt.png',
    mimeType: 'image/png',
    buffer: Buffer.from(dot, 'base64'),
  });
  await page.getByText('bolt.png uploaded.').waitFor();
  const preview = page.getByRole('img', { name: 'Preview of bolt.png' });
  await preview.waitFor();
  // The element is there before its bytes are: decode waits for them.
  if (
    !(await preview.evaluate(async (img) => {
      await img.decode().catch(() => undefined);
      return img.naturalWidth === 1;
    }))
  )
    throw new Error('uploaded image did not load');
  await page.screenshot({ path: `${out}/11-attachment.png` });
  step('uploaded an image');

  // CSV import on the supplier list: dry run on file choice, then Import.
  await page.goto(`${base}/supplier`);
  await page.getByRole('button', { name: 'Import' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Excel or CSV file').setInputFiles({
    name: 'suppliers.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'supplier_name,tax_id,payment_terms_days\nDelta Tools,TR-1001,45\nEcho Metals,TR-1002,30\n',
    ),
  });
  await dialog.getByText('2 rows ready: 2 to add, 0 to update').waitFor();
  await page.screenshot({ path: `${out}/14-import.png` });
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await dialog.getByText('Imported: 2 added, 0 updated').waitFor();
  await dialog.getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('cell', { name: 'Echo Metals' }).waitFor();
  step('imported a CSV');

  const supplier = await api('supplier', { supplier_name: 'Chart Supplies' });
  const today = new Date();
  const monthsAgo = (n) =>
    new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - n, 5))
      .toISOString()
      .slice(0, 10);
  const orders = [];
  for (const [n, qty] of [
    [0, 3],
    [0, 1],
    [1, 2],
    [2, 5],
  ])
    orders.push(
      await api('purchase_order', {
        supplier: supplier.id,
        order_date: monthsAgo(n),
        lines: [{ item: items[n].id, qty: String(qty), price: '10.00' }],
      }),
    );
  await page.goto(`${base}/item/views/by_unit`);
  await page.getByRole('region', { name: /^Pieces/ }).waitFor();
  await page.getByRole('button', { name: /^Bolt M10/ }).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await page
    .getByRole('region', { name: /^Kilogram/ })
    .getByText('Bolt M10')
    .waitFor();
  await page.screenshot({ path: `${out}/4-board.png` });
  step('moved a card on the board');

  await page.goto(`${base}/p/overview`);
  await page.getByRole('heading', { name: 'Overview', level: 1 }).waitFor();
  // Since faz-12 the supplier KPI sits in the "Suppliers" tab of the dashboard.
  await page.getByRole('tab', { name: 'Suppliers' }).click();
  await page
    .getByRole('link', { name: /^Active suppliers/ })
    .first()
    .waitFor();
  // One choice at the top changes the whole page, and the lists it opens (faz-30/02a).
  await page.getByLabel('Period', { exact: true }).selectOption('this_year');
  const picker = page.getByRole('combobox', { name: 'Supplier' });
  await picker.click();
  await page.getByRole('listbox').getByRole('option').first().click();
  await page.waitForURL(/period=this_year&supplier=[0-9a-f-]{36}$/);
  await page.getByRole('link', { name: /^Active suppliers 1/ }).waitFor();
  await page.screenshot({ path: `${out}/5-dashboard.png`, fullPage: true });
  const chosen = await picker.inputValue();
  await page.getByRole('link', { name: /^Order value/ }).click();
  await page.getByText(`Supplier is ${chosen}`).waitFor();
  step('one choice for a whole page');
  await page.goto(`${base}/p/overview`);
  const part = page.getByRole('region', { name: 'Orders per month' }).getByRole('button').first();
  await part.waitFor();
  const before = (await part.boundingBox()).y;
  await part.click();
  await page.getByRole('status').filter({ hasText: 'Order date:' }).waitFor();
  await page.locator('[data-part][aria-pressed="true"]').waitFor();
  // Else the second click would hit something else.
  assert.equal((await part.boundingBox()).y, before, 'the chart moved under the pointer');
  await part.click();
  await page.getByText('Choose a part of a chart').waitFor();
  step('a click in a chart');
  // Into the month and out again by keyboard alone.
  const perMonth = page.getByRole('region', { name: 'Orders per month' });
  await perMonth.getByRole('button').first().press('Enter');
  await perMonth.getByRole('button', { name: /^Weeks of/ }).press('Enter');
  await perMonth
    .getByRole('button', { name: /^Week of/ })
    .first()
    .waitFor();
  assert.match(page.url(), /_in=purchase_order\.order_date/);
  await page.keyboard.press('Enter');
  await perMonth.getByRole('button', { name: /^Weeks of/ }).waitFor();
  assert.doesNotMatch(page.url(), /_in=/, 'the keys were not at the way back');
  step('a month opened to its weeks');
  await page.goto(`${base}/`);
  await page.getByRole('heading', { name: 'Purchasing' }).waitFor();
  await page.screenshot({ path: `${out}/6-home-page.png`, fullPage: true });
  step('dashboard and home page');

  await page.goto(`${base}/purchase_order/views/spend`);
  const report = page.getByRole('table', { name: 'Spend by supplier' });
  await report.waitFor();
  await report.getByRole('button', { name: 'Collapse Chart Supplies' }).waitFor();
  await page.getByRole('img', { name: /Chart Supplies/ }).waitFor();
  await page.screenshot({ path: `${out}/12-report.png`, fullPage: true });
  await report
    .getByRole('link', { name: /^Records of Chart Supplies/ })
    .first()
    .click();
  await page.getByRole('heading', { name: 'Purchase Order', level: 1 }).waitFor();
  if (!new URL(page.url()).search.includes('order_date[gte]='))
    throw new Error(`drill down lost the group filter: ${page.url()}`);
  step('report and drill down');

  await page.goto(`${base}/purchase_order/views/spend_by_month`);
  const months = page.getByRole('table', { name: 'Spend by month' });
  await months.getByRole('columnheader', { name: 'Total' }).waitFor();
  const cell = months.locator('tbody td a').first();
  const amount = (await cell.innerText()).trim();
  await cell.click();
  // The records behind a cell add up to it.
  await page.waitForURL(/order_date\[gte\]=.*supplier=|supplier=.*order_date\[gte\]=/);
  await page.getByText(amount).first().waitFor();
  step('cross table and its cells');

  await page.goto(`${base}/purchase_order/${orders[3].id}`);
  await page.getByRole('heading', { name: orders[3].record_name }).waitFor();
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await page.getByText(`Copy of ${orders[3].record_name}`).waitFor();
  const qty = page.getByRole('textbox', { name: /^Quantity/ }).first();
  await qty.fill('7');
  await page.screenshot({ path: `${out}/6b-copy.png` });
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Submit for approval' }).waitFor();
  const copied = new URL(page.url()).pathname.split('/').pop();
  const lines = async (id) => {
    const r = await page.request.get(`${base}/api/v1/purchase_order/${id}`);
    const { data } = await r.json();
    return data.lines.map((l) => `${l.item} ${Number(l.qty)} ${Number(l.price)}`).join();
  };
  if ((await lines(copied)) !== `${items[2].id} 7 10`)
    throw new Error(`copy of an order: ${await lines(copied)}`);
  if ((await lines(orders[3].id)) !== `${items[2].id} 5 10`)
    throw new Error('copying changed the original');
  step('copied an order with its lines');

  const po = orders[0];
  await page.goto(`${base}/purchase_order/${po.id}`);
  await page.getByRole('heading', { name: po.record_name }).waitFor();
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await page
    .getByLabel('Status', { exact: true })
    .filter({ hasText: /Pending approval$/ }) // the status_steps widget adds "2 of 5: "
    .waitFor();
  await page.screenshot({ path: `${out}/7-submitted.png` });
  step('ran a transition');

  await page.getByRole('link', { name: 'Print' }).click();
  const sheet = page.locator('article.print-sheet');
  await sheet
    .getByRole('heading', { name: `Purchase Order ${po.record_name}`, level: 1 })
    .waitFor();
  await sheet.getByRole('img', { name: 'Acme Trading Ltd' }).waitFor();
  if (
    !(await sheet
      .getByRole('img', { name: 'Acme Trading Ltd' })
      .evaluate((img) => img.naturalWidth > 0))
  )
    throw new Error('print page: company logo did not load');
  await page.screenshot({ path: `${out}/13-print.png`, fullPage: true });
  const pdfHref = await page.getByRole('link', { name: 'Download PDF' }).getAttribute('href');
  const pdfRes = await page.request.get(new URL(pdfHref, base).toString());
  const pdfHead = (await pdfRes.body()).subarray(0, 5).toString();
  if (pdfRes.status() !== 200 || pdfHead !== '%PDF-')
    throw new Error(`print page: PDF download failed (${pdfRes.status()} ${pdfHead})`);
  await page.emulateMedia({ media: 'print' });
  if (await page.getByRole('toolbar').isVisible()) throw new Error('print toolbar shows on paper');
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('link', { name: /Back to record/ }).click();
  await page.getByRole('heading', { name: po.record_name }).waitFor();
  step('print page');

  const approver = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  approver.on('pageerror', (e) => errors.push(e.message));
  // A blocked script, style or request shows up as a console error (faz-14/03b).
  approver.on('console', (m) => /Content.Security.Policy/i.test(m.text()) && errors.push(m.text()));
  await approver.goto(`${base}/`);
  await approver.getByLabel('Email').fill('ada@example.com');
  await approver.getByLabel('Password').fill('smoke-password');
  await approver.getByRole('button', { name: 'Sign in' }).click();
  await approver.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  const inbox = approver.getByRole('region', { name: 'Notifications' });
  await inbox.getByText(`${po.record_name}`, { exact: false }).waitFor();
  await approver.screenshot({ path: `${out}/8-bell.png` });
  await inbox
    .getByRole('button', { name: new RegExp(`${po.record_name}.*needs approval`) })
    .click();
  await approver.getByRole('heading', { name: po.record_name }).waitFor();
  await approver.getByRole('button', { name: 'Approve' }).click();
  await approver.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await approver
    .getByLabel('Status', { exact: true })
    .filter({ hasText: /Approved$/ })
    .waitFor();
  await approver.screenshot({ path: `${out}/9-approved.png` });
  step('notification bell and approval');

  // A report by email (faz-21/03), on a phone and on a desktop.
  await page.goto(`${base}/purchase_order/views/spend`);
  await page.getByRole('button', { name: 'Email me' }).click();
  const mails = page.getByRole('dialog', { name: 'Get this report by email' });
  await mails.getByRole('button', { name: 'Email me' }).click();
  await mails.getByRole('region', { name: 'My reports by email' }).waitFor();
  await page.screenshot({ path: `${out}/9b-report-mail.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${out}/9c-report-mail-phone.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  step('report by email');

  await page.goto(`${base}/studio`);
  await page.getByRole('heading', { name: 'Studio' }).waitFor();
  await page
    .getByRole('group', { name: 'Objects' })
    .getByRole('link', { name: 'Item', exact: true })
    .click();
  await page.getByRole('button', { name: 'Save' }).first().waitFor();
  await page.screenshot({ path: `${out}/10-studio.png`, fullPage: true });
  step('studio object editor');

  // Demo mode (faz-9/05b): one-click sign-in and the reset banner.
  demo = spawn(
    'node',
    ['packages/cli/bin/specdesk.js', 'serve', app, '--demo', '--port', String(port + 1)],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const demoBase = `http://127.0.0.1:${port + 1}`;
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${demoBase}/api/v1/_demo`)).ok) break;
    } catch {
      // not up yet
    }
    if (i > 150) throw new Error('demo server did not start');
    await new Promise((r) => setTimeout(r, 200));
  }
  const visitor = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  visitor.on('pageerror', (e) => errors.push(e.message));
  // A blocked script, style or request shows up as a console error (faz-14/03b).
  visitor.on('console', (m) => /Content.Security.Policy/i.test(m.text()) && errors.push(m.text()));
  await visitor.goto(`${demoBase}/`);
  await visitor.getByRole('button', { name: 'Buyer' }).click();
  await visitor.getByRole('heading', { name: 'Home', level: 1 }).waitFor();
  await visitor.getByRole('status').filter({ hasText: 'Demo' }).waitFor();
  await visitor.screenshot({ path: `${out}/11-demo.png` });
  step('demo one-click sign-in');

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`);
  console.log('smoke: ok');
} finally {
  await browser?.close();
  server.kill();
  demo?.kill();
}
