// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * UI smoke test in a real browser (nightly CI, D-011): a temp PGlite database with the
 * purchasing example, `specdesk serve` with the built UI, then sign in, open a list and a form.
 * Screenshots go to smoke-out/. Needs `pnpm -s build` and the UI build (build:app) first.
 * Usage: node scripts/ui-smoke.mjs [port]
 */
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

const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', app, '--pglite', db, '--port', String(port)],
  {
    stdio: ['ignore', 'pipe', 'inherit'],
  },
);
const step = (name) => console.log(`smoke: ${name}`);
let browser;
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

  await page.goto(`${base}/`);
  await page.getByLabel('Email').fill('bob@example.com');
  await page.getByLabel('Password').fill('smoke-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Welcome, Bob Buyer' }).waitFor();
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

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`);
  console.log('smoke: ok');
} finally {
  await browser?.close();
  server.kill();
}
