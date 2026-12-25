// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The second step at sign-in in a real browser (faz-26/01b, nightly). An admin sets it up and asks
 * everybody for it; a colleague on a phone, in Turkish, can only set it up, then signs in with a
 * code and with a recovery code; the admin resets it. Then sessions and a new password (26/02),
 * and what is stored about somebody (26/03). axe and pictures go to second-step-out/.
 * Needs `pnpm -s build` and build:app first. Usage: node scripts/ui-second-step.mjs [port]
 */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3680);
const base = `http://127.0.0.1:${port}`;
const out = 'second-step-out';
mkdirSync(out, { recursive: true });
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const tmp = mkdtempSync(join(tmpdir(), 'specdesk-step-'));
const db = join(tmp, 'db');
const PASSWORD = 'helpdesk-password';
const env = {
  ...process.env,
  SPECDESK_PASSWORD: PASSWORD,
  SECRET_KEY: 'a key for this test only, 32 characters',
};
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args], { env, encoding: 'utf8' }).trim();
const admin = (...args) => cli('admin', ...args, '--pglite', db);

/** What an authenticator app shows (RFC 6238); written again here, not taken from the server. */
let last = 0;
async function codeOf(secret) {
  // A code works once: wait for the next half minute when this one was used.
  while (Math.floor(Date.now() / 30_000) <= last) await new Promise((r) => setTimeout(r, 500));
  last = Math.floor(Date.now() / 30_000);
  const bits = [...secret]
    .map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'))
    .join('');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(last));
  const mac = createHmac('sha1', key).update(counter).digest();
  const n = mac.readUInt32BE(mac[19] & 15) & 0x7fffffff;
  return String(n % 1_000_000).padStart(6, '0');
}

cli('db', 'apply', 'examples/helpdesk', '--pglite', db);
const tenant = admin('create-tenant', 'Helpdesk').split(' ')[1];
for (const [email, name, role] of [
  ['olga@example.com', 'Olga Owner', 'admin,lead'],
  ['ayse@example.com', 'Ayşe Demir', 'agent'],
]) {
  admin('create-user', email, '--name', name);
  admin('add-member', tenant, email, role);
}

const server = spawn(
  'node',
  [
    'packages/cli/bin/specdesk.js',
    'serve',
    'examples/helpdesk',
    '--pglite',
    db,
    '--port',
    String(port),
  ],
  { env, stdio: ['ignore', 'ignore', 'inherit'] },
);
const step = (name) => console.log(`second-step: ${name}`);
const errors = [];
const watch = (page) => {
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
};
async function look(page, name) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => (globalThis.document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    const wide = await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth >
        globalThis.document.documentElement.clientWidth,
    );
    assert(!wide, `${name} scrolls sideways`);
    await page.screenshot({ path: `${out}/${name}-${theme}.png` });
    await page.evaluate(axeSource);
    const bad = await page.evaluate(async () =>
      (await globalThis.axe.run()).violations
        .filter((v) => ['serious', 'critical'].includes(v.impact))
        .map((v) => `${v.id}: ${v.nodes[0].html}`),
    );
    assert(!bad.length, `${name} ${theme}: ${bad.join('; ')}`);
  }
  await page.evaluate(() => (globalThis.document.documentElement.dataset.theme = 'light'));
}
const secretOn = async (page) => (await page.locator('code').innerText()).replace(/\s/g, '');

