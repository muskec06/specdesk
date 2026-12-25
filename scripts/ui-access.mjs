// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Access for everybody (faz-27/04, nightly): every screen of an app and the dialogs people open are
 * checked with axe in light and dark at desktop and phone width, and the daily path (sign in, find a
 * record, change it, save, look around) is done with the keyboard only, with the focus in sight at
 * each step. Pictures go to access-out/. Needs `pnpm -s build` and build:app first.
 * Usage: node scripts/ui-access.mjs [port]
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3790);
const base = `http://127.0.0.1:${port}`;
const out = 'access-out';
const app = 'examples/purchasing';
const email = 'olga@example.com';
const password = 'access-password';
const db = join(mkdtempSync(join(tmpdir(), 'specdesk-access-')), 'db');
mkdirSync(out, { recursive: true });
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const step = (s) => console.log(`access: ${s}`);
const must = (cond, what) => {
  if (!cond) throw new Error(`access: ${what}`);
};
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args, '--pglite', db], {
    env: { ...process.env, SPECDESK_PASSWORD: password },
    encoding: 'utf8',
  }).trim();
cli('db', 'apply', app);
cli('admin', 'init', app, '--email', email);
for (const object of ['supplier', 'item', 'purchase_request', 'purchase_order'])
  cli('data', 'seed', app, object, '--count', '12', '--user', email);
