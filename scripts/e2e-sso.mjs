// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Browser part of the real-services e2e (faz-14/04a): signs in through the login page's
 * "Sign in with Keycloak" button and Keycloak's own form, then waits for the app shell.
 * The browser maps the host name keycloak to 127.0.0.1, so it reaches Keycloak at the same
 * issuer URL as the server inside compose. Fails on a page error or a CSP violation.
 * Usage: node scripts/e2e-sso.mjs <base-url> <username> <password>
 */
import { chromium } from 'playwright';

const [base, username, password] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP keycloak 127.0.0.1'] });
const errors = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => /Content.Security.Policy/i.test(m.text()) && errors.push(m.text()));
  await page.goto(`${base}/`);
  await page.getByRole('link', { name: 'Sign in with Keycloak' }).click();
  await page.waitForURL(/keycloak:8180\/realms\/e2e\//);
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  await page.waitForURL((u) => u.href.startsWith(base) && !u.search.includes('sso_error'));
  await page.getByRole('navigation').first().waitFor();
  const me = await page.evaluate(async () => (await fetch('/api/v1/_auth/me')).json());
  if (me?.data?.user?.email !== 'kc@example.test')
    throw new Error(`signed in as ${JSON.stringify(me)}`);
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(`sso: signed in through Keycloak as ${me.data.user.email}`);
} finally {
  await browser.close();
}