let browser;
try {
  for (let i = 0; ; i++) {
    const up = await fetch(`${base}/`).then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    assert(i < 150, 'the server did not start');
    await new Promise((r) => setTimeout(r, 200));
  }
  browser = await chromium.launch();
  const desk = await browser.newContext({
    locale: 'en-US',
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
  });
  const olga = watch(await desk.newPage());

  step('an admin sets it up');
  await olga.goto(`${base}/`);
  await olga.getByLabel('Email').fill('olga@example.com');
  await olga.getByLabel('Password').fill(PASSWORD);
  await olga.keyboard.press('Enter');
  await olga.getByRole('link', { name: 'Olga Owner' }).click();
  await look(olga, 'account-off');
  await olga.getByRole('button', { name: 'Set it up' }).click();
  await olga.getByLabel('Your password').fill(PASSWORD);
  await olga.keyboard.press('Enter');
  await olga.getByRole('img', { name: 'QR picture for the authenticator app' }).waitFor();
  await look(olga, 'set-up');
  const secret = await secretOn(olga);
  await olga.getByLabel('Six digits the app shows').fill(await codeOf(secret));
  await olga.keyboard.press('Enter');
  await olga.getByRole('heading', { name: 'Your recovery codes' }).waitFor();
  // Used below where a code of the app would have to wait for the next half minute.
  const kept = (await olga.getByRole('listitem').allInnerTexts()).slice(-2);
  await look(olga, 'recovery-codes');
  await olga.getByRole('button', { name: 'I have kept them' }).click();
  await olga.getByText('10 recovery codes left').waitFor();
  await look(olga, 'account-on');

  step('and asks everybody for it');
  await olga.getByRole('link', { name: 'People' }).click();
  await olga.getByRole('button', { name: 'Second step: optional' }).click();
  await olga.getByRole('checkbox', { name: 'Everybody' }).click();
  await look(olga, 'policy');
  await olga.getByRole('button', { name: 'Save' }).click();
  await olga.getByRole('button', { name: 'Second step: Everybody' }).waitFor();

  step('a colleague on a phone can only set it up');
  const phone = await browser.newContext({
    locale: 'tr-TR',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const ayse = watch(await phone.newPage());
  const signIn = async () => {
    await ayse.goto(`${base}/`);
    await ayse.getByLabel('E-posta').fill('ayse@example.com');
    await ayse.getByLabel('Parola').fill(PASSWORD);
    await ayse.getByRole('button', { name: 'Giriş yap' }).click();
  };
  await signIn();
  await ayse.getByText('Kurumunuz girişte ikinci adım istiyor').waitFor();
  await look(ayse, 'phone-required');
  await ayse.getByLabel('Parolanız').fill(PASSWORD);
  await ayse.getByRole('button', { name: 'İleri' }).click();
  await ayse.getByRole('link', { name: 'Uygulamada aç' }).waitFor();
  await look(ayse, 'phone-set-up');
  const theirs = await secretOn(ayse);
  last = 0;
  await ayse.getByLabel('Uygulamanın gösterdiği altı rakam').fill(await codeOf(theirs));
  await ayse.getByRole('button', { name: 'Aç', exact: true }).click();
  const spare = await ayse.getByRole('listitem').first().innerText();
  await look(ayse, 'phone-recovery-codes');
  await ayse.getByRole('button', { name: 'Sakladım' }).click();
  await ayse.getByRole('heading', { level: 1 }).first().waitFor();

  step('the colleague signs in with a code, then with a recovery code');
  const out1 = async () => {
    await phone.clearCookies();
    await signIn();
    await ayse.getByLabel('Doğrulama uygulamanızdaki kod').waitFor();
  };
  await out1();
  await ayse.getByLabel('Doğrulama uygulamanızdaki kod').fill('000000');
  await ayse.keyboard.press('Enter');
  await ayse.getByText('Bu kod çalışmıyor').waitFor();
  await look(ayse, 'phone-code');
  await ayse.getByLabel('Doğrulama uygulamanızdaki kod').fill(await codeOf(theirs));
  await ayse.keyboard.press('Enter');
  await ayse.getByRole('button', { name: 'Menü' }).waitFor();
  await out1();
  await ayse.getByLabel('Doğrulama uygulamanızdaki kod').fill(spare);
  await ayse.keyboard.press('Enter');
  await ayse.getByRole('button', { name: 'Menü' }).click();
  await ayse.getByRole('link', { name: 'Ayşe Demir' }).click();
  await ayse.getByText('9 kurtarma kodu kaldı').waitFor();
  await look(ayse, 'phone-account');

  step('the admin resets it: it has to be set up again');
  await olga.reload();
  await olga.getByText('second step', { exact: true }).nth(1).waitFor();
  await look(olga, 'people');
  await olga.getByRole('button', { name: 'More for Ayşe Demir' }).click();
  await olga.getByRole('menuitem', { name: 'Turn off second step' }).click();
  await olga.getByRole('dialog').getByRole('button', { name: 'Turn off second step' }).click();
  await olga.getByRole('dialog').waitFor({ state: 'detached' });
  await ayse.goto(`${base}/`);
  await ayse.getByText('Kurumunuz girişte ikinci adım istiyor').waitFor();

  step('a session ended in one browser ends in the other at once');
  const second = await browser.newContext({ locale: 'en-US' });
  const elsewhere = watch(await second.newPage());
  await elsewhere.goto(`${base}/`);
  await elsewhere.getByLabel('Email').fill('olga@example.com');
  await elsewhere.getByLabel('Password').fill(PASSWORD);
  await elsewhere.keyboard.press('Enter');
  await elsewhere.getByLabel('Code from your authenticator app').fill(await codeOf(secret));
  await elsewhere.keyboard.press('Enter');
  await elsewhere.getByRole('link', { name: 'My work' }).waitFor();
  await olga.getByRole('link', { name: 'Olga Owner' }).click();
  const open = olga.getByRole('region', { name: 'Where you are signed in' });
  await open.getByText('this browser').waitFor();
  await look(olga, 'account');
  await open.getByRole('button', { name: /^End Chrome/ }).click();
  await open.getByRole('button', { name: 'End all others' }).waitFor({ state: 'detached' });
  await elsewhere.getByRole('link', { name: 'People' }).click();
  await elsewhere.getByLabel('Password').waitFor();

  step('a new password');
  await olga.getByRole('button', { name: 'Change password' }).click();
  await olga.getByLabel('Your password').fill(PASSWORD);
  await olga.getByLabel('New password').fill(`${PASSWORD} two`);
  await look(olga, 'new-password');
  await olga.keyboard.press('Enter');
  await olga.getByText('The password was changed.').waitFor();

  step('what is stored about somebody');
  await olga.getByRole('link', { name: 'Personal data' }).click();
  await olga.getByText(/^Searched fields: Contact/).waitFor();
  await olga.getByLabel('Name, email address or phone').fill('ayse@');
  await olga.keyboard.press('Enter');
  await olga.getByText('Accounts: Ayşe Demir (ayse@example.com)').waitFor();
  await look(olga, 'personal');
  const saved = olga.waitForEvent('download');
  await olga.getByRole('button', { name: 'Take out the accounts' }).click();
  const file = JSON.parse(readFileSync(await (await saved).path(), 'utf8'));
  assert.deepEqual(
    file.accounts.map((a) => a.email),
    ['ayse@example.com'],
  );

  step('and erases it from a record');
  await olga.evaluate(async () => {
    const send = (url, body) =>
      globalThis.fetch(`/api/v1${url}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const { data } = await (await send('/customer', { name: 'Weber Ltd' })).json();
    const r = await send('/contact', {
      name: 'Jonas Weber',
      email: 'jonas@weber.test',
      customer: data.id,
    });
    if (!r.ok) throw new Error(await r.text());
  });
  await olga.getByLabel('Name, email address or phone').fill('jonas');
  await olga.keyboard.press('Enter');
  await olga.getByRole('checkbox', { name: 'Jonas Weber' }).click();
  await look(olga, 'personal-found');
  await olga.getByRole('button', { name: 'Erase 1' }).click();
  const ask = olga.getByRole('dialog');
  await ask.getByText('2 values in 1 record').waitFor();
  await ask.getByLabel('Type “jonas” to confirm').fill('jonas');
  await look(olga, 'personal-erase');
  await ask.getByRole('button', { name: 'Erase for good' }).click();
  await olga.getByText('Nothing found.').waitFor();

  step('and turns a keeping time on after seeing the list');
  const keeping = olga.getByRole('region', { name: 'Keeping times' });
  await keeping.getByText('Personal data is erased 2 years after').waitFor();
  await keeping.scrollIntoViewIfNeeded();
  await look(olga, 'keeping');
  await keeping.getByRole('button', { name: 'Turn on' }).click();
  await look(olga, 'keeping-ask');
  await olga.getByRole('dialog').getByRole('button', { name: 'Turn on' }).click();
  await keeping.getByRole('button', { name: 'Turn off' }).waitFor();

  step('an older session is asked before somebody gets in');
  await olga.goto(`${base}/admin/people`);
  await olga.getByRole('button', { name: 'Add person' }).click();
  const add = olga.getByRole('dialog', { name: 'Add person' });
  await add.getByLabel('Email').fill('new@example.com');
  await add.getByRole('checkbox').first().click();
  // As the server answers after ten minutes.
  await olga.route(
    '**/api/v1/_admin/people',
    (r) =>
      r.fulfill({
        status: 403,
        json: { errors: [{ target: 'session', code: 'AU018', message: 'confirm' }] },
      }),
    { times: 1 },
  );
  await add.locator('button[type=submit]').click();
  const sure = olga.getByRole('dialog', { name: 'Is it you?' });
  await sure.getByLabel('Your password').fill(`${PASSWORD} two`);
  await look(olga, 'confirm');
  await sure.getByLabel('Six digits, or a recovery code').fill(kept[0]);
  await olga.keyboard.press('Enter');
  await olga.getByLabel('password link').waitFor();
  assert.equal(await sure.count(), 0);

  step('takes everything out with the password and a code');
  await olga.goto(`${base}/admin/organisation`);
  const all = olga.getByRole('region', { name: 'Take everything out' });
  await all.getByRole('button', { name: 'Make the file' }).click();
  await all.getByText(/The file is ready/).waitFor({ timeout: 30_000 });
  await all.scrollIntoViewIfNeeded();
  await look(olga, 'take-out');
  await all.getByLabel('Your password').fill(`${PASSWORD} two`);
  await all.getByLabel('Six digits, or a recovery code').fill(kept[1]);
  const zip = olga.waitForEvent('download');
  await all.getByRole('button', { name: 'Download' }).click();
  assert.match((await zip).suggestedFilename(), /^helpdesk-\d{4}-\d\d-\d\d\.zip$/);
  assert.equal(
    readFileSync(await (await zip).path())
      .subarray(0, 2)
      .toString(),
    'PK',
  );
  assert.deepEqual(errors, []);
  step('ok');
} finally {
  await browser?.close();
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}
