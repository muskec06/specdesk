// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A public form in a real browser (faz-21/04b, nightly): `serve --demo` with the helpdesk. A
 * visitor without an account sends a ticket with a file by keyboard and mouse, an agent finds it;
 * axe and pictures in light and dark at desktop and phone width go to form-out/.
 * Needs `pnpm -s build` and build:app first. Usage: node scripts/ui-form.mjs [port]
 */
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3600);
const base = `http://127.0.0.1:${port}`;
const out = 'form-out';
mkdirSync(out, { recursive: true });
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const step = (name) => console.log(`form: ${name}`);
const must = (cond, what) => {
  if (!cond) throw new Error(`form: ${what}`);
};
const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', 'examples/helpdesk', '--demo', '--port', String(port)],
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
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  const asked = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  await page.goto(`${base}/f/contact`);
  await page.getByRole('heading', { name: 'Contact support' }).waitFor();
  must(!asked.some((p) => /_auth|_spec|_live/.test(p)), `the page asked for ${asked.join(' ')}`);

  const look = async (name) => {
    for (const theme of ['light', 'dark'])
      for (const [size, width] of [
        ['desktop', 1280],
        ['phone', 390],
      ]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate((t) => (globalThis.document.documentElement.dataset.theme = t), theme);
        await page.waitForTimeout(250);
        const wide = await page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth >
            globalThis.document.documentElement.clientWidth,
        );
        must(!wide, `${name} scrolls sideways at ${width}px`);
        await page.screenshot({ path: `${out}/${name}-${theme}-${size}.png` });
        await page.evaluate(axeSource);
        const bad = await page.evaluate(async () =>
          (await globalThis.axe.run()).violations
            .filter((v) => ['serious', 'critical'].includes(v.impact))
            .map((v) => `${v.id}: ${v.nodes[0].html}`),
        );
        must(!bad.length, `${name} ${theme} ${size}: ${bad.join('; ')}`);
      }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => (globalThis.document.documentElement.dataset.theme = 'light'));
  };
  await look('empty');

  step('missing values are marked and the first one gets the focus');
  await page.getByLabel('Subject').focus();
  const seen = [];
  for (let i = 0; i < 6; i++) {
    seen.push(
      await page.evaluate(
        () => globalThis.document.activeElement?.id || globalThis.document.activeElement?.name,
      ),
    );
    await page.keyboard.press('Tab');
  }
  must(!seen.includes('_website'), 'the hidden field can be reached with Tab');
  must(seen[1] === 'f-description', `Tab went ${seen.join(' ')}`);
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByText('Please check the marked fields.').waitFor();
  await page.waitForFunction(() => globalThis.document.activeElement?.id === 'f-subject');
  await look('missing');

  step('a wrong email is told by the server');
  const subject = `Screen stays black ${Date.now()}`;
  await page.getByLabel('Subject').fill(subject);
  await page.getByLabel('Description').fill('It happens after the update.');
  await page.getByLabel("Sender's email").fill('me@');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByText('This does not look right.').waitFor();

  step('a ticket with a file');
  await page.getByLabel("Sender's email").fill('visitor@else.example');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );
  await page
    .getByTestId('file-attachments')
    .setInputFiles([{ name: 'black.png', mimeType: 'image/png', buffer: png }]);
  await page.getByText('black.png').waitFor();
  await look('filled');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByText('Your message has reached the helpdesk').waitFor();
  await look('sent');

  step('an agent finds it');
  const login = await context.request.post(`${base}/api/v1/_demo/login`, {
    data: { role: 'agent' },
  });
  must(login.ok(), `demo sign-in ${login.status()}`);
  await page.goto(`${base}/ticket?q=${encodeURIComponent(subject)}`);
  await page.getByText(subject).first().click();
  await page.getByText('visitor@else.example').or(page.locator('#f-from_email')).first().waitFor();
  await page.getByText('black.png').first().waitFor();
  await page.screenshot({ path: `${out}/ticket.png` });

  step('and the form in the command palette');
  await page.goto(`${base}/`);
  await page.getByRole('navigation', { name: 'Main navigation' }).waitFor();
  await page.keyboard.press('Control+k');
  await page.getByText('Public form: Contact support').click();
  await page.getByRole('heading', { name: 'Contact support' }).waitFor();
  must(!problems.length, `errors on the page: ${problems.join('; ')}`);
  step('ok');
} finally {
  await browser?.close();
  server.kill();
}
