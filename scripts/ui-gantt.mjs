// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A time line in a real browser (faz-22/05, nightly CI): a bar moves and stretches with the
 * mouse, the keyboard and a finger and the record has the new dates, the line follows a bar past
 * its edge, a refused move goes back, and 500 bars scroll without a stall. Pictures go to smoke-out/. Needs `pnpm -s build` and the UI
 * build (build:app) first.
 * Usage: node scripts/ui-gantt.mjs [port]
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { URL } from 'node:url';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3153);
const base = `http://127.0.0.1:${port}`;
const out = 'smoke-out';
const app = 'examples/purchasing';
const tmp = mkdtempSync(join(tmpdir(), 'specdesk-gantt-'));
const db = join(tmp, 'db');
const env = { ...process.env, SPECDESK_PASSWORD: 'gantt-password' };
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args, '--pglite', db], {
    env,
    encoding: 'utf8',
  }).trim();
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

mkdirSync(out, { recursive: true });
cli('db', 'apply', app);
const tenant = cli('admin', 'create-tenant', 'Workshop').split(' ')[1];
cli('admin', 'create-user', 'bea@example.com', '--name', 'Bea Buyer');
cli('admin', 'add-member', tenant, 'bea@example.com', 'buyer,approver');
const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', app, '--pglite', db, '--port', String(port)],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);

