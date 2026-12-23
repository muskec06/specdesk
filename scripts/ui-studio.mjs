// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * An app built only in the studio (faz-19/04, nightly CI): from `scaffold app` a browser makes
 * an equipment loan app (three objects, roles, a workflow, a board, a report, a home page, a
 * menu), applies it and uses it as two roles. No spec file is written by this script; at the
 * end `specdesk check` has to pass without a warning. Counts the actions a person needs.
 * Screenshots go to studio-out/. Needs `pnpm -s build` and the UI build (build:app) first.
 * Usage: node scripts/ui-studio.mjs [port]
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3140);
const base = `http://127.0.0.1:${port}`;
const out = 'studio-out';
const tmp = mkdtempSync(join(tmpdir(), 'specdesk-studio-'));
const app = join(tmp, 'loans');
const db = join(tmp, 'db');
const env = { ...process.env, SPECDESK_PASSWORD: 'studio-password' };
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args], { env, encoding: 'utf8' }).trim();
const admin = (...args) => cli('admin', ...args, '--pglite', db);

mkdirSync(out, { recursive: true });
cli('scaffold', 'app', app);
cli('db', 'apply', app, '--pglite', db);
const tenant = admin('create-tenant', 'Workshop').split(' ')[1];
// Only the owner comes from the shell; the owner adds the others in the app (faz-20/02b).
admin('create-user', 'olga@example.com', '--name', 'Olga Owner');
admin('add-member', tenant, 'olga@example.com', 'admin');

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
  ],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);

