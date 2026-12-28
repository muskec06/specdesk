// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Records as cards in a real browser (faz-32/02, nightly): `serve --demo` with sessions that have
 * seats. Bookings fill the bar, a picture is on its card, the table and the cards take turns, a
 * phone has the cards too. Axe and pictures in light and dark go to cards-out/. Needs
 * `pnpm -s build` and build:app first.
 * Usage: node scripts/ui-cards.mjs [port]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3721);
const base = `http://127.0.0.1:${port}`;
const out = 'cards-out';
mkdirSync(out, { recursive: true });
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const step = (name) => console.log(`cards: ${name}`);
const must = (cond, what) => {
  if (!cond) throw new Error(`cards: ${what}`);
};
const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', 'examples/training', '--demo', '--port', String(port)],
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
  const as = async (role) => {
    const r = await context.request.post(`${base}/api/v1/_demo/login`, { data: { role } });
    must(r.ok(), `demo sign-in ${r.status()}`);
  };
  const api = async (method, url, data) => {
    const r = await context.request.fetch(`${base}/api/v1${url}`, { method, data });
    return { status: r.status(), body: await r.json() };
  };
  const look = async (name, width = 1280) => {
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => (globalThis.document.documentElement.dataset.theme = t), theme);
      await page.waitForTimeout(250);
      const wide = await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth >
          globalThis.document.documentElement.clientWidth,
      );
      must(!wide, `${name} scrolls sideways at ${width}px`);
      await page.screenshot({ path: `${out}/${name}-${theme}.png` });
      await page.evaluate(axeSource);
      const bad = await page.evaluate(async () =>
        (await globalThis.axe.run()).violations
          .filter((v) => ['serious', 'critical'].includes(v.impact))
          .map((v) => `${v.id}: ${v.nodes[0].html}`),
      );
      must(!bad.length, `${name} ${theme}: ${bad.join('; ')}`);
    }
    await page.evaluate(() => (globalThis.document.documentElement.dataset.theme = 'light'));
  };

  step('bookings fill the sessions');
  await as('office');
  const sessions = (await api('GET', '/session?sort=starts_at&limit=6')).body.data;
  const [first, second] = sessions;
  const book = async (s, left) => {
    const now = (await api('GET', `/session/${s.id}`)).body.data;
    for (let i = now.left; i > left; i--) {
      const r = await api('POST', '/booking', { session: s.id, person: `Guest ${i}` });
      must(r.status === 201, `booking ${r.status}`);
    }
  };
  await book(first, 0);
  await book(second, 1);
  must(
    (await api('POST', '/booking', { session: first.id, person: 'Late' })).status === 422,
    'a booking too many was taken',
  );

  step('a picture on its card');
  const drawing = await context.newPage();
  await drawing.setContent(
    '<body style="margin:0;height:300px;background:linear-gradient(120deg,#0f766e,#fbbf24)">',
  );
  const photo = await drawing.screenshot({ clip: { x: 0, y: 0, width: 600, height: 300 } });
  await drawing.close();
  const sent = await context.request.post(
    `${base}/api/v1/session/${second.id}/files/photo?name=room.png`,
    { headers: { 'content-type': 'image/png' }, data: photo },
  );
  must(sent.ok(), `the picture: ${sent.status()}`);

  step('the list opens as cards');
  await page.goto(`${base}/session`);
  const cards = page.locator('[data-cards] > li');
  await cards.first().waitFor();
  await page.waitForLoadState('networkidle');
  const of = (s) => cards.filter({ hasText: s.title }).first();
  const bars = await page
    .getByRole('progressbar')
    .evaluateAll((all) => all.map((x) => Number(x.getAttribute('aria-valuenow'))));
  must(bars[0] === 100, `the full session is at ${bars[0]}%`);
  must(
    await page.locator('[data-cards] img').evaluate((x) => x.complete && x.naturalWidth > 0),
    'the picture is not shown',
  );
  await look('cards');

  step('a choice above the list narrows the cards');
  await page.getByRole('searchbox').fill(first.title);
  await page.waitForURL(/q=/);
  await of(first).waitFor();
  await page.goto(`${base}/session`);
  await cards.first().waitFor();

  step('a table and back');
  await page.getByRole('button', { name: 'As a table' }).click();
  await page.getByRole('table').waitFor();
  await page.reload();
  await page.getByRole('table').waitFor();
  await look('table');
  await page.getByRole('button', { name: 'As cards' }).click();
  await cards.first().waitFor();

  step('a phone has the cards too');
  await page.setViewportSize({ width: 390, height: 900 });
  await page.reload();
  await cards.first().waitFor();
  await page.waitForLoadState('networkidle');
  await look('phone', 390);
  await cards.first().getByRole('link').click();
  await page.waitForURL(new RegExp(`/session/${first.id}$`));
  must(!problems.length, `errors on the page: ${problems.join('; ')}`);
  step('ok');
} finally {
  await browser?.close();
  server.kill();
}