const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', app, '--pglite', db, '--port', String(port)],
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
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e}`));

  const get = async (url) =>
    (await (await context.request.get(`${base}/api/v1${url}`)).json()).data;

  // ---- The keyboard only ----
  const focused = () =>
    page.evaluate(() => {
      const e = globalThis.document.activeElement;
      const at = e.getBoundingClientRect();
      const css = globalThis.getComputedStyle(e);
      // The focus is drawn by an outline or a ring (box-shadow) on the element or its frame.
      const drawn = (x) => {
        const c = globalThis.getComputedStyle(x);
        return (
          (c.outlineStyle !== 'none' && c.outlineWidth !== '0px') ||
          /\b[1-9]\d*px\b/.test(c.boxShadow)
        );
      };
      return {
        name: (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 60),
        label: e.labels?.[0]?.textContent?.trim() ?? '',
        tag: e.tagName.toLowerCase(),
        href: e.getAttribute('href') ?? '',
        seen:
          at.width > 0 &&
          at.bottom > 0 &&
          at.top < globalThis.innerHeight &&
          css.visibility !== 'hidden',
        drawn: drawn(e) || (e.parentElement ? drawn(e.parentElement) : false),
      };
    });
  /** Tab until the wanted element has the focus; every stop must be in sight. */
  const tabTo = async (want, what, max = 80) => {
    const stops = [];
    for (let i = 0; i < max; i++) {
      await page.keyboard.press('Tab');
      const f = await focused();
      if (f.tag === 'body') continue;
      const name = `${f.tag} "${f.label || f.name}"`;
      stops.push(name);
      if (!f.seen) problems.push(`keyboard: ${name} has the focus out of sight (${what})`);
      if (!f.drawn) problems.push(`keyboard: ${name} does not show the focus (${what})`);
      if (want(f)) return f;
    }
    throw new Error(
      `access: ${what} cannot be reached with Tab on ${page.url()}: ${stops.slice(-40).join(', ')}`,
    );
  };
  step('sign in and change a record with the keyboard only');
  await page.goto(base);
  await page.getByLabel('Email').waitFor();
  if ((await focused()).label !== 'Email') await tabTo((f) => f.label === 'Email', 'the email box');
  await page.keyboard.type(email);
  await tabTo((f) => f.label === 'Password', 'the password box');
  await page.keyboard.type(password);
  await page.keyboard.press('Enter');
  await page.getByRole('navigation').first().waitFor();
  await tabTo((f) => f.href === '/supplier', 'the suppliers in the menu');
  await page.keyboard.press('Enter');
  // Until the list is there the home page stays, and it has tables too.
  await page.getByRole('searchbox').waitFor();
  await page.locator('tbody tr').nth(3).waitFor();
  await page.keyboard.press('/');
  must((await focused()).tag === 'input', '"/" goes to the search box');
  const first = (await get('/supplier?limit=1'))[0].record_name;
  await page.keyboard.type(first);
  await page.waitForFunction(
    () => globalThis.document.querySelectorAll('tbody tr').length === 1,
    undefined,
    { timeout: 10_000 },
  );
  await tabTo((f) => f.tag === 'tr', 'the row of the found record');
  await page.keyboard.press('Enter');
  await page.waitForURL(/\/supplier\/[0-9a-f-]{36}/, { timeout: 10_000 });
  await page.getByRole('textbox', { name: 'Phone' }).waitFor();
  await tabTo((f) => f.label === 'Phone', 'the phone field');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('+90 212 000 00 00');
  await page.keyboard.press('Control+S');
  await page
    .getByText(/^Saved/)
    .first()
    .waitFor();
  must((await focused()).label === 'Phone', 'the focus stays in the field after saving');
  step('a dialog gives the focus back');
  await page.keyboard.press('Control+K');
  await page.getByRole('dialog').waitFor();
  await page.keyboard.type('purchase orders');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await page.waitForTimeout(100);
  must((await focused()).label === 'Phone', 'the focus is lost when the command palette closes');

  // ---- Every screen ----
  const sizes = [
    ['light', 1280],
    ['dark', 1280],
    ['light', 390],
    ['dark', 390],
  ];
  let looked = 0;
  const axe = async (name) => {
    for (const [theme, width] of sizes) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate((t) => (globalThis.document.documentElement.dataset.theme = t), theme);
      await page.waitForTimeout(250);
      if (!(await page.evaluate(() => 'axe' in globalThis))) await page.evaluate(axeSource);
      const bad = await page.evaluate(async () => {
        const r = await globalThis.axe.run();
        return r.violations
          .filter((v) => v.impact !== 'minor')
          .map((v) => `${v.impact} ${v.id}: ${v.nodes[0].html.slice(0, 160)}`);
      });
      if (bad.length) {
        await page.screenshot({ path: `${out}/${name}-${theme}-${width}.png` });
        problems.push(...bad.map((b) => `${name} ${theme} ${width}: ${b}`));
      }
      looked++;
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => (globalThis.document.documentElement.dataset.theme = 'light'));
  };
  const order = (await get('/purchase_order?limit=1'))[0].id;
  const spec = await (await context.request.get(`${base}/api/v1/_spec`)).json();
  const views = (spec.data ?? spec).views.filter((v) => !['form', 'print'].includes(v.type));
  const screens = [
    ['home', '/'],
    ['new', '/purchase_order/new'],
    ['record', `/purchase_order/${order}`],
    ['print', `/purchase_order/${order}/print`],
    ['deleted', '/supplier/_deleted'],
    ['work', '/_work'],
    ['drafts', '/_drafts'],
    ['proposals', '/_proposals'],
    ['account', '/_account'],
    ['people', '/admin/people'],
    ['organisation', '/admin/organisation'],
    ['integrations', '/admin/integrations'],
    ['personal', '/admin/personal'],
    ['emails', '/admin/emails'],
    ...views.map((v) => [`${v.object}-${v.name}`, `/${v.object}/views/${v.name}`]),
  ];
  step(`${screens.length} screens`);
  for (const [name, path] of screens) {
    await page.goto(`${base}${path}`);
    await page.locator('h1').first().waitFor();
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await axe(name);
  }
  step('dialogs');
  const dialogs = [
    ['palette', '/', () => page.keyboard.press('Control+K')],
    ['import', '/supplier', () => page.getByRole('button', { name: 'Import' }).click()],
    ['columns', '/supplier', () => page.getByRole('button', { name: 'Columns' }).click()],
  ];
  for (const [name, path, open] of dialogs) {
    await page.goto(`${base}${path}`);
    await page.locator('h1').first().waitFor();
    await page.locator('#root a, #root button').first().focus();
    await open();
    await page.getByRole('dialog').first().waitFor();
    await axe(name);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').first().waitFor({ state: 'detached' });
    await page.waitForTimeout(100);
    if ((await focused()).tag === 'body') problems.push(`${name}: the focus is lost on closing`);
  }
  await page.screenshot({ path: `${out}/last.png` });
  must(!problems.length, `${problems.length} problems\n${[...new Set(problems)].join('\n')}`);
  step(`${looked} looks, no problem`);
} finally {
  await browser?.close();
  server.kill();
}
