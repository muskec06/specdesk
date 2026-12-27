// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The studio's screens fit (faz-22/02, nightly CI): opens every studio screen of a sample app at
 * 1280 px in Turkish and English, with all settings unfolded, and looks for what runs over its
 * card, scrolls sideways in it or cuts the text of a picker. Pictures go to studio-out/. Needs
 * `pnpm -s build` and the UI build (build:app) first.
 * Usage: node scripts/ui-studio-fit.mjs [port] [app]
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3150);
const base = `http://127.0.0.1:${port}`;
const out = 'studio-out';
const tmp = mkdtempSync(join(tmpdir(), 'specdesk-fit-'));
const app = join(tmp, 'app');
const db = join(tmp, 'db');
const env = { ...process.env, SPECDESK_PASSWORD: 'studio-password' };
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args, '--pglite', db], {
    env,
    encoding: 'utf8',
  }).trim();

mkdirSync(out, { recursive: true });
// A copy: the studio can write.
cpSync(process.argv[3] ?? 'examples/purchasing', app, { recursive: true });
// The app has no rule between fields; the longest forms of one belong in the pictures.
const order = join(app, 'objects', 'purchase_order.yaml');
if (existsSync(order))
  appendFileSync(
    order,
    `checks:
  delivery_after_order: { must: delivery_date >= order_date, message: { en: The delivery cannot be before the order, tr: Teslimat siparişten önce olamaz } }
  notes_when_dear: { must: grand_total < 100000 or notes != null, message: { en: Say why this order is so large, tr: Siparişin neden bu kadar büyük olduğunu yazın }, field: notes }
unique: [[supplier, order_date, delivery_date]]
`,
  );
cli('db', 'apply', app);
const tenant = cli('admin', 'create-tenant', 'Workshop').split(' ')[1];
cli('admin', 'create-user', 'olga@example.com', '--name', 'Olga Owner');
cli('admin', 'add-member', tenant, 'olga@example.com', 'admin');
const server = spawn(
  'node',
  // prettier-ignore
  ['packages/cli/bin/specdesk.js', 'serve', app, '--pglite', db, '--port', String(port), '--studio'],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);

/** Runs in the page: what does not fit, a line each. */
const misfits = () => {
  const { document, getComputedStyle } = globalThis;
  const ARROW = 16;
  const found = [];
  const pen = document.createElement('canvas').getContext('2d');
  for (const card of document.querySelectorAll('main .sd-card')) {
    // Its padding is no room either.
    const edge =
      card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
    for (const el of card.querySelectorAll('*')) {
      if (el.closest('pre, svg')) continue;
      const name = el.getAttribute('aria-label') ?? el.textContent.trim().slice(0, 30);
      const what = `${el.tagName.toLowerCase()} "${name}"`;
      const box = el.getBoundingClientRect();
      if (el.tagName === 'SELECT' && el.selectedOptions.length) {
        const style = getComputedStyle(el);
        pen.font = style.font;
        const text = pen.measureText(el.selectedOptions[0].textContent.trim()).width;
        // The browser's own arrow stands inside the padding.
        const room =
          el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - ARROW;
        if (text > room + 1) found.push(`${what} cuts ${Math.round(text - room)} px`);
      }
      if (box.width > 1 && box.right > edge + 0.5)
        found.push(`${what} is ${Math.round(box.right - edge)} px over`);
      else if (
        /auto|scroll/.test(getComputedStyle(el).overflowX) &&
        !['TEXTAREA', 'SELECT', 'INPUT'].includes(el.tagName) &&
        el.scrollWidth > el.clientWidth + 1
      )
        found.push(`${what} scrolls ${el.scrollWidth - el.clientWidth} px`);
    }
  }
  return found;
};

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
  const first = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const door = await first.newPage();
  await door.goto(`${base}/`);
  await door.locator('input[type=email]').fill('olga@example.com');
  await door.locator('input[type=password]').fill('studio-password');
  await door.locator('button[type=submit]').click();
  await door.locator('aside, nav').first().waitFor();
  const storageState = await first.storageState();

  const visit = async (lang) => {
    const context = await browser.newContext({
      storageState,
      viewport: { width: 1280, height: 900 },
    });
    await context.addInitScript((l) => {
      globalThis.localStorage.setItem(
        'specdesk.prefs',
        JSON.stringify({ lang: l, theme: 'light' }),
      );
    }, lang);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Playwright's networkidle never comes when a frame (the preview) is replaced as it loads.
    const open = new Set();
    let last = Date.now();
    const count = (change) => (r) => {
      if (r.url().endsWith('/_live')) return;
      open[change](r);
      last = Date.now();
    };
    page.on('request', count('add'));
    page.on('requestfinished', count('delete'));
    page.on('requestfailed', count('delete'));
    // Leaving a page cuts its requests, also one sent just before, sometimes without a word.
    let leaving = false;
    page.on('framenavigated', (f) => {
      if (!leaving || f !== page.mainFrame()) return;
      leaving = false;
      open.clear();
    });
    /** A replaced frame takes its requests along, sometimes without a word. */
    const waiting = () => {
      for (const r of open) {
        let gone = false;
        try {
          gone = r.frame().isDetached();
        } catch {
          // The first request of a frame, which is not there yet.
        }
        if (gone) open.delete(r);
      }
      return open.size > 0;
    };
    const quiet = async () => {
      const start = Date.now();
      do {
        assert.ok(
          Date.now() - start < 30_000,
          `${page.url()} keeps loading ${[...open].map((r) => r.url()).join(' ')}`,
        );
        await new Promise((r) => setTimeout(r, 50));
      } while (waiting() || Date.now() - last < 400);
    };
    const found = new Set();
    const look = async (where) => {
      for (const x of await page.evaluate(misfits)) found.add(`${lang} ${where}: ${x}`);
    };
    await page.goto(`${base}/studio`);
    const nav = page.locator('aside a[href^="/studio/"]');
    await nav.first().waitFor();
    const paths = await nav.evaluateAll((all) => all.map((a) => a.getAttribute('href')));
    for (const path of paths) {
      leaving = true;
      await page.goto(`${base}${path}`);
      await page.locator('main .sd-card').first().waitFor();
      await quiet();
      const more = page.locator('main td button[aria-expanded=false]');
      while (await more.count()) {
        await more.first().click();
        await look(path);
      }
      await page.evaluate(() => {
        for (const d of globalThis.document.querySelectorAll('main details')) d.open = true;
      });
      const tabs = await page.locator('main section section [role=tab]').all();
      for (const tab of tabs.length ? tabs : [undefined]) {
        await tab?.click();
        await quiet();
        await look(path);
      }
      await page.evaluate(() => globalThis.scrollTo(0, 0));
      const file = `${lang}${path.replace('/studio', '').replaceAll('/', '-')}`;
      await page.screenshot({ path: `${out}/${file}.png`, fullPage: true });
    }
    assert.deepEqual(errors, []);
    return { found: [...found], screens: paths.length };
  };
  const all = await Promise.all(['en', 'tr'].map(visit));
  const found = all.flatMap((x) => x.found);
  for (const x of found) console.log(x);
  assert.equal(found.length, 0, 'the studio does not fit 1280 px');
  console.log(`studio fit: ok, ${all[0].screens} screens in 2 languages`);
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
