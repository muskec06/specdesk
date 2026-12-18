// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Browser part of the container check (faz-9/08c): sign in to a running specdesk (the compose
 * example), create a supplier through the form, find it in the list, open the dashboard and
 * the app's own components.
 * Screenshots go to e2e-out/. Usage: node scripts/e2e-ui.mjs <base-url> <email> <password>
 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const [base, email, password] = process.argv.slice(2);
if (!base || !email || !password)
  throw new Error('usage: e2e-ui.mjs <base-url> <email> <password>');
const out = 'e2e-out';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
try {
  await page.goto(`${base}/`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  const signIn = page.getByRole('button', { name: 'Sign in' });
  await signIn.click();
  // The sign-in card has a heading too: wait for the form to go, not for any heading.
  await signIn.waitFor({ state: 'detached' });
  await page.screenshot({ path: `${out}/1-home.png` });

  await page.goto(`${base}/supplier/new`);
  await page.getByLabel('Name', { exact: true }).fill('E2E Supplier');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.waitForURL(/\/supplier\/[0-9a-f-]{36}$/);
  await page.screenshot({ path: `${out}/2-saved.png` });

  await page.goto(`${base}/supplier`);
  await page.getByRole('cell', { name: 'E2E Supplier' }).waitFor();
  await page.goto(`${base}/p/overview`);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.screenshot({ path: `${out}/3-dashboard.png` });

  // An app component (faz-12/04c): the order_steps view, not its text form.
  await page.goto(`${base}/p/activity`);
  await page.locator('ol a[href*="status="]').first().waitFor();
  await page.screenshot({ path: `${out}/4-components.png` });
  console.log('e2e ui ok: sign in, create through the form, list, dashboard, app components');
} catch (e) {
  await page.screenshot({ path: `${out}/failed.png` });
  throw e;
} finally {
  await browser.close();
}
