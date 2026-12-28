// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Performance check (faz-9/07, D-128): an example app with data. BENCH_APP=purchasing (default): BENCH_COUNT purchase
 * orders (default 100 000, with lines) and as many suppliers (search, faz-16/05) on PostgreSQL (DATABASE_URL) or PGlite, served by
 * `specdesk serve` with the built UI. Measures list, filter, sort, report and form requests
 * (server round trip on localhost) and the first paint of a list page in Chromium, then
 * checks them against PROJECT.md §6. Writes bench-out/bench.md; exits 1 when a target is missed.
 * Needs `pnpm -s build` and the UI build (build:app) first.
 * BENCH_APP=helpdesk (faz-27/02): BENCH_COUNT tickets and customers with five history entries a
 * ticket, for the screens that came later (needs DATABASE_URL).
 * Usage: [BENCH_APP=helpdesk] [DATABASE_URL=postgres://...] [BENCH_COUNT=100000] node scripts/bench.mjs [port]
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const port = Number(process.argv[2] ?? 3200);
const base = `http://127.0.0.1:${port}`;
const api = `${base}/api/v1`;
const name = process.env.BENCH_APP ?? 'purchasing';
const app = `examples/${name}`;
const seeds = { purchasing: ['purchase_order', 'supplier'], helpdesk: ['ticket', 'customer'] }[
  name
];
const count = Number(process.env.BENCH_COUNT ?? 100_000);
const runs = Number(process.env.BENCH_RUNS ?? 20);
const TARGET_MS = 200;
const PAINT_MS = 1500;
const email = 'bench@example.com';
const password = 'bench-password';
const pg = process.env.DATABASE_URL;
const db = pg ? [] : ['--pglite', join(mkdtempSync(join(tmpdir(), 'specdesk-bench-')), 'db')];
const env = { ...process.env, SPECDESK_PASSWORD: password };
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args, ...db], {
    env,
    encoding: 'utf8',
  }).trim();
const step = (s) => console.log(`bench: ${s}`);

cli('db', 'apply', app);
cli('admin', 'init', app, '--email', email);
const t0 = Date.now();
for (const object of seeds)
  step(cli('data', 'seed', app, object, '--count', String(count), '--user', email));
if (name === 'helpdesk') {
  // Seeding writes no history; daily use does.
  const { createPgDb, sealAudit } = await import('../packages/core/dist/index.js');
  const sqlDb = createPgDb(pg);
  await sqlDb.exec(`INSERT INTO sd_core.audit
      (id, tenant_id, user_id, app, object, record_id, action, changes, at)
    SELECT gen_random_uuid(), t.tenant_id, t.created_by, 'helpdesk', 'ticket', t.id, 'update',
      '{"priority": ["low", "high"]}', t.created_at + n * interval '1 hour'
    FROM app_helpdesk.ticket t, generate_series(1, 5) n;
    UPDATE app_helpdesk.ticket SET status = 'closed', resolved_at = created_at - interval '1 year'
      * (1 + abs(hashtext(id::text)) % 3), from_name = 'Ada Lovelace ' || abs(hashtext(id::text)) % 5000;
    ANALYZE`);
  await sealAudit(sqlDb);
  await sqlDb.close();
}
const seedS = ((Date.now() - t0) / 1000).toFixed(0);

