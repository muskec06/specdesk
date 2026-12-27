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
    // Nobody leaves a box with Tab before they click elsewhere: that click must count (faz-27/03).
    const box = page.getByLabel(label, { exact: true });
    await box.click();
    await box.fill(value);
  };
  const choose = async (label, option) => {
    act();
    const box = page.getByRole('combobox', { name: label, exact: true });
    await box.focus();
    await box.selectOption(option);
  };
  // The box turns when the edit is checked, a moment after the click.
  const tick = async (label, on = true) => {
    act();
    const box = (checked) => page.getByRole('checkbox', { name: label, exact: true, checked });
    if (await box(on).count()) return;
    await box(!on).click();
    await box(on).waitFor();
  };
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
  const shot = async (name) => {
    // Else the bar that stays in sight is drawn over the middle of the page.
    await page.evaluate(() => globalThis.scrollTo(0, 0));
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  };
  step('sample object away');
  await start();
  await open('Objects', 'Note');
  await press('Delete note');
  await press('Delete');
  await page.getByRole('heading', { name: 'Note', level: 2 }).waitFor({ state: 'detached' });

  step('name and roles');
  await open('App', 'App settings');
  await fill('App name', 'Equipment loan');
  await page.keyboard.type('s');
  await page.keyboard.press('Tab');
  // The next box has the focus once the edit is checked.
  await page.waitForFunction(
    () => globalThis.document.activeElement?.tagName === 'INPUT',
    undefined,
    { timeout: 5000 },
  );
  await fill('Roles (a, b)', 'admin, manager, staff');
  await save();

  step('three objects');
  /** A line of the new-field form; the empty line after it is there already. */
  const field = async (n, name, type, { options, required, yes } = {}) => {
    const line = `New field ${n}`;
    if (name) await fill(`${line} Name`, name);
    if (type) await choose(`${line} Type`, type);
    if (options) await fill(`${line} Options`, options);
    if (yes) await choose(`${line} Default`, 'true');
    if (required) await tick(`${line} Required`);
  };
  const another = async () => {
    await press('Create and add another');
    await page.waitForFunction(
      () => globalThis.document.querySelector('form[aria-label="New object"] input')?.value === '',
    );
  };
  await start();
  await fill('Object name', 'Equipment');
  await tick('May change it admin');
  await tick('May change it manager');
  await field(2, 'Category', 'select', { options: 'tool, machine, vehicle' });
  await field(3, 'Available', 'bool', { yes: true });
  await shot('1-object');
  await another();
  await fill('Object name', 'Person');
  await field(2, 'E-mail', 'text:email');
  await another();
  await fill('Object name', 'Loan');
  await tick('May change it staff');
  // A loan is known by its number: its first field is no name but the equipment.
  await field(1, 'Equipment', 'link:equipment');
  await field(2, 'Borrower', 'link:person', { required: true });
  await field(3, 'Back by', 'date', { required: true });
  await field(4, 'Status', 'select', { options: 'asked, lent, returned' });
  await press('Create object');
  await page.getByLabel('Object label', { exact: true }).waitFor();
  await fill('Record number', 'L-{YYYY}-{####}');

  step('who may do what');
  await tick('staff Change', false);
  await tick('staff Delete', false);
  await choose('staff Rows', 'Own rows only');

  step('workflow');
  // Lending and taking back: one transition for each option after the first.
  await press('Add workflow on status');
  await fill('to_lent Label', 'Lend');
  await tick('to_lent Roles manager');
  await fill('to_returned Label', 'Take back');
  await tick('to_returned Roles manager');
  await save();
  await shot('1-loan');

  step('views');
  const view = async (type, tab) => {
    await choose('Add view…', type);
    await page.getByRole('tab', { name: tab, selected: true }).waitFor();
  };
  await open('Views', 'Loan');
  await press('Start with a list view');
  await page.getByLabel('New view name, optional', { exact: true }).waitFor();
  await view('Board', /^Board|^Kanban/);
  await fill('New view name, optional', 'Loans by equipment');
  await view('Report', /^Loans by equipment|^loans_by_equipment/);
  await choose('Group 1', 'equipment');
  await save();
  await shot('3-report');

  step('home page');
  await start();
  await fill('Page name', 'home');
  await press('Create page');
  await page.getByLabel('Block 1 (Text) Text', { exact: true }).waitFor();
  await fill('Block 1 (Text) Text', '# Equipment loans');
  await choose('Add block for…', 'loan');
  await fill('Block 2 (Figure) Title', 'Out now');
  await choose('Block 2 (Figure) Filter: Add condition', 'Status');
  await choose('Block 2 (Figure) Filter 1 Value', 'lent');
  await choose('Block kind', 'list');
  await choose('Add block for…', 'loan');
  await choose('Add filter …', 'status');
  await save();
  await shot('4-home');

  step('menu');
  await open('App', 'Menu');
  await fill('New group heading', 'Lending');
  await choose('Add group with…', 'loan');
  await save();
  await shot('5-menu');

  // Everything above was made of objects that had no table yet (faz-21/05).
  step('apply');
  await tick('Allow destructive steps (data is lost)');
  await apply();

  step('add the people');
  await click(page.getByRole('link', { name: 'People', exact: true }));
  const invite = async (email, name, role) => {
    await press('Add person');
    await fill('Email', email);
    await fill('Full name', name);
    await tick(role);
    await shot(`8-add-${role.toLowerCase()}`);
    await press('Add');
    await page.getByRole('status').filter({ hasText: name }).waitFor();
    const link = await page.getByLabel('password link').innerText();
    await page.getByRole('row').filter({ hasText: email }).waitFor();
    await shot('8-people');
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
  await mia.goto(`${base}/loan/views/kanban`);
  await mia
    .getByText(/^L-\d{4}-0001$/)
    .first()
    .waitFor();
  await mia.screenshot({ path: `${out}/6-board.png` });
  await mia.goto(`${base}/loan/views/loans_by_equipment`);
  await mia.getByText('Cordless drill').first().waitFor();
  await mia.goto(`${base}/`);
  await mia.getByText('Out now').waitFor();
  await mia.waitForLoadState('networkidle');
  await mia.screenshot({ path: `${out}/7-home.png` });

  const counted = counts.length;
  step('a form for visitors');
  last = page;
  await start();
  await open('App', 'Public forms');
  await fill('Form title', 'Sign up to borrow');
  await choose('Makes a record of', 'person');
  await press('Create form');
  await page.getByRole('tab', { name: 'Sign up to borrow', selected: true }).waitFor();
  await choose('Add field to ask…', 'e_mail');
  await tick('e_mail Needed');
  await fill('name Name on the form', 'Your name');
  await fill('Text after sending', 'See you at the workshop.');
  await save();
  const address = await page.getByLabel('Address for visitors').inputValue();
  await shot('10-form');
  const visitor = await (await browser.newContext()).newPage();
  last = visitor;
  visitor.on('pageerror', (e) => errors.push(e.message));
  await visitor.goto(address);
  await visitor.getByLabel(/^Your name/).fill('Vera Visitor');
  await visitor.getByLabel(/^E-mail/).fill('vera@example.com');
  await visitor.getByRole('button', { name: 'Send' }).click();
  await visitor.getByText('See you at the workshop.').waitFor();
  last = mia;
  await mia.goto(`${base}/person`);
  await mia.getByText('Vera Visitor').first().waitFor();

  const checked = cli('check', app);
  console.log(checked);
  // One line: no error (the exit code) and no warning.
  assert.match(checked, /^ok .*$/);
  assert.deepEqual(errors, []);
  for (const c of counts.filter((c) => c.actions)) console.log(`  ${c.actions} ${c.name}`);
  const total = counts.slice(0, counted).reduce((n, c) => n + c.actions, 0);
  console.log(`studio: ok, ${total} actions, then the form`);
  // faz-20/05a: it was 128. More steps for the same app need a reason.
  assert.ok(total <= 85, `${total} actions, at most 85`);
} catch (e) {
  // What the person would see: the screen and its messages.
  await last?.screenshot({ path: `${out}/failed.png`, fullPage: true });
  console.log('studio: messages', await last?.locator('.text-danger').allInnerTexts());
  throw e;
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
