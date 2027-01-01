// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Visual check of the main screens (faz-12/05a, nightly): `serve --demo` with sample data,
 * every screen in light and dark at desktop and phone width, a screenshot each and an axe
 * accessibility check. Fails on serious or critical axe issues. Output in visual-out/:
 * <screen>-<mode>-<width>.png and summary.md. Needs `pnpm -s build` and build:app first.
 * Usage: node scripts/ui-visual.mjs [port] [--only <screen>]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;
const port = Number(args.find((a) => /^\d+$/.test(a)) ?? 3200);
const base = `http://127.0.0.1:${port}`;
const out = 'visual-out';
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const MODES = ['light', 'dark'];
const WIDTHS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
];
/** Screen name → path; the form opens the first purchase order of the list. */
const SCREENS = [
  ['home', '/'],
  ['list', '/purchase_order'],
  ['form', 'first:/purchase_order'],
  ['board', '/purchase_order/views/board'],
  ['calendar', '/purchase_order/views/schedule'],
  ['report', '/purchase_order/views/spend'],
  ['cross-table', '/purchase_order/views/spend_by_month'],
  ['dashboard', '/p/overview'],
  ['page', '/p/activity'],
  ['catalog', '/p/catalog'],
  // Deletes three records first, so the list and the notice with "Undo" have something to show.
  // Contacts: no other record needs one.
  ['deleted', '/contact/_deleted'],
].filter(([name]) => !only || name === only);

/**
 * Phase 12 features of the themed example, checked on the screen that shows them
 * (faz-12/06): the app theme, the status widget, a component view, new blocks, pictures.
 */
const must = async (cond, what) => {
  if (!(await cond)) throw new Error(`visual: missing ${what}`);
};
const CONTENT = {
  home: (page) =>
    must(
      page.evaluate(() => {
        const v = globalThis
          .getComputedStyle(globalThis.document.documentElement)
          .getPropertyValue('--sd-accent')
          .trim();
        // tokens.css defaults (light, dark): the app theme must replace them.
        return v !== '' && v !== '#3b5bdb' && v !== '#6d8bff';
      }),
      'app theme accent',
    ),
  list: async (page) => {
    // The heading is there before the rows are.
    const widget = page.locator('[data-widget]');
    await widget
      .first()
      .waitFor()
      .catch(() => {});
    await must(widget.count(), 'status widget in the list');
  },
  dashboard: (page) =>
    must(page.getByRole('link', { name: 'Activity' }).count(), 'header band actions'),
  page: async (page) => {
    await must(page.locator('ol a[href*="status="]').count(), 'order_steps component view');
    await must(page.getByText('Largest order').count(), 'record block');
    await must(page.getByText('Recent orders').count(), 'timeline block');
  },
  catalog: (page) =>
    must(
      page.evaluate(() =>
        [...globalThis.document.querySelectorAll('main img')].every(
          (i) => i.complete && i.naturalWidth > 0,
        ),
      ),
      'loaded catalog pictures',
    ),
};