const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', app, ...db, '--port', String(port)],
  { env, stdio: ['ignore', 'ignore', 'inherit'] },
);
let browser;
const rows = [];
try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${api}/_health`)).ok) break;
    } catch {
      // not up yet
    }
    if (i > 300) throw new Error('server did not start');
    await new Promise((r) => setTimeout(r, 200));
  }
  const login = await fetch(`${api}/_auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const { data } = await login.json();
  const auth = { authorization: `Bearer ${data.token}` };
  /** `POST /path {json}`, or a path to GET. */
  const get = async (request) => {
    const [, path, sent] = /^(?:POST )?(\S+) ?(.*)$/.exec(request);
    const r = await fetch(
      `${api}${path}`,
      sent
        ? {
            method: 'POST',
            headers: { ...auth, 'content-type': 'application/json' },
            body: sent,
          }
        : { headers: auth },
    );
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    return r.json();
  };
  const main = seeds[0];
  const id = (await get(`/${main}?limit=1&sort=-created_at`)).data[0].id;
  const later = [
    ['list, first page', '/ticket?limit=50&sort=-created_at'],
    ['list with totals by status (board)', '/ticket/_aggregate?group=status'],
    [
      'queue (two sorts, a filter)',
      '/ticket?assigned_to[null]=true&sort=-priority,due_at&limit=50',
    ],
    ['report by category and month', '/_reports/ticket/monthly'],
    ['activity of the object', '/ticket/_timeline?limit=50'],
    ['activity of a record', `/ticket/${id}/_timeline?limit=50`],
    ['my work', '/_work'],
    ['deleted records', '/ticket/_deleted'],
    // Counts over every record of each object; an admin opens it now and then.
    ['keeping times, what would go', '/_admin/keeping', { target: 500 }],
    // Reads every record, its history and comments; an admin asks for it a few times a year.
    [
      'who is in the data',
      'POST /_admin/personal/find {"q":"lovelace 4711"}',
      { target: 3000, runs: 5 },
    ],
    ['search across the app', '/_search?q=printer'],
    ['form', `/ticket/${id}`],
  ];
  const cases =
    name === 'helpdesk'
      ? later
      : [
          ['list, first page', '/purchase_order?limit=50'],
          ['list, page 100', '/purchase_order?limit=50&offset=5000'],
          ['filter by status', '/purchase_order?status=approved&limit=50'],
          [
            'filter by date range',
            '/purchase_order?order_date[gte]=2026-01-01&order_date[lt]=2026-04-01&limit=50',
          ],
          ['sort by total', '/purchase_order?sort=-grand_total&limit=50'],
          ['sort by status (option order)', '/purchase_order?sort=status&limit=50'],
          ['text search', '/purchase_order?notes[like]=*iris*&limit=50'],
          // Search (faz-16/05): five search fields per supplier. The last value is the share of
          // `count` that must match: a search that finds nothing by mistake proves nothing.
          ['search, common word', '/supplier?q=iris&limit=50', [0.05, 0.1]],
          ['search, two words', '/supplier?q=iris%20example&limit=50', [0.05, 0.1]],
          [
            'search, one record',
            `/supplier?q=SUP-B${String(count / 2).padStart(7, '0')}`,
            [0, 0.001],
          ],
          ['search, every record', '/purchase_order?q=po-b&limit=50', [1, 1.01]],
          ['search, no match', '/supplier?q=zzqqxx&limit=50'],
          ['search across the app', '/_search?q=iris'],
          ['report (spend by supplier and month)', '/_reports/purchase_order/spend'],
          ['form (record with lines)', `/purchase_order/${id}`],
        ];
  for (const [title, path, more] of cases) {
    const share = Array.isArray(more) ? more : undefined;
    const { target = TARGET_MS, runs: times = runs } = more ?? {};
    for (let i = 0; i < 3; i++) await get(path); // warm up
    if (name === 'purchasing' && path.includes('q=')) {
      const r = await get(path);
      const n = path.startsWith('/_search')
        ? (r.data.find((g) => g.object === 'supplier')?.total ?? 0)
        : r.total;
      const [lo, hi] = share ?? (path.startsWith('/_search') ? [0.05, 0.1] : [0, 0]);
      if (n < lo * count || n > hi * count || (hi > 0 && n === 0))
        throw new Error(`${title}: ${n} hits, expected ${lo * count}–${hi * count}`);
    }
    const measure = async () => {
      const ms = [];
      for (let i = 0; i < times; i++) {
        const s = performance.now();
        await get(path);
        ms.push(performance.now() - s);
      }
      ms.sort((a, b) => a - b);
      const p50 = ms[Math.floor(ms.length / 2)];
      const p95 = ms[Math.min(ms.length - 1, Math.ceil(ms.length * 0.95) - 1)];
      step(`${title}: p50 ${p50.toFixed(0)} ms, p95 ${p95.toFixed(0)} ms`);
      return { p50, p95 };
    };
    let m = await measure();
    // Two stalls of the machine in 20 requests are a miss, and they hit another request every
    // time (faz-20/06). A miss is measured once more; slow code misses again. Both are reported.
    let label = title;
    if (m.p95 > target) {
      label = `${title} (second try; first p95 ${m.p95.toFixed(0)} ms)`;
      await new Promise((r) => setTimeout(r, 10_000));
      m = await measure();
    }
    rows.push({ name: label, ...m, target });
  }

  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Not any heading: the sign-in page has one too, and leaving it early drops the sign-in.
  await page.getByRole('button', { name: 'Sign out' }).waitFor();
  const paints = [];
  for (let i = 0; i < 3; i++) {
    const p = await ctx.newPage();
    const s = Date.now();
    await p.goto(`${base}/${main}`);
    await p.locator('tbody tr').nth(5).waitFor();
    const ready = Date.now() - s;
    const fcp = await p.evaluate(
      () => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1,
    );
    paints.push({ ready, fcp });
    await p.close();
  }
  const best = (k) => Math.min(...paints.map((p) => p[k]));
  rows.push({
    name: 'first contentful paint, list page',
    p50: best('fcp'),
    p95: NaN,
    target: PAINT_MS,
  });
  rows.push({
    name: 'list page with rows (browser)',
    p50: best('ready'),
    p95: NaN,
    target: PAINT_MS,
  });
  step(`browser: fcp ${best('fcp').toFixed(0)} ms, rows shown ${best('ready')} ms`);
} finally {
  await browser?.close();
  server.kill();
}

/** The p95 is held to the target (D-128); browser measures have one value. */
const missed = (r) => (Number.isNaN(r.p95) ? r.p50 : r.p95) > r.target;
const misses = rows.filter(missed);
const fmt = (n) => (Number.isNaN(n) ? '–' : `${n.toFixed(0)} ms`);
const report = [
  `# Benchmark — ${new Date().toISOString().slice(0, 10)}`,
  '',
  `${count.toLocaleString('en')} ${name === 'helpdesk' ? 'tickets with their history and as many customers' : 'purchase orders with lines and as many suppliers'} on ${pg ? 'PostgreSQL' : 'PGlite'}; seeded in ${seedS} s; ${runs} runs per request (localhost round trip).`,
  '',
  '| Measure | p50 | p95 | Target | Result |',
  '| --- | --- | --- | --- | --- |',
  ...rows.map(
    (r) =>
      `| ${r.name} | ${fmt(r.p50)} | ${fmt(r.p95)} | < ${r.target} ms | ${missed(r) ? 'MISS' : 'ok'} |`,
  ),
  '',
  misses.length ? `${misses.length} target(s) missed.` : 'All targets met.',
].join('\n');
mkdirSync('bench-out', { recursive: true });
writeFileSync(`bench-out/${name === 'purchasing' ? 'bench' : name}.md`, report + '\n');
console.log(report);
process.exit(misses.length ? 1 : 0);
