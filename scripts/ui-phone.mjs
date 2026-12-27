// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Phone check (faz-18/03, nightly): the example apps with demo data on a 390 px touch screen.
 * Opens every menu item, its views, a record and a new form, and the overlays; fails when a page
 * scrolls sideways or a control is covered or smaller than 44 px to a thumb (links inside a sentence are
 * exempt, as in WCAG 2.5.5). Screenshots and summary.md in phone-out/.
 * Needs `pnpm -s build` and build:app first.
 * Usage: node scripts/ui-phone.mjs [port] [--only <app>]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;
const port0 = Number(args.find((a) => /^\d+$/.test(a)) ?? 3300);
const out = 'phone-out';
const APPS = [
  ['purchasing', 'Buyer'],
  ['helpdesk', 'Agent'],
  ['inventory', 'Storekeeper'],
].filter(([a]) => !only || a === only);
/** 44 px, less a pixel for fractional layout. */
const MIN = 43;

/** In the page: controls whose touch area is under `min` px, and the page's extra width. */
function audit(min) {
  const doc = globalThis.document;
  const root = doc.documentElement;
  const wide = root.scrollWidth - root.clientWidth;
  const small = new Map();
  const dialog = [...doc.querySelectorAll('[role="dialog"], [role="menu"]')].at(-1);
  const seen = (dialog ?? doc).querySelectorAll(
    'a[href], button, input, select, textarea, summary, [role="button"], [role="tab"], [role="option"], [role="menuitem"]',
  );
  for (const el of seen) {
    if (el.closest('[hidden], [aria-hidden="true"]') || el.disabled) continue;
    if (el.getAttribute('type') === 'hidden' || el.getAttribute('type') === 'file') continue;
    const cs = globalThis.getComputedStyle(el);
    if (cs.pointerEvents === 'none' || cs.visibility === 'hidden') continue;
    // What a closed fold holds has a box but is not there to touch.
    if (el.getClientRects().length === 0 || !el.checkVisibility()) continue;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    // Screen-reader-only controls (1 px) are not for a thumb.
    if (r.width < 2 || r.height < 2) continue;
    // A link inside running text.
    if (
      el.tagName === 'A' &&
      cs.display === 'inline' &&
      el.parentElement.textContent.trim().length > el.textContent.trim().length
    )
      continue;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    // The touch area may be larger than the box (padding of a pseudo-element, a label).
    const hits = (x, y) => {
      const hit = doc.elementFromPoint(
        Math.min(Math.max(x, 0), root.clientWidth - 1),
        Math.min(Math.max(y, 0), globalThis.innerHeight - 1),
      );
      return !!hit && (el.contains(hit) || !!hit.closest('label')?.contains(el));
    };
    const name = (el.getAttribute('aria-label') || el.textContent || el.id || '').trim();
    if (!hits(cx, cy)) {
      small.set(`${el.tagName.toLowerCase()} "${name.slice(0, 30)}" is covered`, 1);
      continue;
    }
    const reach = (dx, dy) => {
      let n = 0;
      while (n < min && hits(cx + dx * (n + 1), cy + dy * (n + 1))) n++;
      return n;
    };
    const w = Math.max(r.width, reach(-1, 0) + reach(1, 0) + 1);
    const h = Math.max(r.height, reach(0, -1) + reach(0, 1) + 1);
    if (w >= min && h >= min) continue;
    // A year of weeks has thinner bars than a thumb: its table offers the same choices, one a row.
    const rows = el.closest('figure')?.querySelectorAll('[data-row-part]').length ?? 0;
    if (
      el.closest('svg') &&
      h >= min &&
      rows >= el.closest('svg').querySelectorAll('[data-part]').length
    )
      continue;
    const key = `${el.tagName.toLowerCase()} "${name.slice(0, 30)}" ${Math.round(w)}x${Math.round(h)}`;
    small.set(key, (small.get(key) ?? 0) + 1);
  }
  globalThis.scrollTo(0, 0);
  return { wide, small: [...small.keys()] };
}

