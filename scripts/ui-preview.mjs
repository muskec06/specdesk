// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The studio's preview is the real screen (faz-22/03b, nightly CI): a changed block is drawn
 * before Save, a role sees its own screen, buttons and links in it change nothing and lead
 * nowhere, and no other page may frame the app. Pictures go to studio-out/. Needs
 * `pnpm -s build` and the UI build (build:app) first.
 * Usage: node scripts/ui-preview.mjs [port] [app]
 */
import assert from 'node:assert/strict';
import { URL } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3151);
const base = `http://127.0.0.1:${port}`;
const out = 'studio-out';
const tmp = mkdtempSync(join(tmpdir(), 'specdesk-preview-'));
const app = join(tmp, 'app');
const db = join(tmp, 'db');
const env = { ...process.env, SPECDESK_PASSWORD: 'studio-password' };
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args, '--pglite', db], {
    env,
    encoding: 'utf8',
  }).trim();

mkdirSync(out, { recursive: true });
// A copy: the studio can write.
cpSync(process.argv[3] ?? 'examples/purchasing', app, { recursive: true });
cli('db', 'apply', app);
const tenant = cli('admin', 'create-tenant', 'Workshop').split(' ')[1];
cli('admin', 'create-user', 'olga@example.com', '--name', 'Olga Owner');
cli('admin', 'add-member', tenant, 'olga@example.com', 'admin');
const server = spawn(
  'node',
  // prettier-ignore
  ['packages/cli/bin/specdesk.js', 'serve', app, '--pglite', db, '--port', String(port), '--studio'],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);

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
  browser = await chromium.launch();
  const first = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const door = await first.newPage();
  await door.goto(`${base}/`);
  await door.locator('input[type=email]').fill('olga@example.com');
  await door.locator('input[type=password]').fill('studio-password');
  await door.locator('button[type=submit]').click();
  await door.locator('aside, nav').first().waitFor();

  const context = await browser.newContext({
    storageState: await first.storageState(),
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // What would change data: every write of the app itself, apart from the studio's own.
  const writes = [];
  page.on('request', (r) => {
    const { pathname } = new URL(r.url());
    if (r.method() === 'GET') return;
    if (/\/_studio\/(preview|sandbox|patch)$/.test(pathname)) return;
    writes.push(`${r.method()} ${pathname}`);
  });
  const file = () => readFileSync(join(app, 'views/_app.yaml'), 'utf8');
  const before = file();
  const shown = page.frameLocator('iframe[title=Preview]').locator('[data-picture=shown]');
  const frame = page.frameLocator('iframe[title=Preview]');

  // A page: the edit is drawn before Save.
  await page.goto(`${base}/studio/page/overview`);
  await shown.getByRole('heading').first().waitFor();
  const title = page.getByRole('textbox', { name: /^Block 1 .* Title$/ });
  await title.fill('Money on the way');
  const t0 = Date.now();
  await title.press('Tab');
  await shown.getByText('Money on the way').waitFor();
  console.log(`an edit is drawn after ${Date.now() - t0} ms`);
  await page.locator('iframe').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${out}/preview-page.png` });
  assert.equal(file(), before, 'the preview wrote the file');
  // The text is one click away, and has the edit too.
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await page.locator('pre[aria-label=Preview]', { hasText: 'Money on the way' }).waitFor();
  await page.getByRole('button', { name: 'Screen', exact: true }).click();
  await shown.getByText('Money on the way').waitFor();

  // A list: rows open inside the preview, and there is a way back.
  await page.goto(`${base}/studio/view/item`);
  await page.getByRole('tab', { name: /^List/ }).first().click();
  await shown.getByRole('row').nth(1).waitFor();
  await page.getByRole('combobox', { name: 'View as' }).selectOption('requester');
  await shown.getByRole('row').nth(1).waitFor();
  assert.equal(await shown.getByRole('link', { name: 'New' }).count(), 0);
  assert.equal(await shown.getByRole('button', { name: 'New' }).count(), 0);
  await page.getByRole('combobox', { name: 'View as' }).selectOption('buyer');
  await shown.getByRole('row').nth(1).getByRole('link').first().click();
  await shown.getByRole('button', { name: 'Back to the edited screen' }).click();
  await shown.getByRole('row').nth(1).waitFor();

  // A form: Save and Delete are refused in words.
  await page.getByRole('tab', { name: /^Form/ }).first().click();
  const name = shown.getByLabel('Name').first();
  await name.fill('Changed in a preview');
  await shown.getByRole('button', { name: 'Save' }).click();
  await frame.getByRole('status').getByText('it saves nothing').waitFor();
  await page.locator('iframe').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${out}/preview-form.png` });
  assert.ok(await page.evaluate(() => globalThis.document.activeElement?.tagName !== 'BODY'));
  assert.deepEqual(writes, []);
  assert.equal(new URL(page.url()).pathname, '/studio/view/item');
  // The browser's own storage has nothing of the sample records.
  const kept = await page.evaluate(() => Object.keys(globalThis.localStorage));
  assert.deepEqual(
    kept.filter((k) => /recent/.test(k)),
    [],
  );
  assert.deepEqual(errors, []);

  // The app itself stays out of frames; the preview's page is framed by this server alone.
  const policy = async (path) =>
    /frame-ancestors [^;]+/.exec(
      (await fetch(`${base}${path}`)).headers.get('content-security-policy'),
    )?.[0];
  assert.equal(await policy('/studio'), "frame-ancestors 'none'");
  assert.equal(await policy('/_preview'), "frame-ancestors 'self'");
  console.log('studio preview: ok');
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
