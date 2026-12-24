// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * An app in another time zone than the browser (faz-22/01b, nightly): the app is where it is
 * another day than in UTC right now, the browser in New York. A new record, a typed hour, a
 * filter and the calendar have the app's day. Needs `pnpm -s build` and build:app first.
 * Usage: node scripts/ui-zone.mjs [port]
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { URL } from 'node:url';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3170);
const base = `http://127.0.0.1:${port}`;
const tmp = mkdtempSync(join(tmpdir(), 'specdesk-zone-'));
const app = join(tmp, 'clinic');
const db = join(tmp, 'db');
// UTC+14 is a day ahead from 10:00 UTC on, UTC-11 a day behind before 11:00.
const ahead = new Date().getUTCHours() >= 10;
const zone = ahead ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago';
const HOURS = ahead ? 14 : -11;
const there = (at) => new Date(at.getTime() + HOURS * 3_600_000).toISOString();
const env = { ...process.env, SPECDESK_PASSWORD: 'clinic-password' };
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args], { env, encoding: 'utf8' }).trim();
const admin = (...args) => cli('admin', ...args, '--pglite', db);

cli('scaffold', 'app', app);
rmSync(join(app, 'objects/note.yaml'), { force: true });
rmSync(join(app, 'views'), { recursive: true, force: true });
writeFileSync(join(app, 'app.yaml'), `app: clinic\nroles: [boss]\ntimezone: ${zone}\n`);
writeFileSync(
  join(app, 'objects/visit.yaml'),
  'object: visit\ntitle_field: name\nfields:\n  name: text\n  day: { type: date, default: today }\n  seen: { type: datetime, default: now }\npermissions: { boss: all }\n',
);
mkdirSync(join(app, 'views'), { recursive: true });
mkdirSync('zone-out', { recursive: true });
writeFileSync(
  join(app, 'views/visit.yaml'),
  'object: visit\nviews:\n  list: { type: list, columns: [name, day, seen] }\n  plan: { type: calendar, date_field: seen }\n',
);
cli('db', 'apply', app, '--pglite', db);
const tenant = admin('create-tenant', 'Clinic').split(' ')[1];
admin('create-user', 'ann@example.com', '--name', 'Ann');
admin('add-member', tenant, 'ann@example.com', 'boss');

const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', app, '--pglite', db, '--port', String(port)],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);
const step = (name) => console.log(`zone: ${name}`);
let browser;
let page;
try {
  for (let i = 0; ; i++) {
    const up = await fetch(`${base}/`).then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    assert(i < 100, 'the server did not start');
    await new Promise((r) => setTimeout(r, 200));
  }
  browser = await chromium.launch();
  const context = await browser.newContext({ timezoneId: 'America/New_York', locale: 'en-US' });
  page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/`);
  await page.getByLabel('Email').fill('ann@example.com');
  await page.getByLabel('Password').fill('clinic-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).waitFor();

  step(`a new record at ${new Date().toISOString()} in ${zone}`);
  await page.goto(`${base}/visit/new`);
  const day = page.getByLabel('Day', { exact: true });
  const seen = page.getByLabel('Seen', { exact: true });
  const today = there(new Date()).slice(0, 10);
  assert.notEqual(today, new Date().toISOString().slice(0, 10), 'the days do not differ');
  assert.equal(await day.inputValue(), today);
  assert.equal((await seen.inputValue()).slice(0, 13), there(new Date()).slice(0, 13));
  await page.getByText(zone.split('/')[1].replace('_', ' '), { exact: true }).waitFor();
  await page.getByLabel('Name', { exact: true }).fill('First');
  await seen.fill(`${today}T00:15`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForURL((u) => /\/visit\/[0-9a-f-]{36}$/.test(u.pathname));
  const saved = page.getByLabel('Seen', { exact: true });
  await page.reload();
  assert.equal(await saved.inputValue(), `${today}T00:15`);
  const id = new URL(page.url()).pathname.split('/').pop();
  const doc = await page.evaluate(
    (path) => fetch(path).then((r) => r.json()),
    `/api/v1/visit/${id}`,
  );
  const utc = new Date(Date.parse(`${today}T00:15:00Z`) - HOURS * 3_600_000).toISOString();
  assert.equal(new Date((doc.data ?? doc).seen).toISOString(), utc);

  step('the list shows and filters by its day');
  await page.goto(`${base}/visit?day=$today&seen[gte]=$today`);
  const row = page.getByRole('row').filter({ hasText: 'First' });
  await row.waitFor();
  assert.match(await row.innerText(), /12:15 AM/);
  await page.goto(`${base}/visit?seen[lt]=$today`);
  await page.getByText('First').waitFor({ state: 'detached' });

  step('a typed filter means its clock');
  const choose = (label, option) =>
    page.getByRole('combobox', { name: label, exact: true }).selectOption(option);
  for (const [typed, found] of [
    ['00:10', true],
    ['00:20', false],
  ]) {
    await page.goto(`${base}/visit`);
    await row.waitFor();
    await page.getByRole('button', { name: 'Add filter' }).click();
    await choose('Field', 'seen');
    await choose('Operator', 'gt');
    await page.getByLabel('Value', { exact: true }).fill(`${today}T${typed}`);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.getByText(/12:[12]0 AM/).waitFor();
    await row.waitFor({ state: found ? 'visible' : 'detached' });
  }

  step('the calendar has it on today');
  await page.goto(`${base}/visit/views/plan`);
  await page.getByText('00:15').first().waitFor();
  assert.deepEqual(errors, []);
  // One process at a time opens the database.
  const stopped = new Promise((r) => server.once('exit', r));
  server.kill();
  await stopped;
  const text = cli(
    ...['render', '--text', app, '/visit/views/plan'],
    ...['--pglite', db, '--user', 'ann@example.com'],
  );
  assert.match(text, /\(today\)\n\s*- 00:15 · First/);
  step('ok');
} catch (e) {
  await page?.screenshot({ path: 'zone-out/failed.png' }).catch(() => {});
  throw e;
} finally {
  await browser?.close();
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}
