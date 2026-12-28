// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Correcting a closed record in a real browser (faz-23/05, nightly): `serve --demo` with purchasing.
 * An order is approved, corrected and approved again; two people correct one at the same time; the
 * tiles count it once. Axe and pictures in light and dark at desktop and phone width go to
 * amend-out/. Needs `pnpm -s build` and build:app first. Usage: node scripts/ui-amend.mjs [port]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { inflateSync } from 'node:zlib';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3700);
const base = `http://127.0.0.1:${port}`;
const out = 'amend-out';
/** Text along the diagonal of a page, in the file Chromium prints. */
const TURNED = /1\.8\d+ -2\.5\d+ 2\.5\d+ 1\.8\d+ \S+ \S+ cm/;
mkdirSync(out, { recursive: true });
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const step = (name) => console.log(`amend: ${name}`);
const must = (cond, what) => {
  if (!cond) throw new Error(`amend: ${what}`);
};
const server = spawn(
  'node',
  [
    'packages/cli/bin/specdesk.js',
    'serve',
    'examples/purchasing',
    '--demo',
    '--port',
    String(port),
  ],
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
  const run = async (id, name) => {
    const { version } = (await api('GET', `/purchase_order/${id}`)).body.data;
    const r = await api('POST', `/purchase_order/${id}/_transition/${name}`, { version });
    must(r.status === 200, `${name}: ${JSON.stringify(r.body)}`);
  };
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

  await as('buyer');
  const [supplier] = (await api('GET', '/supplier?active=true&limit=1')).body.data;
  const [item] = (await api('GET', '/item?limit=1')).body.data;
  const made = await api('POST', '/purchase_order', {
    supplier: supplier.id,
    lines: [{ item: item.id, qty: '2', price: '10' }],
  });
  must(made.status === 201, JSON.stringify(made.body));
  const old = made.body.data;

  step('its print says DRAFT, turned, on every sheet of paper');
  const long = await api('POST', '/purchase_order', {
    supplier: supplier.id,
    lines: Array.from({ length: 70 }, () => ({ item: item.id, qty: '1', price: '1' })),
  });
  const marks = async (id) => {
    await page.goto(`${base}/purchase_order/${id}/print/order_print`);
    await page.getByRole('heading', { level: 1 }).waitFor();
    const pdf = await page.pdf({ path: `${out}/draft.pdf`, preferCSSPageSize: true });
    let turned = 0;
    for (let at = 0; (at = pdf.indexOf('stream\n', at)) >= 0; at += 7) {
      if (pdf.subarray(at - 3, at).toString() === 'end') continue;
      try {
        const text = inflateSync(pdf.subarray(at + 7)).toString('latin1');
        if (TURNED.test(text)) turned++;
      } catch {
        // Not a page.
      }
    }
    return { turned, pages: pdf.toString('latin1').match(/\/Type \/Page\b/g).length };
  };
  const paper = await marks(long.body.data.id);
  must(paper.pages > 2 && paper.turned === paper.pages, `DRAFT: ${JSON.stringify(paper)}`);

  step('an order is approved');
  const total = async () =>
    (await api('GET', '/purchase_order/_aggregate?sum=grand_total&status[ne]=cancelled')).body
      .data[0].values[0];
  await run(old.id, 'submit');
  await as('approver');
  await run(old.id, 'approve');
  await as('buyer');
  must((await marks(old.id)).turned === 0, 'an approved order says DRAFT');
  const before = Number(await total());

  step('the buyer corrects it');
  await page.goto(`${base}/purchase_order/${old.id}`);
  await page.getByRole('button', { name: 'Correct' }).click();
  await page.getByRole('dialog', { name: `Correct ${old.record_name}?` }).waitFor();
  await look('dialog');
  await page.getByRole('button', { name: 'Make the corrected record' }).click();
  await page.getByRole('heading', { name: `${old.record_name}-1` }).waitFor();
  const next = page.url().split('/').pop();
  await page.getByLabel('Unit price').first().fill('8');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByText('Saved', { exact: true }).waitFor();
  await look('corrected');
  must(Number(await total()) === before - 4.8, `the sum is ${await total()}, was ${before}`);

  step('and it is approved again');
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await page.getByRole('button', { name: 'Cancel' }).waitFor();
  await as('approver');
  await run(next, 'approve');
  await as('buyer');

  step('the old one says so and stays as it was');
  await page.goto(`${base}/purchase_order/${old.id}`);
  await page.getByRole('link', { name: `${old.record_name}-1` }).waitFor();
  must((await page.getByRole('button', { name: 'Correct' }).count()) === 0, 'it can be corrected');
  await look('replaced');
  const late = await api('PATCH', `/purchase_order/${old.id}`, { notes: 'x', version: 99 });
  must(late.status === 409, `a change of the replaced order: ${late.status}`);
  await page.goto(`${base}/purchase_order`);
  await page.getByText('Replaced').first().waitFor();
  await look('list');

  step('two people at once get one corrected order');
  const { version } = (await api('GET', `/purchase_order/${next}`)).body.data;
  const both = await Promise.all(
    [1, 2].map(() => api('POST', `/purchase_order/${next}/_amend`, { version })),
  );
  must(
    both
      .map((r) => r.status)
      .sort()
      .join() === '201,409',
    `the two answers: ${both.map((r) => JSON.stringify(r.body)).join(' ')}`,
  );
  const again = await api('GET', `/purchase_order?amends=${next}`);
  must(again.body.data.length === 1, `${again.body.data.length} corrected orders`);
  must(again.body.data[0].record_name === `${old.record_name}-2`, again.body.data[0].record_name);
  must(!problems.length, `errors on the page: ${problems.join('; ')}`);
  step('ok');
} finally {
  await browser?.close();
  server.kill();
}
