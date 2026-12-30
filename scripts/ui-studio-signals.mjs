// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Live values made only in the studio (faz-33/04b, nightly): from an app with one object a browser
 * makes three signals and a page of the blocks that show them; the text form of that page has to
 * be the one of the same page written by hand. Screenshots go to studio-signals-out/. Needs
 * `pnpm -s build` and the UI build (build:app) first.
 * Usage: node scripts/ui-studio-signals.mjs [port]
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3743);
const base = `http://127.0.0.1:${port}`;
const out = 'studio-signals-out';
const tmp = mkdtempSync(join(tmpdir(), 'specdesk-studio-signals-'));
const db = join(tmp, 'db');
const env = { ...process.env, SPECDESK_PASSWORD: 'studio-password' };
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args], { env, encoding: 'utf8' }).trim();
const admin = (...args) => cli('admin', ...args, '--pglite', db);
mkdirSync(out, { recursive: true });
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);

const MACHINE = `object: machine
title_field: name
fields: { name: { type: text, required: true }, hall: { type: select, options: [north, south] }, max: { type: int, label: Max, sample: [75] } }
permissions: { admin: all, sensor: [read] }
`;
const write = (name, app, page) => {
  const dir = join(tmp, name);
  for (const d of ['objects', 'views']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'app.yaml'), `app: plant\nlabel: Plant\nroles: [admin, sensor]\n${app}`);
  writeFileSync(join(dir, 'objects/machine.yaml'), MACHINE);
  writeFileSync(join(dir, 'views/_app.yaml'), `menu:\n  - items: [machine]\n${page}`);
  return dir;
};
const MARKS = "marks: { danger: '>80', warning: '>70' }";
const wanted = write(
  'wanted',
  `signals:
  temperature: { type: decimal, unit: °C, decimals: 1, of: machine, write: [sensor], stale_after: 5s, sample: [61.5, 72.5, 88] }
  mode: { type: select, options: [running, stopped], of: machine, write: [sensor] }
  queue: { type: int, read: [admin], write: [sensor] }
`,
  `pages:
  now:
    type: dashboard
    filters: { hall: { on: { machine: hall }, label: Hall } }
    blocks:
      - kpi: { signal: temperature, filter: name=Alpha 1, ${MARKS} }
      - kpi: { signal: mode, filter: hall=north }
      - kpi: { signal: queue, key: counter }
      - chart: { signal: temperature, chart: bar, filter: hall=north, ${MARKS} }
      - chart: { signal: temperature, chart: line, filter: name=Alpha 1 }
      - chart: { signal: queue, chart: hbar }
`,
);
const made = write('made', '', '');
cli('db', 'apply', made, '--pglite', db);
const tenant = admin('create-tenant', 'Plant').split(' ')[1];
admin('create-user', 'olga@example.com', '--name', 'Olga Owner');
admin('add-member', tenant, 'olga@example.com', 'admin');
const text = (app) => cli('render', '--text', app, '/p/now');