async function checkApp(browser, app, role, port) {
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(
    'node',
    ['packages/cli/bin/specdesk.js', 'serve', `examples/${app}`, '--demo', '--port', `${port}`],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  const found = [];
  try {
    for (let i = 0; ; i++) {
      try {
        if ((await fetch(`${base}/api/v1/_demo`)).ok) break;
      } catch {
        // not up yet
      }
      if (i > 300) throw new Error(`${app}: demo server did not start`);
      await new Promise((r) => setTimeout(r, 200));
    }
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: 'reduce',
    });
    await ctx.addInitScript(() =>
      globalThis.localStorage.setItem(
        'specdesk.prefs',
        JSON.stringify({ lang: 'en', theme: 'light' }),
      ),
    );
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const check = async (name, full = true) => {
      await page.waitForLoadState('networkidle');
      await page
        .locator('[aria-busy="true"], .animate-spin')
        .first()
        .waitFor({ state: 'detached', timeout: 5000 })
        .catch(() => undefined);
      await page.screenshot({ path: `${out}/${app}-${name}.png`, fullPage: full });
      const r = await page.evaluate(audit, MIN);
      found.push({ name, ...r });
      console.log(`phone: ${app} ${name}: +${r.wide}px, ${r.small.length} small`);
    };
    const open = async (path) => {
      await page.goto(`${base}${path}`);
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      await page.waitForLoadState('networkidle');
    };

    await page.goto(base);
    await page.getByRole('button', { name: role }).waitFor();
    await check('login');
    await page.getByRole('button', { name: role }).click();
    // Not any heading: the sign-in page has one too, and leaving it early drops the sign-in.
    await page.getByRole('button', { name: 'Menu', exact: true }).waitFor();
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await check('home');
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const menu = page.getByRole('navigation', { name: 'Main navigation' });
    await menu.first().waitFor();
    await check('menu', false);
    const hrefs = await menu
      .last()
      .getByRole('link')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    const paths = new Set(hrefs.filter((h) => h !== '/' && h !== '/studio'));
    const lists = [...paths].filter((h) => /^\/[a-z][a-z0-9_]*$/.test(h));
    for (const h of lists) {
      await open(h);
      const tabs = await page
        .locator('main nav a[href*="/views/"]')
        .evaluateAll((as) => as.map((a) => a.getAttribute('href')));
      for (const t of tabs) paths.add(t);
      const record = await page
        .locator('main a[href]')
        .evaluateAll((as) =>
          as.map((a) => a.getAttribute('href')).find((x) => /\/[0-9a-f]{8}-[^/]+$/.test(x)),
        );
      if (record) paths.add(record);
      paths.add(`${h}/new`);
      if (await page.locator('main a[href$="/_deleted"]').count()) paths.add(`${h}/_deleted`);
    }
    for (const p of paths) {
      await open(p);
      const name = p
        .replace(/[0-9a-f]{8}-[0-9a-f-]+/, 'record')
        .replace(/^\//, '')
        .replace(/\W+/g, '-');
      await check(name);
      // Master-detail: the picked record takes the list's place.
      const option = page.locator('main [role="option"]').first();
      if (p.includes('/views/') && (await option.count())) {
        await option.click();
        await page.locator('#record-form').waitFor();
        await check(`${name}-record`);
      }
      const list = lists.includes(p);
      if (list && p === lists[0]) {
        for (const button of ['Add filter', 'More tools']) {
          const b = page.getByRole('button', { name: button });
          if (!(await b.count())) continue;
          await b.first().click();
          await check(`${name}-${button.toLowerCase().replace(' ', '-')}`);
        }
      }
      if (name.endsWith('record')) {
        const del = page.locator('main').getByRole('button', { name: 'Delete', exact: true });
        if (await del.count()) {
          await del.first().click();
          await page.getByRole('dialog').waitFor();
          await check(`${name}-delete`, false);
        }
      }
    }
    if (errors.length) throw new Error(`${app}: page errors:\n${errors.join('\n')}`);
    await ctx.close();
  } finally {
    server.kill();
  }
  return found.map((f) => ({ app, ...f }));
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  const all = (
    await Promise.all(APPS.map(([app, role], i) => checkApp(browser, app, role, port0 + i)))
  ).flat();
  const bad = all.filter((f) => f.wide > 0 || f.small.length);
  const lines = [
    '# Phone check',
    '',
    `${all.length} screens at 390 px, ${bad.length} with problems.`,
    '',
    ...bad.map(
      (f) =>
        `- ${f.app} ${f.name}: ${[f.wide > 0 ? `page is ${f.wide} px too wide` : '', ...f.small].filter(Boolean).join('; ')}`,
    ),
  ];
  writeFileSync(`${out}/summary.md`, `${lines.join('\n')}\n`);
  if (bad.length) throw new Error(`${bad.length} phone screen(s) fail; see ${out}/summary.md`);
  console.log(`phone: ok, ${all.length} screens`);
} finally {
  await browser.close();
}