const counts = [];
const step = (name) => {
  counts.push({ name, actions: 0 });
  console.log(`studio: ${name}`);
};
const act = () => counts.at(-1).actions++;
let browser;
let last;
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
  const errors = [];
  const signIn = async (email) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await context.newPage();
    last = p;
    // A save waits for the check and the preview: seconds on a busy machine.
    p.setDefaultTimeout(20_000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`${base}/`);
    await p.getByLabel('Email').fill(email);
    await p.getByLabel('Password').fill('studio-password');
    await p.getByRole('button', { name: 'Sign in', exact: true }).click();
    await p.getByRole('button', { name: 'Sign out' }).waitFor();
    return p;
  };
  const page = await signIn('olga@example.com');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const click = async (target) => (act(), target.click());
  const press = (name) => click(button(name));
  const fill = async (label, value) => {
    act();
    const input = page.getByLabel(label, { exact: true });
    await input.fill(value);
    await input.press('Tab');
  };
  const choose = async (label, option) => (
    act(),
    page.getByRole('combobox', { name: label, exact: true }).selectOption(option)
  );
  const tick = async (label, on = true) => (
    act(),
    page.getByRole('checkbox', { name: label, exact: true }).setChecked(on)
  );
  const open = async (group, name) => {
    await click(
      page
        .getByRole('group', { name: group, exact: true })
        .getByRole('link', { name, exact: true }),
    );
    await page.getByRole('heading', { name, level: 2, exact: true }).waitFor();
  };
  const save = async () => {
    await press('Save');
    await page.getByText('Saved.', { exact: true }).waitFor();
  };
  const start = () => click(page.getByRole('link', { name: 'Studio', exact: true }));
  const apply = async () => {
    await press('Apply');
    await page.getByText(/^Applied:/).waitFor();
  };
  const shot = (name) => page.screenshot({ path: `${out}/${name}.png`, fullPage: true });

  step('sample object away');
  await start();
  await open('Objects', 'Note');
  await press('Delete note');
  await press('Delete');
  await page.getByRole('heading', { name: 'Note', level: 2 }).waitFor({ state: 'detached' });

  step('name and roles');
  await open('App', 'App settings');
  await fill('App name', 'Equipment loans');
  await fill('Roles (a, b)', 'admin, manager, staff');
  await save();

  step('three objects');
  const object = async (name, label) => {
    await start();
    await fill('Object name', name);
    await press('Create object');
    await page.getByLabel('Object label', { exact: true }).waitFor();
    await fill('Object label', label);
  };
  const field = async (name, type, label) => {
    await fill('New field name', name);
    await choose('New field type', type);
    await press('Add field');
    if (label) await fill(`${name} Label`, label);
  };
  await object('equipment', 'Equipment');
  await field('category', 'select');
  await fill('category options', 'tool|machine|vehicle');
  await field('available', 'bool');
  await fill('available Default', 'true');
  await save();
  await object('person', 'Person');
  await field('email', 'text', 'E-mail');
  await press('email Settings');
  await choose('email format', 'email');
  await save();
  await object('loan', 'Loan');
  await field('equipment', 'link');
  await choose('equipment to', 'equipment');
  await tick('equipment Required');
  await field('person', 'link', 'Borrower');
  await choose('person to', 'person');
  await tick('person Required');
  await field('due', 'date', 'Back by');
  await tick('due Required');
  await field('status', 'select');
  await fill('status options', 'asked|lent|returned');
  await fill('status Default', 'asked');
  await click(button('name Remove'));
  await fill('Record number', 'L-{YYYY}-{####}');
  await save();
  await shot('1-loan');

  step('first apply');
  await tick('Allow destructive steps (data is lost)');
  await apply();

  step('who may do what');
  await open('Objects', 'Loan');
  await tick('staff update', false);
  await tick('staff delete', false);
  await choose('staff Rows', 'Own rows only');
  await save();
  for (const name of ['Equipment', 'Person']) {
    await open('Objects', name);
    for (const o of ['create', 'update', 'delete']) await tick(`staff ${o}`, false);
    await save();
  }

  step('workflow');
  await open('Objects', 'Loan');
  await press('Add workflow on status');
  const transition = async (name, from, to, label) => {
    await fill('Transition name', name);
    await choose('From', from);
    await choose('To', to);
    await press('Add transition');
    await fill(`${name} Label`, label);
    await tick(`${name} role manager`);
  };
  // Adding the workflow wrote the first transition already.
  await fill('to_lent Label', 'Lend');
  await tick('to_lent role manager');
  await transition('take_back', 'lent', 'returned', 'Take back');
  await save();
  await shot('2-workflow');

  step('views');
  const view = async (name, type) => {
    await fill('New view name', name);
    await choose('New view type', type);
    await press('Add view');
    await page.getByRole('tab', { name: new RegExp(`^${name}`), selected: true }).waitFor();
  };
  await open('Views', 'Loan');
  await press('Start with a list view');
  await page.getByLabel('New view name', { exact: true }).waitFor();
  await view('board', 'Board');
  await view('by_equipment', 'Report');
  await fill('View label', 'Loans by equipment');
  await choose('Group 1', 'equipment');
  await save();
  await shot('3-report');

  step('home page');
  await start();
  await fill('Page name', 'home');
  await press('Create page');
  await page.getByLabel('Block 1 (text) text', { exact: true }).waitFor();
  await fill('Block 1 (text) text', '# Equipment loans');
  await choose('Object…', 'loan');
  await press('Add block');
  await fill('Block 2 (kpi) label', 'Out now');
  await press('Block 2 (kpi) filter: Add condition');
  await choose('Block 2 (kpi) filter 1 Field', 'Status');
  await choose('Block 2 (kpi) filter 1 Value', 'lent');
  await choose('Block kind', 'list');
  await choose('Object…', 'loan');
  await press('Add block');
  await save();
  await shot('4-home');

  step('menu');
  await open('App', 'Menu');
  await fill('New group heading', 'Lending');
  await choose('First item…', 'loan');
  await press('Add group');
  await save();
  await shot('5-menu');

  step('apply');
  if (await button('Apply').count()) await apply();

  step('add the people');
  await click(page.getByRole('link', { name: 'People', exact: true }));
  const invite = async (email, name, role) => {
    await press('Add person');
    await fill('Email', email);
    await fill('Full name', name);
    await tick(role);
    await shot(`8-add-${role.toLowerCase()}`);
    await press('Add');
    const link = await page.getByLabel('password link').innerText();
    await page.getByRole('row').filter({ hasText: email }).waitFor();
    await shot('8-people');
    await press('Close');
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await context.newPage();
    last = p;
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(link);
    await p.getByRole('heading', { name: 'Welcome! Choose a password' }).waitFor();
    // The secret is gone from the address bar.
    await p.waitForURL(`${base}/set-password`);
    await p.screenshot({ path: `${out}/9-password.png` });
    await p.getByLabel('New password').fill('studio-password');
    await p.getByRole('button', { name: 'Set password' }).click();
    await p.getByText('Your password is set.').waitFor();
    await context.close();
    last = page;
  };
  await invite('mia@example.com', 'Mia Manager', 'Manager');
  await invite('sam@example.com', 'Sam Staff', 'Staff');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('list', { name: 'People' }).waitFor();
  const wide = await page.evaluate(
    () => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth,
  );
  assert.ok(wide <= 0, `the people screen is ${wide} px too wide for a phone`);
  await shot('8-people-phone');
  await page.setViewportSize({ width: 1280, height: 900 });

  step('use it as the manager');
  const mia = await signIn('mia@example.com');
  const create = async (p, object, label, fields) => {
    await p.goto(`${base}/${object}/new`);
    for (const [name, value, pick] of fields) {
      const input = p.getByLabel(name, { exact: true });
      await input.fill(value);
      if (pick) await p.getByRole('option', { name: value }).click();
    }
    await p.getByRole('button', { name: 'Save', exact: true }).click();
    await p.getByText(label).first().waitFor();
  };
  await create(mia, 'equipment', 'Cordless drill', [['Name', 'Cordless drill']]);
  await create(mia, 'person', 'Ada Borrower', [
    ['Name', 'Ada Borrower'],
    ['E-mail', 'ada@example.com'],
  ]);
  step('use it as staff');
  const sam = await signIn('sam@example.com');
  await create(sam, 'loan', /^L-\d{4}-0001$/, [
    ['Equipment', 'Cordless drill', true],
    ['Borrower', 'Ada Borrower', true],
    ['Back by', '2030-01-15'],
  ]);
  const record = sam.url();
  // Staff asks; only the manager lends.
  assert.equal(await sam.getByRole('button', { name: 'Lend', exact: true }).count(), 0);
  await sam.goto(`${base}/equipment`);
  await sam.getByText('Cordless drill').first().waitFor();
  assert.equal(await sam.getByRole('button', { name: 'New Equipment' }).count(), 0);
  step('the manager lends');
  last = mia;
  await mia.goto(record);
  await mia.getByRole('button', { name: 'Lend', exact: true }).click();
  await mia.getByRole('button', { name: 'Take back', exact: true }).waitFor();
  await mia.goto(`${base}/loan/views/board`);
  await mia
    .getByText(/^L-\d{4}-0001$/)
    .first()
    .waitFor();
  await mia.screenshot({ path: `${out}/6-board.png` });
  await mia.goto(`${base}/loan/views/by_equipment`);
  await mia.getByText('Cordless drill').first().waitFor();
  await mia.goto(`${base}/`);
  await mia.getByText('Out now').waitFor();
  await mia.waitForLoadState('networkidle');
  await mia.screenshot({ path: `${out}/7-home.png` });

  const checked = cli('check', app);
  console.log(checked);
  // One line: no error (the exit code) and no warning.
  assert.match(checked, /^ok .*$/);
  assert.deepEqual(errors, []);
  for (const c of counts.filter((c) => c.actions)) console.log(`  ${c.actions} ${c.name}`);
  const total = counts.reduce((n, c) => n + c.actions, 0);
  console.log(`studio: ok, ${total} actions`);
} catch (e) {
  // What the person would see: the screen and its messages.
  await last?.screenshot({ path: `${out}/failed.png`, fullPage: true });
  console.log('studio: messages', await last?.locator('.text-danger').allInnerTexts());
  throw e;
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
