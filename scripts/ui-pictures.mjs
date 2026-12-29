// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Small pictures in a real browser (faz-35/02, nightly): 24 sessions whose photos of 4 MB came by
 * the API. The first browser of somebody who may change them makes the small ones; afterwards a
 * phone loads the page of cards with less than 2 MB. A photo sent in a form has its small version
 * at once. Needs `pnpm -s build` and build:app first.
 * Usage: node scripts/ui-pictures.mjs [port]
 */
import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';

const port = Number(process.argv[2] ?? 3760);
const base = `http://127.0.0.1:${port}`;
const CARDS = 24;
const MB = 1024 * 1024;
const out = 'pictures-out';
mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'specdesk-pictures-'));
const db = join(tmp, 'db');
const env = { ...process.env, SPECDESK_PASSWORD: 'training-password' };
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args], { env, encoding: 'utf8' }).trim();
const admin = (...args) => cli('admin', ...args, '--pglite', db);
const step = (name) => console.log(`pictures: ${name}`);
const must = (cond, what) => {
  if (!cond) throw new Error(`pictures: ${what}`);
};

cli('db', 'apply', 'examples/training', '--pglite', db);
const tenant = admin('create-tenant', 'Training').split(' ')[1];
for (const [email, role] of [
  ['office@example.com', 'office'],
  ['trainer@example.com', 'trainer'],
]) {
  admin('create-user', email, '--name', role);
  admin('add-member', tenant, email, role);
}
const server = spawn(
  'node',
  [
    'packages/cli/bin/specdesk.js',
    'serve',
    'examples/training',
    '--pglite',
    db,
    '--port',
    `${port}`,
  ],
  { env, stdio: ['ignore', 'ignore', 'inherit'] },
);
let browser;
try {
  for (let i = 0; ; i++) {
    const up = await fetch(`${base}/api/v1/_health`).then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    must(i < 240, 'the server did not start');
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await chromium.launch();
  const problems = [];
  /** A person on a phone; `bytes()` is what came over the network for pictures so far. */
  const person = async (email) => {
    const context = await browser.newContext(devices['Pixel 7']);
    const r = await context.request.post(`${base}/api/v1/_auth/login`, {
      data: { email, password: env.SPECDESK_PASSWORD },
    });
    must(r.ok(), `sign-in ${r.status()}: ${await r.text()}`);
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(String(e)));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    const pictures = new Set();
    let bytes = 0;
    cdp.on('Network.responseReceived', (e) => {
      if (/\/files\//.test(e.response.url) && e.type === 'Image') pictures.add(e.requestId);
    });
    cdp.on('Network.loadingFinished', (e) => {
      if (pictures.has(e.requestId)) bytes += e.encodedDataLength;
    });
    return { context, page, bytes: () => bytes };
  };
  /** Down the whole page of cards, until each picture is there. */
  const scroll = async (page) => {
    await page.goto(`${base}/session?sort=starts_at`);
    const cards = page.locator('[data-cards] > li');
    await cards.first().waitFor();
    must((await cards.count()) >= CARDS, `only ${await cards.count()} cards`);
    for (let i = 0; i < CARDS; i++) await cards.nth(i).scrollIntoViewIfNeeded();
    await page.waitForFunction(
      (n) =>
        [...globalThis.document.querySelectorAll('[data-cards] img')].filter((x) => x.naturalWidth)
          .length >= n,
      CARDS,
      { timeout: 60_000 },
    );
  };

  step('24 photos of 4 MB by the API');
  const office = await person('office@example.com');
  const api = office.context.request;
  const paint = await office.context.newPage();
  const photo = Buffer.from(
    await paint.evaluate(async () => {
      const c = globalThis.document.createElement('canvas');
      c.width = 4000;
      c.height = 3000;
      const g = c.getContext('2d');
      const sky = g.createLinearGradient(0, 0, 4000, 3000);
      sky.addColorStop(0, '#0f766e');
      sky.addColorStop(1, '#fbbf24');
      g.fillStyle = sky;
      g.fillRect(0, 0, 4000, 3000);
      // The grain of a camera, and things with edges.
      for (let i = 0; i < 400; i++) {
        g.fillStyle = `hsl(${(i * 47) % 360} 60% ${30 + (i % 40)}%)`;
        g.fillRect(
          (i * 733) % 4000,
          (i * 419) % 3000,
          40 + ((i * 31) % 300),
          30 + ((i * 17) % 200),
        );
      }
      const d = g.getImageData(0, 0, 4000, 3000);
      for (let i = 0; i < d.data.length; i += 4) {
        const n = (Math.random() - 0.5) * 34;
        for (let k = 0; k < 3; k++) d.data[i + k] += n;
      }
      g.putImageData(d, 0, 0);
      const url = c.toDataURL('image/jpeg', 0.9);
      return url.slice(url.indexOf(',') + 1);
    }),
    'base64',
  );
  await paint.close();
  must(photo.length > 3.8 * MB, `the photo has only ${(photo.length / MB).toFixed(1)} MB`);
  const made = async (method, url, data, headers) => {
    const r = await api.fetch(`${base}/api/v1${url}`, { method, data, headers });
    must(r.ok(), `${method} ${url}: ${r.status()} ${(await r.text()).slice(0, 200)}`);
    return (await r.json()).data;
  };
  const jpeg = { 'content-type': 'image/jpeg' };
  const course = await made('POST', '/course', { name: 'First aid', days: 1 });
  let last;
  for (let i = 0; i < CARDS; i++) {
    last = await made('POST', '/session', {
      title: `Session ${i + 1}`,
      course: course.id,
      room: 'hall',
      starts_at: `2030-01-${String(i + 1).padStart(2, '0')}T09:00:00Z`,
      seats: 8,
    });
    await made('POST', `/session/${last.id}/files/photo?name=p.jpg`, photo, jpeg);
  }

  step('the first look makes the small ones');
  let given = 0;
  office.page.on('response', (r) => {
    if (/\/small$/.test(r.url()) && r.status() === 204) given++;
  });
  await scroll(office.page);
  for (let i = 0; given < CARDS; i++) {
    must(i < 240, `${given} small pictures of ${CARDS}`);
    await office.page.waitForTimeout(250);
  }
  const before = office.bytes();
  must(before > CARDS * 3.8 * MB, `the first look loaded ${(before / MB).toFixed(1)} MB`);

  step('then a page of cards is light on a phone');
  const trainer = await person('trainer@example.com');
  await scroll(trainer.page);
  const light = trainer.bytes();
  console.log(
    `pictures: ${(before / MB).toFixed(1)} MB before, ${(light / MB).toFixed(2)} MB with small ones`,
  );
  must(light > 0 && light < 2 * MB, `${(light / MB).toFixed(2)} MB for ${CARDS} cards`);
  await trainer.page.evaluate(() => globalThis.scrollTo(0, 0));
  await trainer.page.screenshot({ path: `${out}/cards.png` });
  await scroll(trainer.page);
  must(trainer.bytes() - light < 0.05 * MB, 'the pictures came a second time');

  step('a photo sent in the form has its small one at once');
  await office.page.goto(`${base}/session/${last.id}`);
  const start = office.bytes();
  const put = office.page.waitForResponse((r) => /\/small$/.test(r.url()));
  await office.page
    .getByTestId('file-photo')
    .setInputFiles({ name: 'new.jpg', mimeType: 'image/jpeg', buffer: photo });
  must((await put).status() === 204, 'the small picture was refused');
  await office.page.getByRole('link', { name: 'new.jpg' }).waitFor();
  await office.page.waitForLoadState('networkidle');
  const again = office.bytes() - start;
  must(again > 0 && again < 0.2 * MB, `the form loaded ${(again / MB).toFixed(2)} MB back`);
  const whole = await api.get(`${base}/api/v1/session/${last.id}/files/photo`);
  must((await whole.body()).length === photo.length, 'the picture itself is not whole any more');

  must(!problems.length, problems.join('; '));
  console.log('pictures: ok');
} finally {
  await browser?.close();
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}
