// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Installable app check (faz-18/04, nightly): in a real browser the service worker keeps the
 * app, the app starts without a server, and an upgrade behind a proxy, with old and new server
 * processes answering in turn, never mixes the two versions and ends in the "new version" notice.
 * Records (faz-18/05): read offline after a restart; a sign-out or another user leaves nothing;
 * a network that hangs counts as none (faz-19/01).
 * Needs `pnpm -s build` and build:app first. Usage: node scripts/ui-offline.mjs [port]
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3400);
const base = `http://127.0.0.1:${port}`;
const OLD = port + 1;
const NEW = port + 2;

const dir = mkdtempSync(join(tmpdir(), 'specdesk-offline-'));
cpSync('examples/helpdesk', dir, { recursive: true });
const spec = readFileSync(join(dir, 'app.yaml'), 'utf8');
writeFileSync(join(dir, 'app.yaml'), spec.replace('label: Helpdesk', 'label: Helpdesk Two'));

const children = [];
const serve = (app, p) =>
  children.push(
    spawn('node', ['packages/cli/bin/specdesk.js', 'serve', app, '--demo', '--port', `${p}`], {
      stdio: ['ignore', 'ignore', 'inherit'],
    }),
  );
const up = async (p) => {
  for (let i = 0; i < 300; i++) {
    const ok = await fetch(`http://127.0.0.1:${p}/api/v1/_demo`).then(
      (r) => r.ok,
      () => false,
    );
    if (ok) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`the server on port ${p} did not start`);
};

/** Ports that answer in turn; none = no server (502, as a proxy says). */
let targets = [OLD];
let turn = 0;
/** A dead network: API requests get no answer and no error. */
let hang = false;
const proxy = createServer((req, res) => {
  if (hang && req.url.startsWith('/api/')) return undefined;
  const p = targets[turn++ % targets.length];
  if (!p) return res.writeHead(502).end('bad gateway');
  const on = request(
    { host: '127.0.0.1', port: p, path: req.url, method: req.method, headers: req.headers },
    (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    },
  );
  on.on('error', () => res.destroy());
  res.on('close', () => on.destroy());
  req.pipe(on);
});

const ok = (cond, what) => {
  if (!cond) throw new Error(`failed: ${what}`);
  console.log(`offline: ${what}`);
};
const keptSets = () =>
  globalThis.caches.keys().then((ks) => ks.filter((k) => k.startsWith('sd-shell-')));