const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', made, '--pglite', db, '--port', `${port}`, '--studio'],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);
const step = (name) => console.log(`studio signals: ${name}`);
let browser;
let page;
try {
  for (let i = 0; ; i++) {
    const up = await fetch(`${base}/`).then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    assert.ok(i < 120, 'the server did not start');
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
  });
  page = await context.newPage();
  page.setDefaultTimeout(6_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.getByLabel('Email').fill('olga@example.com');
  await page.getByLabel('Password').fill('studio-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).waitFor();

  const press = (name) => page.getByRole('button', { name, exact: true }).click();
  const fill = async (label, value) => {
    const box = page.getByLabel(label, { exact: true });
    await box.click();
    await box.fill(value);
  };
  const leave = () => page.keyboard.press('Tab');
  const choose = (label, option) =>
    page.getByRole('combobox', { name: label, exact: true }).selectOption(option);
  const save = async () => {
    await press('Save');
    await page.getByText('Saved.', { exact: true }).waitFor();
  };
  const look = async (name) => {
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => {
        globalThis.document.documentElement.dataset.theme = t;
        globalThis.scrollTo(0, 0);
      }, theme);
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${out}/${name}-${theme}.png`, fullPage: true });
      await page.evaluate(axeSource);
      const bad = await page.evaluate(async () =>
        (await globalThis.axe.run()).violations
          .filter((v) => ['serious', 'critical'].includes(v.impact))
          .map((v) => `${v.id}: ${v.nodes[0].html}`),
      );
      assert.deepEqual(bad, [], `${name} ${theme}`);
    }
    await page.evaluate(() => (globalThis.document.documentElement.dataset.theme = 'light'));
  };

  step('three live values');
  await page.goto(`${base}/studio/app/signals`);
  const add = async (name, type, { of, read } = {}) => {
    const form = page.getByRole('form', { name: 'New live value' });
    await form.getByLabel('Name', { exact: true }).fill(name);
    await choose('New live value: Kind', type);
    await choose('New live value: One for each', of ?? '');
    const roles = [...(of && !read ? [] : [`Seen by ${read}`]), 'Sent by sensor'];
    for (const r of roles) {
      const box = form.getByRole('checkbox', { name: `New live value: ${r}`, exact: true });
      if (!(await box.isChecked())) await box.click();
    }
    await press('Add live value');
    await page.getByRole('group', { name: name.toLowerCase(), exact: true }).waitFor();
  };
  await add('Temperature', 'decimal', { of: 'machine' });
  await fill('temperature Unit', '°C');
  await leave();
  await choose('temperature Old after', '5s');
  await fill('temperature Samples for the preview', '61.5, 72.5, 88');
  await leave();
  // Who is told of it (faz-34/06): of a limit, and of silence.
  await press('temperature: Add alert');
  await choose('temperature Alert 1: When', '>=');
  await fill('temperature Alert 1: Limit', '80');
  await leave();
  await choose('temperature Alert 1: Limit: from', 'max');
  await choose('temperature Decimal places', '1');
  await fill('temperature Alert 1: Over when back by', '5');
  await leave();
  await press('temperature: Add alert');
  await choose('temperature Alert 2: When', '');
  await choose('temperature Alert 2: For as long as', '10m');
  await add('Mode', 'select', { of: 'machine' });
  // Without its options it says what is missing, at the value itself.
  await page.getByRole('group', { name: 'mode' }).getByText('SG005').waitFor();
  await fill('mode New option', 'running, stopped');
  await press('mode Add options');
  // Of a choice it waits for a value (35/01b).
  await press('mode: Add alert');
  await choose('mode Alert 1: When', 'stopped');
  await add('Queue', 'int', { read: 'admin' });
  await look('signals');
  await save();

  step('a page that shows them');
  await page.goto(`${base}/studio`);
  await fill('Page name', 'now');
  await press('Create page');
  await page.getByLabel('Block 1 (Text) Text', { exact: true }).waitFor();
  const block = async (kind, source, n) => {
    await choose('Block kind', kind);
    await choose('Add block for…', source);
    const name = `Block ${n} (${kind === 'kpi' ? 'Figure' : 'Chart'})`;
    await page.getByRole('group', { name, exact: true }).waitFor();
    return name;
  };
  const where = async (name, field, value, picked) => {
    await choose(`${name} Filter: Add condition`, field);
    if (picked) await choose(`${name} Filter 1 Value`, value);
    else {
      await fill(`${name} Filter 1 Value`, value);
      await leave();
    }
  };
  const marks = async (name) => {
    const group = page.getByRole('group', { name, exact: true });
    const fold = group.locator('details', { hasText: 'Marks' }).first();
    // The form is drawn anew after each change, late on a busy machine, and folded then: that may
    // fall between a look and a click, so what is done in the fold opens it and tries again.
    const inFold = async (act) => {
      for (let i = 0; ; i++) {
        try {
          if (!(await fold.evaluate((d) => d.open))) await fold.locator('summary').click();
          return await act({ timeout: 1_000 });
        } catch (e) {
          if (e.name !== 'TimeoutError' || i === 9) throw e;
        }
      }
    };
    for (const [word, n] of [
      ['Critical when', '80'],
      ['Warning when', '70'],
    ]) {
      const own = page.getByRole('combobox', { name: `${name} Marks: ${word}`, exact: true });
      const limit = group.getByRole('spinbutton', { name: new RegExp(`${word}, `) });
      await inFold((t) => own.selectOption('>', t));
      await inFold((t) => limit.waitFor(t));
      await inFold(async (t) => {
        await limit.fill(n, t);
        await limit.press('Tab', t);
      });
    }
  };
  let name = await block('kpi', 'signal:temperature', 2);
  await where(name, 'name', 'Alpha 1');
  await marks(name);
  name = await block('kpi', 'signal:mode', 3);
  await where(name, 'hall', 'north', true);
  // Records first, a live value then: what does not fit goes.
  name = await block('kpi', 'machine', 4);
  await choose(`${name} Records of`, 'signal:queue');
  await fill(`${name} Which one`, 'counter');
  await leave();
  name = await block('chart', 'signal:temperature', 5);
  await where(name, 'hall', 'north', true);
  await marks(name);
  name = await block('chart', 'signal:temperature', 6);
  await choose(`${name} Chart`, 'line');
  await where(name, 'name', 'Alpha 1');
  name = await block('chart', 'signal:queue', 7);
  await choose(`${name} Chart`, 'hbar');
  await press('Block 1 (Text) Remove');
  await choose('Add filter …', 'hall');
  await save();
  await page.waitForTimeout(3000);
  await look('page');

  step('the same as by hand');
  console.log(cli('check', made));
  assert.match(
    readFileSync(join(made, 'app.yaml'), 'utf8').replaceAll(/\s+/g, ' '),
    /when: ['"]?>=max['"]?,? for: 1m,? back: 5,? to: admin.* silent: 10m,? to: admin.* when: stopped,? to: admin/,
  );
  assert.equal(text(made), text(wanted));

  step('a live value that a page needs');
  await page.goto(`${base}/studio/app/signals`);
  await press('Remove queue');
  await page.getByText('queue is shown on: Now.').waitFor();
  assert.deepEqual(errors, []);
  step('done');
} catch (e) {
  await page?.screenshot({ path: `${out}/failed.png`, fullPage: true });
  console.log('messages', await page?.locator('.text-danger').allInnerTexts());
  throw e;
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
