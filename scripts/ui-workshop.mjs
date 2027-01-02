// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * examples/workshop as a demo in a real browser (faz-33/05, nightly): its values move by
 * themselves, the app's own component follows them like the blocks beside it, also after a filter,
 * and its state is a word. Axe and pictures in light and dark, wide and on a phone go to
 * workshop-out/. Needs `pnpm -s build` and build:app first.
 * Usage: node scripts/ui-workshop.mjs [port]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3743);
const base = `http://127.0.0.1:${port}`;
const out = 'workshop-out';
mkdirSync(out, { recursive: true });
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const step = (name) => console.log(`workshop: ${name}`);
const must = (cond, what) => {
  if (!cond) throw new Error(`workshop: ${what}`);
};
const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', 'examples/workshop', '--demo', '--port', String(port)],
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
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  const look = async (name, width) => {
    await page.setViewportSize({ width, height: 900 });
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
  const until = async (what, check, ms = 10_000) => {
    const from = Date.now();
    while (!(await check())) {
      must(Date.now() - from < ms, `${what}: ${problems.join('; ')}`);
      await page.waitForTimeout(100);
    }
  };

  step('its values move');
  const r = await context.request.post(`${base}/api/v1/_demo/login`, { data: { role: 'chief' } });
  must(r.ok(), `demo sign-in ${r.status()}`);
  await page.goto(`${base}/p/home`);
  const tiles = page.locator('[data-component="machine_wall"] li');
  const tile = (name) => tiles.filter({ has: page.getByText(name, { exact: true }) });
  await until('twelve machines', async () => (await tiles.count()) === 12);
  const box = JSON.stringify(await tile('Mill 2').boundingBox());
  const seen = new Set();
  for (let i = 0; i < 80; i++) {
    seen.add(await tile('Lathe 1').innerText());
    await page.waitForTimeout(100);
  }
  // A new value comes every two seconds.
  must(seen.size >= 3 && seen.size <= 6, `${seen.size} drawings in 8 seconds`);
  must(
    [...seen].every((t) => /rpm/.test(t) && /°C/.test(t) && /Runs/.test(t)),
    [...seen][0],
  );
  must((await tile('Mill 1').innerText()).includes('Stands still'), 'a machine that stands still');
  must((await tile('Mill 1').innerText()).includes('0 rpm'), 'it says 0');
  must(JSON.stringify(await tile('Mill 2').boundingBox()) === box, 'a tile moved');
  await look('home', 1280);
  await look('home-phone', 390);
  await page.setViewportSize({ width: 1280, height: 900 });

  step('a tile opens its machine, and the way back works');
  await page.evaluate(() => (globalThis.stayed = true));
  const opened = page.getByRole('heading', { name: 'Lathe 1' }).first();
  await tile('Lathe 1').click({ position: { x: 20, y: 70 } });
  await page.waitForURL(/\/machine\/[^/]+$/);
  await opened.waitFor();
  await page.goBack();
  await tile('Lathe 1').getByRole('link').focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(/\/machine\/[^/]+$/);
  await opened.waitFor();
  must(await page.evaluate(() => globalThis.stayed === true), 'the page was loaded anew');

  step('its alerts are silenced on its page');
  await page.getByText('Alerts of live values: you are told').waitFor();
  await page.getByRole('button', { name: 'Silence: Alerts of live values' }).click();
  await page.getByRole('menuitem', { name: '4 hours' }).click();
  await page.getByText(/^Alerts of live values: Silenced by .+ until /).waitFor();
  await page.reload();
  await page.getByText(/^Alerts of live values: Silenced by .+ until /).waitFor();
  await look('machine', 1280);
  await look('machine-phone', 390);
  await page.setViewportSize({ width: 1280, height: 900 });

  step('a filter narrows the component too');
  await page.goto(`${base}/p/home?hall=south`);
  await until('only the south', async () => {
    const all = await tiles.allInnerTexts();
    return all.length > 0 && all.length < 12 && all.every((x) => x.includes('South'));
  });
  await until('with values', async () => /rpm/.test(await tiles.first().innerText()));

  step('a component runs the steps of a record (D-417)');
  const repairs = page.locator('[data-component="repairs"] li');
  await page.goto(`${base}/p/home`);
  const start = repairs.getByRole('button', { name: /^Start the repair: / }).first();
  const fault = (await start.getAttribute('aria-label')).replace('Start the repair: ', '');
  const mine = repairs.filter({ hasText: fault });
  await mine.scrollIntoViewIfNeeded();
  await start.click();
  const finish = mine.getByRole('button', { name: /^Repaired: / });
  await finish.waitFor();
  await look('repairs', 1280);
  await look('repairs-phone', 390);
  await page.setViewportSize({ width: 1280, height: 900 });
  await finish.click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await look('repairs-asked', 1280);
  await dialog.getByRole('button', { name: 'Repaired' }).click();
  await until('the fault is gone here and in the list beside it', async () => {
    return !(await page.locator('main').innerText()).includes(fault);
  });

  step('a page that is code has the whole window (D-418)');
  const asked = [];
  const note = (q) => asked.push(q.url());
  page.on('request', note);
  await page.goto(`${base}/p/home`);
  await tiles.first().waitFor();
  const part = (u) => /\/_app-components\/parts\/heat_lines-.*\.js$/.test(u);
  must(!asked.some(part), 'its code came with the start');
  await page.getByRole('link', { name: 'Temperatures' }).click();
  const plots = page.locator('[data-component="heat_lines"] canvas');
  await until('a plot for every machine', async () => (await plots.count()) === 12);
  must(asked.some(part), 'its code came from elsewhere');
  page.off('request', note);
  must(!(await page.locator('aside').isVisible()), 'the menu is there');
  await page.waitForTimeout(7000);
  await look('heat', 1280);
  await look('heat-phone', 390);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(300);
  const fits = await page
    .locator('[data-component="heat_lines"] ul')
    .evaluate((x) => x.scrollHeight <= x.clientHeight + 1);
  must(fits, 'a screen on the wall scrolls');
  await page.screenshot({ path: `${out}/heat-wall.png` });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: 'Show the menu' }).click();
  await page.locator('aside').waitFor();
  await look('heat-menu', 1280);

  step('the plan of a hall: a machine opens its work, by keyboard (48/01c)');
  await page.goto(`${base}/p/hall`);
  const machine = (name) => page.getByRole('button', { name: new RegExp(`^${name}\\b`) });
  await until('every machine', async () => (await page.locator('[data-machine]').count()) === 12);
  const was = await machine('Lathe 2').innerText();
  await until('values that move', async () => (await machine('Lathe 2').innerText()) !== was);
  await look('hall', 1280);
  await machine('Lathe 2').focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('region', { name: 'Lathe 2', exact: true });
  await panel.getByLabel('What is wrong').fill('Chips in the way');
  await page.keyboard.press('Enter');
  const order = panel.getByRole('listitem').filter({ hasText: 'Chips in the way' });
  await order.getByRole('button', { name: 'Start the repair' }).click();
  await order.getByText('In repair').waitFor();
  await look('hall-panel', 1280);
  await look('hall-panel-phone', 390);
  await panel.getByRole('heading', { name: 'Lathe 2' }).focus();
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
  must(
    await machine('Lathe 2').evaluate((x) => x === globalThis.document.activeElement),
    'the focus is lost when the panel closes',
  );
  await look('hall-phone', 390);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(300);
  const whole = await page
    .locator('[data-component="hall_plan"] [data-machine]')
    .evaluateAll((all) => all.every((x) => x.getBoundingClientRect().bottom <= 1080));
  must(whole, 'the halls do not fit on a wall');
  await page.screenshot({ path: `${out}/hall-wall.png` });
  await page.setViewportSize({ width: 1280, height: 900 });

  step('a page asks one route of the app and calls another (48/02b)');
  await page.goto(`${base}/p/round?hall=south`);
  const roundRows = page.locator('[data-component="hall_round"] tbody tr');
  await until('the worst faults', async () => (await roundRows.count()) > 0);
  const before = await roundRows.count();
  await look('round', 1280);
  await look('round-phone', 390);
  await page.setViewportSize({ width: 1280, height: 900 });
  const round = page.getByRole('form', { name: 'One task for every machine of a hall' });
  await round.getByRole('button', { name: 'Write the tasks' }).click();
  await until('a refusal at its value', () =>
    round.getByLabel('What to do').evaluate((x) => x.getAttribute('aria-invalid') === 'true'),
  );
  await look('round-refused', 1280);
  // The browser writes every refusal to the console.
  problems.splice(0, Infinity, ...problems.filter((p) => !p.includes('422')));
  await round.getByLabel('Hall').selectOption('south');
  await round.getByLabel('What to do').fill('Check the guard');
  await page.keyboard.press('Enter');
  await round.getByText(/^\d+ written, 0 had it already\.$/).waitFor();
  await until('more to repair', async () => (await roundRows.count()) > before);
  await until(
    'the list beside it',
    async () => (await page.getByText('Check the guard').count()) > 0,
  );

  step('without the stream it asks');
  await context.route('**/_live*', (x) => x.abort());
  await page.goto(`${base}/p/home`);
  await until('first values', async () => /\d rpm/.test(await tile('Lathe 1').innerText()));
  const first = await tile('Lathe 1').innerText();
  await until('later ones', async () => (await tile('Lathe 1').innerText()) !== first, 15_000);
  // Aborted streams are written to the console by the browser.
  const real = problems.filter((p) => !p.includes('ERR_FAILED'));
  must(!real.length, real.join('; '));
  step('a fault shows the picture of its machine');
  await context.unroute('**/_live*');
  const machines = await (await context.request.get(`${base}/api/v1/machine?limit=100`)).json();
  const lathe = machines.data.find((m) => m.name === 'Lathe 1');
  const drawing = await context.newPage();
  await drawing.setContent(
    '<body style="margin:0;height:300px;background:linear-gradient(120deg,#334155,#38bdf8)">',
  );
  const photo = await drawing.screenshot({ clip: { x: 0, y: 0, width: 600, height: 300 } });
  await drawing.close();
  const sent = await context.request.post(
    `${base}/api/v1/machine/${lathe.id}/files/photo?name=lathe.png`,
    { headers: { 'content-type': 'image/png' }, data: photo },
  );
  must(sent.ok(), `the picture: ${sent.status()}`);
  const made = await context.request.post(`${base}/api/v1/fault`, {
    data: { title: 'Chuck is loose', machine: lathe.id, weight: 'slow' },
  });
  must(made.ok(), `the fault: ${made.status()}`);
  const card = page.locator('[data-cards] > li').filter({ hasText: 'Chuck is loose' });
  for (const [name, width] of [
    ['faults', 1280],
    ['faults-phone', 390],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}/fault?q=Chuck`);
    await card.waitFor();
    await until('the picture', () =>
      card.locator('img').evaluate((x) => x.complete && x.naturalWidth > 0),
    );
    await look(name, width);
  }
  step('done');
} finally {
  await browser?.close();
  server.kill();
}