const browser = await chromium.launch();
try {
  serve('examples/helpdesk', OLD);
  serve(dir, NEW);
  await Promise.all([up(OLD), up(NEW), new Promise((r) => proxy.listen(port, '127.0.0.1', r))]);
  const ctx = await browser.newContext({ locale: 'en-US' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/Content Security Policy/.test(m.text())) errors.push(m.text());
  });

  await page.goto(base);
  await page.waitForFunction(() => globalThis.navigator.serviceWorker.controller !== null);
  ok((await page.evaluate(keptSets)).length === 1, 'the first visit installs the worker');
  const cdp = await ctx.newCDPSession(page);
  const { errors: bad } = await cdp.send('Page.getAppManifest');
  ok(bad.length === 0, 'the manifest has no errors');
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  const real = installabilityErrors.filter((e) => e.errorId !== 'in-incognito');
  ok(real.length === 0, `the browser can install the app ${JSON.stringify(real)}`);

  await ctx.setOffline(true);
  await page.goto(`${base}/ticket`);
  await page.getByRole('heading', { name: 'No connection' }).waitFor();
  ok(true, 'without a network the app says so');
  await ctx.setOffline(false);
  await page.getByRole('button', { name: 'Agent' }).waitFor({ timeout: 15_000 });
  ok(true, 'it goes on by itself when the network is back');

  targets = [0];
  await page.goto(`${base}/ticket`);
  await page.getByRole('heading', { name: 'No connection' }).waitFor();
  targets = [OLD];
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('button', { name: 'Agent' }).click();
  // Signed in: the login page has a heading too, and leaving it now would drop the sign-in.
  await page.getByRole('button', { name: 'Sign out' }).waitFor();
  ok(true, 'the same behind a proxy without a server');

  // Records (faz-18/05): what was opened is read offline, until the sign-out.
  const kept = () =>
    page.evaluate(
      () =>
        new Promise((done, fail) => {
          const req = globalThis.indexedDB.open('specdesk-offline');
          req.onerror = () => fail(req.error);
          req.onsuccess = () => {
            const tx = req.result.transaction(['meta', 'answers', 'info']);
            const n = {};
            for (const s of ['meta', 'answers', 'info']) {
              const c = tx.objectStore(s).count();
              c.onsuccess = () => (n[s] = c.result);
            }
            tx.oncomplete = () => {
              req.result.close();
              done(n);
            };
          };
        }),
    );
  const title = page.getByRole('heading', { level: 1 }).first();
  await page.goto(`${base}/ticket`);
  await page.locator('main td a').first().click();
  await page.getByRole('button', { name: 'Save' }).waitFor();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  const record = page.url();
  const name = await title.textContent();
  ok((await kept()).answers > 3, 'opened records are kept');
  await ctx.setOffline(true);
  await page.goto(record);
  await page.getByText(/^Offline, as of/).waitFor();
  ok((await title.textContent()) === name, 'a record is read after a start without a network');
  ok(!(await page.getByRole('button', { name: 'Save' }).count()), 'and cannot be saved');
  await page.goto(`${base}/ticket`);
  await page.locator('main td a').first().waitFor();
  ok(true, 'so is its list');
  await ctx.setOffline(false);
  await page.getByText(/^Offline/).waitFor({ state: 'detached', timeout: 15_000 });
  ok(true, 'the line goes when the network is back');
  hang = true;
  await page.goto(record);
  await page.getByText(/^Offline, as of/).waitFor({ timeout: 15_000 });
  ok((await title.textContent()) === name, 'a record is read when the network only hangs');
  // Long enough for a try that hangs too.
  await page.waitForTimeout(15_000);
  hang = false;
  await page.getByText(/^Offline/).waitFor({ state: 'detached', timeout: 25_000 });
  ok(true, 'and requests that still hang do not hold it back');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Requester' }).waitFor();
  const none = await kept();
  ok(none.meta + none.answers + none.info === 0, 'a sign-out leaves nothing');
  await ctx.setOffline(true);
  await page.goto(record);
  await page.getByRole('heading', { name: 'No connection' }).waitFor();
  await ctx.setOffline(false);
  // Signed in elsewhere: a requester may open this record, but has not.
  await page.goto(`${base}/_work`);
  await page.getByRole('button', { name: 'Requester' }).click();
  await page.getByRole('button', { name: 'Sign out' }).waitFor();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await ctx.setOffline(true);
  await page.goto(record);
  await page.getByText('What was not opened before is missing here.', { exact: false }).waitFor();
  ok(!(await page.getByText(name, { exact: true }).count()), 'another user sees nothing of it');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Sign out' }).waitFor({ state: 'detached' });
  await ctx.setOffline(false);
  await page.goto(base);
  await page.getByRole('button', { name: 'Agent' }).click();
  await page.getByRole('button', { name: 'Sign out' }).waitFor();
  ok(true, 'an offline sign-out ends the session when the network is back');

  // Drafts (faz-24/04): a new record is written offline, survives the page, and is made once.
  const drafts = page.getByRole('link', { name: /^Drafts/ });
  const search = async (object, text) => {
    const r = await ctx.request.get(`${base}/api/v1/${object}?q=${encodeURIComponent(text)}`);
    return (await r.json()).total;
  };
  const visit = async (object) => {
    await page.goto(`${base}/${object}`);
    await page.locator('main td a').first().waitFor();
    await page.waitForLoadState('networkidle').catch(() => undefined);
  };
  const write = async (object, field, text) => {
    await page.goto(`${base}/${object}`);
    await page.getByText('New records are kept as drafts', { exact: false }).waitFor();
    await page.keyboard.press('n');
    await page.getByLabel(field).fill(text);
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('heading', { name: 'Drafts' }).waitFor();
  };
  await visit('customer');
  await visit('ticket');
  await ctx.setOffline(true);
  await write('customer', /^Name/, 'Cellar Ltd');
  await page.reload();
  await page.getByRole('link', { name: /Cellar Ltd/ }).waitFor();
  ok(true, 'a new record is kept as a draft, also after the page is lost');
  // The server wants a customer for it, which nobody could know offline.
  await write('ticket', /^Subject/, 'Written in the cellar');
  await ctx.setOffline(false);
  await page.getByText(/choose the customer/).waitFor({ timeout: 25_000 });
  ok((await search('customer', 'Cellar Ltd')) === 1, 'it is sent when the network is back');
  ok((await search('ticket', 'Written in the cellar')) === 0, 'what is refused stays a draft');
  await page.getByRole('link', { name: /Written in the cellar/ }).click();
  await page.getByText(/choose the customer/).waitFor();
  await page.getByRole('combobox', { name: /^Customer/ }).click();
  await page.keyboard.type('Cellar');
  await page.getByRole('option', { name: /Cellar Ltd/ }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await drafts.waitFor({ state: 'detached' });
  ok((await search('ticket', 'Written in the cellar')) === 1, 'put right, it is sent');

  // The server makes the record, but its answer gets lost.
  let lost = 0;
  await page.route('**/api/v1/customer', async (route) => {
    if (route.request().method() !== 'POST' || lost++) return route.fallback();
    await route.fetch();
    return route.abort();
  });
  await page.goto(`${base}/customer/new`);
  await page.getByLabel(/^Name/).fill('Answer Lost Ltd');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('heading', { name: 'Drafts' }).waitFor();
  await page.getByRole('button', { name: 'Send' }).click();
  await drafts.waitFor({ state: 'detached' });
  await page.unroute('**/api/v1/customer');
  ok(lost > 1, 'a record whose answer was lost is sent again');
  ok((await search('customer', 'Answer Lost Ltd')) === 1, 'and made once');

  // An upgrade: the open version stays until the user reloads.
  targets = [NEW];
  const text = async (r) => (await r.text()).match(/<title>(.*)<\/title>/)?.[1];
  ok((await text(await page.reload())) === 'Helpdesk', 'after an upgrade the kept version opens');
  await page.getByRole('button', { name: 'Agent' }).click(); // the other demo has its own users
  const reload = page.getByRole('button', { name: 'Reload' });
  await reload.waitFor();
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.request().isNavigationRequest()),
    reload.click(),
  ]);
  ok((await text(res)) === 'Helpdesk Two', 'the notice loads the new version');
  await page.getByRole('button', { name: 'Sign out' }).waitFor();
  ok(!(await reload.isVisible()), 'and is gone');
  ok((await page.evaluate(keptSets)).length === 2, 'the version before is kept for other tabs');

  // A rolling upgrade in another browser: old and new processes answer in turn.
  targets = [OLD];
  const other = await (await browser.newContext({ locale: 'en-US' })).newPage();
  other.on('pageerror', (e) => errors.push(e.message));
  await other.goto(base);
  await other.waitForFunction(() => globalThis.navigator.serviceWorker.controller !== null);
  targets = [OLD, NEW];
  for (let n = 0; n < 8; n++) {
    await other.evaluate(async () => {
      const reg = await globalThis.navigator.serviceWorker.getRegistration();
      await reg.update().catch(() => undefined);
      await new Promise((r) => setTimeout(r, 200));
    });
    if (n % 2) await other.reload();
    await other.getByRole('button', { name: 'Agent' }).waitFor();
  }
  const mixed = await other.evaluate(async () => {
    const names = (await globalThis.caches.keys()).filter((k) => k.startsWith('sd-shell-'));
    const of = await Promise.all(
      names.map(async (n) => {
        const page = await (await globalThis.caches.open(n)).match('/');
        return page && `sd-shell-${page.headers.get('x-specdesk-shell')}`;
      }),
    );
    return names.filter((n, i) => of[i] !== undefined && of[i] !== n);
  });
  ok(mixed.length === 0, 'a rolling upgrade never keeps files of two versions together');
  ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
} finally {
  await browser.close();
  for (const c of children) c.kill('SIGTERM');
  proxy.closeAllConnections();
  proxy.close();
  rmSync(dir, { recursive: true, force: true });
}
