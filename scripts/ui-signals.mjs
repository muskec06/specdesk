// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Values from outside on a page in a real browser (faz-33/04, nightly): a page with fifty of them
 * and one with bars and a line follow what is sent, turn pale when the source falls silent, and
 * come back. Axe and pictures in light and dark, wide and on a phone go to signals-out/. Needs
 * `pnpm -s build` and build:app first.
 * Usage: node scripts/ui-signals.mjs [port]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3741);
const base = `http://127.0.0.1:${port}`;
const out = 'signals-out';
mkdirSync(out, { recursive: true });
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const N = 50;
const name = (i) => `Press ${String(i).padStart(2, '0')}`;
const LIMITS = "marks: { danger: '>80', warning: '>70' }";
const dir = mkdtempSync(join(tmpdir(), 'specdesk-signals-'));
for (const d of ['objects', 'views']) mkdirSync(join(dir, d));
writeFileSync(
  join(dir, 'app.yaml'),
  `app: plant
label: Plant
roles: [chief, sensor]
signals:
  temperature: { type: decimal, unit: °C, of: machine, write: [sensor], every: 250ms, stale_after: 5s, alerts: [{ when: '>1000', to: chief }] }
  mode: { type: select, options: [running, stopped], of: machine, write: [sensor], stale_after: 5s }
  queue: { type: int, read: [chief], write: [sensor], every: 250ms, stale_after: 5s, alerts: [{ when: '>1000', to: chief }] }
`,
);
writeFileSync(
  join(dir, 'objects/machine.yaml'),
  `object: machine
title_field: name
fields: { name: { type: text, required: true }, hall: { type: select, options: [north, south] } }
permissions: { chief: all, sensor: [read] }
`,
);
writeFileSync(
  join(dir, 'views/_app.yaml'),
  `menu:
  - items: [page:now, page:many, machine]
pages:
  now:
    type: dashboard
    label: Plant now
    filters: { hall: { on: { machine: hall }, label: Hall } }
    blocks:
      - kpi: { signal: temperature, filter: name=${name(1)}, ${LIMITS} }
      - kpi: { signal: mode, filter: name=${name(2)} }
      - kpi: { signal: queue, key: counter }
      - kpi: { signal: queue, key: nowhere, label: Silent queue }
      - chart: { signal: temperature, chart: bar, filter: 'name[lte]=${name(12)}&name[gte]=Press', ${LIMITS} }
      - chart: { signal: temperature, chart: line, filter: name=${name(1)} }
      - chart: { signal: temperature, chart: hbar, filter: 'name[lte]=${name(12)}&name[gte]=Press', ${LIMITS} }
      - chart: { signal: queue, chart: hbar }
  many:
    type: dashboard
    label: Fifty
    blocks:
${Array.from({ length: N }, (_, i) => `      - kpi: { signal: temperature, filter: name=${name(i + 1)}, ${LIMITS} }`).join('\n')}
`,
);
const step = (name) => console.log(`signals: ${name}`);
const must = (cond, what) => {
  if (!cond) throw new Error(`signals: ${what}`);
};
const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', dir, '--demo', '--port', String(port)],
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

  step('machines and a source');
  await as('chief');
  // The demo takes 60 writes a minute from one address.
  const rows = Array.from({ length: N }, (_, i) => `${name(i + 1)},${i % 2 ? 'south' : 'north'}`);
  const made = await api('POST', '/machine/_import', { csv: ['name,hall', ...rows].join('\n') });
  must(made.status === 200, `import ${made.status} ${JSON.stringify(made.body)}`);
  const found = (await api('GET', '/machine?sort=name&limit=100')).body.data.filter((r) =>
    r.name.startsWith('Press '),
  );
  must(found.length === N, `${found.length} machines`);
  const ids = found.map((r) => r.id);
  const source = await browser.newContext();
  const signed = await source.request.post(`${base}/api/v1/_demo/login`, {
    data: { role: 'sensor' },
  });
  must(signed.ok(), 'the source signs in');
  let round = 0;
  const heat = (i) => Math.round((55 + i * 0.6 + 8 * Math.sin(round / 3 + i)) * 10) / 10;
  const send = async () => {
    round++;
    const values = [
      ...ids.map((key, i) => ({ signal: 'temperature', key, value: heat(i) })),
      { signal: 'mode', key: ids[1], value: round % 8 < 4 ? 'running' : 'stopped' },
      { signal: 'queue', key: 'counter', value: 3 + (round % 5) },
      { signal: 'queue', key: 'gate', value: 9 },
    ];
    const r = await source.request.post(`${base}/api/v1/_signals`, { data: { values } });
    must(r.ok(), `values: ${r.status()} ${await r.text()}`);
  };
  let sending;
  const start = (every = 1000) =>
    (sending = globalThis.setInterval(
      () => void send().catch((e) => problems.push(String(e))),
      every,
    ));
  const silent = () => globalThis.clearInterval(sending);
  const main = page.locator('main');
  const text = () => main.innerText();
  const until = async (what, check, ms = 10_000) => {
    const from = Date.now();
    while (!(await check())) {
      must(
        Date.now() - from < ms,
        `${what}: ${problems.join('; ')} ${(await text()).slice(0, 300)}`,
      );
      await page.waitForTimeout(100);
    }
    return Date.now() - from;
  };
  /** What a tile says. */
  const tile = (label) =>
    main
      .locator('a, div')
      .filter({ has: page.getByText(label, { exact: true }) })
      .last()
      .innerText();

  step('values that move');
  await send();
  start();
  await page.goto(`${base}/p/now`);
  await until('a temperature', async () =>
    /[\d.]+ °C/.test(await tile(`Temperature · ${name(1)}`)),
  );
  // The value the page came with and the first of the stream may stand close together.
  await page.waitForTimeout(1500);
  // Four values a second, about one drawing. That it waits a full second each time is asked with a
  // clock of its own in signal-block.test.tsx: here the machine may be busy and draw late.
  silent();
  start(250);
  const from = Date.now();
  const seen = new Set();
  // By the clock: looking takes time too, more of it on a busy machine.
  for (const end = Date.now() + 6000; Date.now() < end;) {
    seen.add(await tile(`Temperature · ${name(1)}`));
    await page.waitForTimeout(100);
  }
  const seconds = (Date.now() - from) / 1000;
  const most = 2 + Math.floor(seconds * 1.5);
  silent();
  start();
  must(
    seen.size >= 2 && seen.size <= most,
    `${seen.size} drawings in ${seconds.toFixed(1)} seconds, at most ${most}`,
  );
  must((await tile('Silent queue')).includes('no value yet'), 'a value that never came');
  await page.waitForTimeout(4000);
  await look('now');
  await page.setViewportSize({ width: 390, height: 844 });
  await look('now-phone', 390);
  await page.setViewportSize({ width: 1280, height: 900 });

  step('one of the bars is silenced');
  // With the mouse from menu to menu, and on a phone with a finger's width.
  for (const [width, key, time] of [
    [1280, 'gate', '4 hours'],
    [390, 'counter', '1 day'],
  ]) {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole('button', { name: 'Silence: Queue', exact: true }).click();
    await page.getByRole('menuitem', { name: key }).click();
    const pick = page.getByRole('menuitem', { name: time });
    await pick.waitFor();
    await page.screenshot({ path: `${out}/silence-${width}.png` });
    await pick.click();
    await until(`${key} is silent`, async () =>
      new RegExp(`(^|\\n)${key}: Silenced by `).test(await text()),
    );
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  must((await api('PUT', `/machine/${ids[2]}/_silence`, { hours: 4 })).status === 200, 'a record');
  await page.reload();
  // Its two charts of twelve machines say so, and nothing about the others.
  await until(
    'the silent record',
    async () => ((await text()).match(/Press \S+: Silenced by /g) ?? []).length === 2,
  );

  step('a filter of the page narrows them');
  await page.goto(`${base}/p/now?hall=south`);
  await until('only the south', async () => {
    const all = await text();
    return all.includes(name(2)) && !all.includes(name(3));
  });

  step('the source falls silent, and comes back');
  await page.goto(`${base}/p/many`);
  const count = async (re) => ((await text()).match(re) ?? []).length;
  await until(
    'fifty values',
    async () => (await count(/°C/g)) === N && (await count(/ago/g)) === 0,
  );
  const box = () => main.locator('a').nth(7).boundingBox();
  const before = await box();
  await look('many');
  silent();
  const took = await until('fifty old ones', async () => (await count(/ago/g)) === N, 9000);
  step(`old after ${took} ms`);
  must(JSON.stringify(await box()) === JSON.stringify(before), 'a tile moved');
  await look('many-old');
  await page.setViewportSize({ width: 390, height: 844 });
  await look('many-old-phone', 390);
  await page.setViewportSize({ width: 1280, height: 900 });
  start();
  await until('fresh again', async () => (await count(/ago/g)) === 0);

  step('without the stream it asks');
  await context.route('**/_live*', (r) => r.abort());
  await page.goto(`${base}/p/now`);
  await until('a first value', async () =>
    /[\d.]+ °C/.test(await tile(`Temperature · ${name(1)}`)),
  );
  const old = await tile(`Temperature · ${name(1)}`);
  await until(
    'a later one',
    async () => {
      const now = await tile(`Temperature · ${name(1)}`);
      return now !== old && !now.includes('ago');
    },
    25_000,
  );
  silent();
  must(!problems.length, problems.join('; '));
  step('done');
} finally {
  await browser?.close();
  server.kill();
}