const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
let browser;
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
  const context = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/`);
  await page.locator('input[type=email]').fill('bea@example.com');
  await page.locator('input[type=password]').fill('gantt-password');
  await page.locator('button[type=submit]').click();
  await page.locator('aside, nav').first().waitFor();

  // Through the API as the signed-in user.
  const call = (method, path, body) =>
    page.evaluate(
      async ([m, p, b]) => {
        const r = await globalThis.fetch(`/api/v1${p}`, {
          method: m,
          headers: { 'content-type': 'application/json' },
          ...(b ? { body: JSON.stringify(b) } : {}),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(JSON.stringify(j));
        return j.data;
      },
      [method, path, body],
    );
  const item = await call('POST', '/item', { item_code: 'B-1', item_name: 'Bearing' });
  const suppliers = [];
  for (const name of ['Akdeniz Tools', 'Borealis Steel', 'Cedar Electric'])
    suppliers.push(await call('POST', '/supplier', { supplier_name: name }));
  const order = (i, from, to) =>
    call('POST', '/purchase_order', {
      supplier: suppliers[i % 3].id,
      order_date: day(from),
      delivery_date: day(to),
      lines: [{ item: item.id, qty: 1, price: 10 }],
    });
  const one = await order(0, -3, 11);
  for (let i = 1; i < 9; i++) await order(i, (i * 5) % 17, 12 + ((i * 9) % 40));
  const dates = async () => {
    const d = await call('GET', `/purchase_order/${one.id}`);
    return [d.order_date, d.delivery_date];
  };
  const until = async (want) => {
    for (let i = 0; i < 50; i++) {
      if (JSON.stringify(await dates()) === JSON.stringify(want)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.deepEqual(await dates(), want);
  };

  await page.goto(`${base}/purchase_order/views/deliveries`);
  const bar = page.locator(`[data-bar="${one.id}"]`);
  await bar.waitFor();
  await page.screenshot({ path: `${out}/gantt.png` });
  await page.evaluate(axe);
  const bad = await page.evaluate(async () =>
    (await globalThis.axe.run()).violations
      .filter((v) => ['serious', 'critical'].includes(v.impact))
      .map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 200)}`),
  );
  assert.deepEqual(bad, []);

  /** Draws from a point of the bar over `days` of the week scale (10 px a day). */
  const draw = async (x, days) => {
    const b = await bar.boundingBox();
    const y = b.y + b.height / 2;
    const from = b.x + (x < 0 ? b.width + x : x);
    await page.mouse.move(from, y);
    await page.mouse.down();
    await page.mouse.move(from + days * 5, y, { steps: 4 });
    await page.mouse.move(from + days * 10, y, { steps: 4 });
    await page.mouse.up();
  };
  const settled = () => page.locator(`[data-bar="${one.id}"]:not(.opacity-60)`).waitFor();
  await draw(40, 4);
  await until([day(1), day(15)]);
  assert.equal(new URL(page.url()).pathname, '/purchase_order/views/deliveries');
  await page.waitForTimeout(400);
  await settled();
  await draw(-3, 6);
  await until([day(1), day(21)]);
  await page.waitForTimeout(400);
  await settled();
  await draw(3, 2);
  await until([day(3), day(21)]);
  await page.waitForTimeout(400);
  // The keyboard: a day back, the end two days on.
  await bar.focus();
  for (const k of ['Space', 'ArrowLeft', 'Shift+ArrowRight', 'Shift+ArrowRight', 'Space'])
    await page.keyboard.press(k);
  await until([day(2), day(22)]);
  await page.waitForTimeout(400);
  // Somebody else saved meanwhile and the screen does not know: refused, and the bar goes back.
  await page.route('**/_live*', (r) => r.abort());
  const was = await bar.getAttribute('aria-label');
  await page.route(`**/purchase_order/${one.id}`, (r) =>
    r.request().method() === 'PATCH'
      ? r.continue({
          postData: r
            .request()
            .postData()
            .replace(/"version":\d+/, '"version":1'),
        })
      : r.continue(),
  );
  await draw(40, 5);
  await page.getByRole('alert').getByText('Somebody changed this meanwhile').waitFor();
  await until([day(2), day(22)]);
  assert.equal(await bar.getAttribute('aria-label'), was);
  await page.unroute(`**/purchase_order/${one.id}`);

  // The end drawn to the edge pulls the line along, past what was on the screen.
  const box = page.locator('[data-gantt]');
  const scrolled = () => box.evaluate((e) => e.scrollLeft);
  await page.waitForTimeout(400);
  const edge = await box.boundingBox();
  const b = await bar.boundingBox();
  const before = await scrolled();
  await page.mouse.move(b.x + b.width - 3, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width - 10, b.y + b.height / 2, { steps: 5 });
  await page.waitForTimeout(500);
  await page.mouse.move(edge.x + edge.width - 100, b.y + b.height / 2);
  const went = (await scrolled()) - before;
  assert.ok(went > 50, `the line went only ${went} px`);
  const days = Math.round((edge.x + edge.width - 100 - (b.x + b.width - 3) + went) / 10);
  await page.mouse.up();
  await until([day(2), day(22 + days)]);

  // A tablet: a finger that stays takes the bar, one that moves scrolls the line.
  const tablet = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    hasTouch: true,
    isMobile: true,
    storageState: await context.storageState(),
  });
  const pad = await tablet.newPage();
  pad.on('pageerror', (e) => errors.push(e.message));
  await pad.goto(`${base}/purchase_order/views/deliveries`);
  const touched = pad.locator(`[data-bar="${one.id}"]`);
  await touched.waitFor();
  await pad.screenshot({ path: `${out}/gantt-tablet.png` });
  const cdp = await tablet.newCDPSession(pad);
  const swipe = async (dx, wait) => {
    const t = await touched.boundingBox();
    const [x, y] = [t.x + 60, t.y + t.height / 2];
    const send = (type, at) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: at === undefined ? [] : [{ x: at, y }],
      });
    await send('touchStart', x);
    await pad.waitForTimeout(wait);
    for (let i = 1; i <= 6; i++) {
      await send('touchMove', x + (dx * i) / 6);
      await pad.waitForTimeout(30);
    }
    await send('touchEnd');
  };
  const line = () => pad.locator('[data-gantt]').evaluate((e) => e.scrollLeft);
  const lay = await line();
  await swipe(50, 600);
  await until([day(7), day(27 + days)]);
  assert.equal(await line(), lay, 'the line scrolled under the bar');
  assert.equal(new URL(pad.url()).pathname, '/purchase_order/views/deliveries');
  await pad.waitForTimeout(500);
  await swipe(-120, 0);
  await pad.waitForTimeout(500);
  assert.ok((await line()) > lay, 'a quick finger does not scroll');
  assert.deepEqual(await dates(), [day(7), day(27 + days)]);
  await tablet.close();

  // 500 bars.
  const rows = Array.from({ length: 491 }, (_, i) => i);
  for (let i = 0; i < rows.length; i += 50)
    await Promise.all(
      rows.slice(i, i + 50).map((n) => order(n, -20 + (n % 60), -15 + (n % 60) + (n % 25))),
    );
  await page.goto(`${base}/purchase_order/views/deliveries`);
  await page.locator('[data-bar]').first().waitFor();
  assert.equal(await page.locator('[data-bar]').count(), 500);
  const frames = await page.evaluate(
    () =>
      new Promise((done) => {
        const box = globalThis.document.querySelector('[data-gantt]');
        const all = [];
        let last = globalThis.performance.now();
        const step = (now) => {
          all.push(now - last);
          last = now;
          box.scrollTop += 120;
          box.scrollLeft += all.length % 40 < 20 ? 25 : -25;
          if (all.length < 150) globalThis.requestAnimationFrame(step);
          else done(all.slice(2).sort((a, b) => a - b));
        };
        globalThis.requestAnimationFrame(step);
      }),
  );
  const [mid, worst] = [frames[Math.floor(frames.length / 2)], frames.at(-1)];
  console.log(`500 bars: a frame takes ${mid.toFixed(0)} ms, the longest ${worst.toFixed(0)} ms`);
  assert.ok(mid < 50 && worst < 250, 'scrolling stalls');
  await page.screenshot({ path: `${out}/gantt-500.png` });
  for (const scale of ['day', 'month']) {
    await page.goto(`${base}/purchase_order/views/deliveries?_scale=${scale}`);
    await page.locator('[data-bar]').first().waitFor();
    await page.screenshot({ path: `${out}/gantt-${scale}.png` });
  }
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${base}/purchase_order/views/deliveries`);
  await page.getByRole('link', { name: /PO-/ }).first().waitFor();
  assert.equal(await page.locator('[data-bar]').count(), 0);
  await page.screenshot({ path: `${out}/gantt-phone.png` });
  assert.deepEqual(errors, []);
  console.log('gantt: ok');
} finally {
  await browser?.close();
  server.kill();
  await new Promise((r) => server.once('exit', r));
  rmSync(tmp, { recursive: true, force: true });
}