mkdirSync(out, { recursive: true });
const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', 'examples/purchasing', '--demo', '--port', `${port}`],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);
/** rule → {impact, help, screens} */
const issues = new Map();
const rows = [];
const overflow = [];
let browser;
try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${base}/api/v1/_demo`)).ok) break;
    } catch {
      // not up yet
    }
    if (i > 150) throw new Error('demo server did not start');
    await new Promise((r) => setTimeout(r, 200));
  }
  browser = await chromium.launch();
  for (const mode of MODES) {
    for (const size of WIDTHS) {
      const ctx = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        colorScheme: mode,
        reducedMotion: 'reduce',
      });
      await ctx.addInitScript((theme) => {
        globalThis.localStorage.setItem('specdesk.prefs', JSON.stringify({ lang: 'en', theme }));
      }, mode);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      // A blocked script, style or request shows up as a console error (faz-14/03b).
      page.on('console', (m) => /Content.Security.Policy/i.test(m.text()) && errors.push(m.text()));
      const check = async (name) => {
        await page.waitForLoadState('networkidle');
        await page
          .locator('[aria-busy="true"], .animate-spin')
          .first()
          .waitFor({ state: 'detached', timeout: 5000 })
          .catch(() => undefined);
        // Checklist: no screen scrolls sideways; wide tables scroll in their own box.
        const wide = await page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth -
            globalThis.document.documentElement.clientWidth,
        );
        if (wide > 0) overflow.push(`${name}/${mode}/${size.name} (+${wide}px)`);
        const file = `${name}-${mode}-${size.name}.png`;
        await page.screenshot({ path: `${out}/${file}`, fullPage: true });
        // evaluate is not a page script, so the UI's CSP (script-src 'self') allows it.
        await page.evaluate(axeSource);
        const r = await page.evaluate(() =>
          globalThis.axe.run(globalThis.document, { resultTypes: ['violations'] }),
        );
        const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
        for (const v of r.violations) {
          const e = issues.get(v.id) ?? {
            impact: v.impact,
            help: v.help,
            screens: new Set(),
            nodes: new Set(),
          };
          e.screens.add(`${name}/${mode}/${size.name}`);
          for (const n of v.nodes.slice(0, 3)) e.nodes.add(n.target.join(' '));
          issues.set(v.id, e);
        }
        rows.push([name, mode, size.name, r.violations.length, bad.length]);
        console.log(
          `visual: ${name} ${mode} ${size.name}: ${bad.length} serious, ${r.violations.length} total`,
        );
      };

      if (!only || only === 'login') {
        await page.goto(`${base}/`);
        await page.getByRole('button', { name: 'Buyer' }).waitFor();
        await check('login');
      }
      await page.goto(`${base}/`);
      await page.getByRole('button', { name: 'Buyer' }).click();
      // Not any heading: the sign-in page has one too, and leaving it early drops the sign-in.
      await page.locator('#login-title').waitFor({ state: 'detached' });
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      for (const [name, path] of SCREENS) {
        if (name === 'deleted') {
          await page.goto(`${base}/contact`);
          const boxes = page.getByRole('checkbox', { name: /^Select (?!all)/ });
          for (const i of [0, 1, 2]) await boxes.nth(i).click();
          await page.getByRole('button', { name: 'Delete selected' }).click();
          await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
          await page.getByRole('button', { name: 'Undo' }).waitFor();
          await check('undo');
        }
        if (path.startsWith('first:')) {
          await page.goto(`${base}${path.slice(6)}`);
          // A table on a desktop, cards on a phone.
          await page.locator('main :is(td, li) a').first().click();
          await page.getByRole('heading', { level: 1 }).first().waitFor();
        } else {
          await page.goto(`${base}${path}`);
          await page.getByRole('heading', { level: 1 }).first().waitFor();
        }
        await check(name);
        await CONTENT[name]?.(page);
      }
      if (errors.length)
        throw new Error(`page errors (${mode} ${size.name}):\n${errors.join('\n')}`);
      await ctx.close();
    }
  }
  const lines = [
    '# Visual check',
    '',
    '| Screen | Mode | Width | axe issues | serious |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.join(' | ')} |`),
    '',
    '## Issues',
    '',
    ...[...issues].map(
      ([id, e]) =>
        `- ${e.impact} ${id}: ${e.help} — ${[...e.screens].length} screen(s); e.g. ${[...e.nodes].slice(0, 3).join(', ')}`,
    ),
  ];
  writeFileSync(`${out}/summary.md`, `${lines.join('\n')}\n`);
  if (overflow.length) throw new Error(`screens wider than the window: ${overflow.join(', ')}`);
  const serious = [...issues].filter(([, e]) => e.impact === 'serious' || e.impact === 'critical');
  if (serious.length) {
    for (const [id, e] of serious)
      console.log(
        `visual: ${e.impact} ${id}: ${e.help} (${[...e.screens].slice(0, 4).join(', ')}) ${[...e.nodes].slice(0, 3).join(', ')}`,
      );
    throw new Error(`${serious.length} serious accessibility rule(s) fail; see ${out}/summary.md`);
  }
  console.log(`visual: ok, ${rows.length} screenshots, ${issues.size} minor rule(s)`);
} finally {
  await browser?.close();
  server.kill();
}
