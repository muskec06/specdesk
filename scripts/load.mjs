// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Many users at once (faz-21/04c): signed-in clients on one server process and PostgreSQL, over
 * the data of bench.mjs (seeded here when it is not there). Each client keeps a live stream and a
 * list on its screen, which it loads again like the web app does (model/live.ts), and between
 * pauses opens lists, records, searches and reports and saves. Afterwards every save must be there
 * once. Writes load-out/load.md; a lost or doubled write or a server error exits 1, a slow answer
 * does not. Needs `pnpm -s build`.
 * Usage: DATABASE_URL=postgres://... [LOAD_CLIENTS=10,50,200] [LOAD_SECONDS=45]
 *   [LOAD_PAUSE=5000] [BENCH_COUNT=100000] node scripts/load.mjs [port]
 */
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { clearInterval, setInterval } from 'node:timers';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { TextDecoder } from 'node:util';
import { createPgDb, createPlatform } from '../packages/core/dist/index.js';
import { LIVE_GAP, batcher } from '../packages/ui/dist/model/live.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('load: set DATABASE_URL to a PostgreSQL database');
const port = Number(process.argv[2] ?? 3700);
const base = `http://127.0.0.1:${port}`;
const api = `${base}/api/v1`;
const app = 'examples/purchasing';
const count = Number(process.env.BENCH_COUNT ?? 100_000);
const steps = (process.env.LOAD_CLIENTS ?? '10,50,200').split(',').map(Number);
const seconds = Number(process.env.LOAD_SECONDS ?? 45);
/** Average time a person looks before doing the next thing. */
const pause = Number(process.env.LOAD_PAUSE ?? 5000);
const email = 'bench@example.com';
const run = randomBytes(3).toString('hex');
const env = { ...process.env, SPECDESK_PASSWORD: 'bench-password', METRICS: 'true' };
const say = (s) => console.log(`load: ${s}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cli = (...args) =>
  execFileSync('node', ['packages/cli/bin/specdesk.js', ...args], { env, encoding: 'utf8' }).trim();

cli('db', 'apply', app);
const db = createPgDb(url);
const pf = createPlatform(db);
if (!(await pf.findUserByEmail(email))) {
  cli('admin', 'init', app, '--email', email);
  for (const o of ['purchase_order', 'supplier'])
    say(cli('data', 'seed', app, o, '--count', String(count), '--user', email));
}
const boss = await pf.findUserByEmail(email);
const tenant = (await pf.tenantsOf(boss.id))[0].id;
const tokens = [];
for (let i = 0; i < Math.max(...steps); i++) {
  const mail = `load-${i}@example.com`;
  const user = (await pf.findUserByEmail(mail)) ?? (await pf.createUser({ email: mail }));
  await pf.addMember(tenant, user.id, ['buyer']);
  tokens.push((await pf.issueToken(tenant, user.id, { kind: 'session' })).token);
}
await db.close();

const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', app, '--port', String(port)],
  { env, stdio: ['ignore', 'ignore', 'inherit'] },
);
let exited;
server.on('exit', (code, signal) => (exited = code ?? signal));

/** One request: its time and answer go to `out` under `name`; an error does not stop the client. */
async function call(out, token, name, method, path, body) {
  const s = performance.now();
  let status = 0;
  let json;
  try {
    const r = await fetch(`${api}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    status = r.status;
    json = await r.json();
  } catch (e) {
    json = { errors: [{ message: String(e?.cause ?? e) }] };
  }
  (out.ms[name] ??= []).push(performance.now() - s);
  // Two people saving the same record: the second is told, which is right.
  const target = json?.errors?.[0]?.target ?? '';
  if (status === 409 && method === 'PATCH' && target.startsWith('purchase_order')) out.conflicts++;
  else if (status < 200 || status > 299) {
    const why = `${name}: ${status} ${target} ${json?.errors?.[0]?.code ?? ''} ${json?.errors?.[0]?.message ?? ''}`;
    out.errors.set(why, (out.errors.get(why) ?? 0) + 1);
  }
  return { status, json };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const LISTS = [
  '/purchase_order?limit=50',
  '/purchase_order?status=approved&limit=50',
  '/purchase_order?sort=-grand_total&limit=50',
  '/purchase_order?limit=50&offset=5000',
  '/supplier?limit=50',
];
const WORDS = ['iris', 'cedar', 'iris%20example', 'zzqqxx'];

/** Saves that were answered with success. */
const inserted = new Map();
const updated = new Map();
let data;

async function client(token, n, until, wait, out) {
  const go = (...a) => call(out, token, ...a);
  let screen = pick(LISTS);
  const stream = new globalThis.AbortController();
  const live = batcher(
    (changes) => {
      const object = screen.slice(1).split('?')[0];
      if (changes.some((e) => e.object === object)) void go('list again (live)', 'GET', screen);
    },
    150,
    LIVE_GAP,
  );
  const follow = async () => {
    const r = await fetch(`${api}/_live`, {
      headers: { authorization: `Bearer ${token}` },
      signal: stream.signal,
    });
    const text = new TextDecoder();
    let rest = '';
    for await (const part of r.body) {
      const events = (rest + text.decode(part, { stream: true })).split('\n\n');
      rest = events.pop();
      for (const e of events) {
        const line = e.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        out.events++;
        const change = JSON.parse(line.slice(6));
        const sent = out.sent.get(change.id);
        if (sent) out.delay.push(performance.now() - sent);
        live.push(change);
      }
    }
  };
  const listening = follow().catch((e) => {
    if (!stream.signal.aborted) out.errors.set(`live: ${e}`, 1);
  });
  await sleep(Math.random() * wait);
  for (let i = 0; performance.now() < until; i++) {
    const x = Math.random();
    if (x < 0.4) {
      screen = pick(LISTS);
      await go('list', 'GET', screen);
    } else if (x < 0.65) await go('open a record', 'GET', `/purchase_order/${pick(data.orders)}`);
    else if (x < 0.75) await go('search', 'GET', `/supplier?q=${pick(WORDS)}&limit=50`);
    else if (x < 0.8) await go('search the app', 'GET', `/_search?q=${pick(WORDS)}`);
    else if (x < 0.83) await go('report', 'GET', '/_reports/purchase_order/spend');
    else if (x < 0.92) {
      const r = await go('new record', 'POST', '/purchase_order', {
        supplier: pick(data.suppliers),
        notes: `load-${run}-${n}-${i}`,
        lines: [1, 2].map(() => ({
          item: pick(data.items),
          qty: 1 + Math.floor(Math.random() * 9),
          price: 5 + Math.floor(Math.random() * 90),
        })),
      });
      if (r.status === 201) {
        inserted.set(r.json.data.id, r.json.data.record_name);
        out.sent.set(r.json.data.id, performance.now());
      }
    } else {
      const id = pick(data.shared);
      const now = await go('open a record', 'GET', `/purchase_order/${id}`);
      await sleep(Math.min(wait, 300) * Math.random());
      const version = now.json?.data?.version;
      const r = await go('change a record', 'PATCH', `/purchase_order/${id}`, {
        version,
        notes: `load-${run} change ${n}-${i}`,
      });
      if (r.status === 200) updated.set(id, (updated.get(id) ?? 0) + 1);
    }
    out.actions++;
    if (wait) await sleep(wait * (0.5 + Math.random()));
  }
  live.stop();
  stream.abort();
  await listening;
}

const metric = async (name) => {
  const text = await (await fetch(`${base}/metrics`)).text();
  return Number(new RegExp(`^${name} (.+)$`, 'm').exec(text)?.[1] ?? NaN);
};
const at = (ms, q) => ms[Math.min(ms.length - 1, Math.ceil(ms.length * q) - 1)] ?? NaN;
const quantiles = (list) => {
  const ms = [...list].sort((a, b) => a - b);
  return [at(ms, 0.5), at(ms, 0.95), at(ms, 1)];
};

async function measure(title, clients, wait) {
  const out = {
    ms: {},
    errors: new Map(),
    conflicts: 0,
    actions: 0,
    events: 0,
    sent: new Map(),
    delay: [],
  };
  const lag = monitorEventLoopDelay();
  lag.enable();
  const waits = [];
  const probe = setInterval(
    () =>
      void metric('specdesk_db_pool_connections\\{state="waiting"\\}').then(
        (n) => waits.push(n),
        () => undefined,
      ),
    1000,
  );
  const s = performance.now();
  const until = s + seconds * 1000;
  await Promise.all(tokens.slice(0, clients).map((t, n) => client(t, n, until, wait, out)));
  const took = (performance.now() - s) / 1000;
  clearInterval(probe);
  lag.disable();
  const all = Object.values(out.ms).flat();
  const [p50, p95, max] = quantiles(all);
  const row = {
    title,
    rate: all.length / took,
    p50,
    p95,
    max,
    conflicts: out.conflicts,
    failed: [...out.errors.values()].reduce((a, b) => a + b, 0),
    errors: out.errors,
    kinds: Object.entries(out.ms).map(([k, v]) => [k, v.length, ...quantiles(v)]),
    live: quantiles(out.delay),
    events: out.events,
    waiting: Math.max(0, ...waits),
    rss: (await metric('specdesk_process_resident_memory_bytes').catch(() => NaN)) / 1048576,
    lag: lag.percentile(95) / 1e6,
  };
  say(
    `${title}: ${row.rate.toFixed(0)} requests/s, p50 ${p50.toFixed(0)} ms, p95 ${p95.toFixed(0)} ms, ${row.failed} failed, ${row.conflicts} conflicts`,
  );
  for (const [k, n] of out.errors) say(`  ${n} × ${k}`);
  return row;
}

const rows = [];
const wrong = [];
const quiet = { ms: {}, errors: new Map(), conflicts: 0 };
const get = async (path) => (await call(quiet, tokens[0], 'check', 'GET', path)).json;
try {
  for (let i = 0; ; i++) {
    if (
      await fetch(`${api}/_health`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i > 150 || exited !== undefined) throw new Error('server did not start');
    await sleep(200);
  }
  const ids = async (path) => (await get(path)).data.map((r) => r.id);
  data = {
    orders: await ids('/purchase_order?limit=200&offset=3000'),
    // Seeded dates are random; a hook refuses to save a delivery before the order.
    shared: (await get('/purchase_order?limit=200&offset=9000')).data
      .filter((r) => !r.delivery_date || r.delivery_date >= r.order_date)
      .slice(0, 40)
      .map((r) => r.id),
    suppliers: await ids('/supplier?limit=100&active=true'),
    items: await ids('/item?limit=100'),
  };
  const before = new Map();
  for (const id of data.shared) before.set(id, (await get(`/purchase_order/${id}`)).data.version);

  for (const n of steps) {
    rows.push(await measure(`${n} people`, n, pause));
    await sleep(2000);
  }
  // Without pauses: the most this machine answers.
  rows.push(await measure('50 without a pause', Math.min(50, tokens.length), 0));

  // Every save that was answered is there once, and no other.
  for (const [id, version] of before) {
    const now = (await get(`/purchase_order/${id}`)).data.version;
    const expected = version + (updated.get(id) ?? 0);
    if (now !== expected) wrong.push(`${id} has version ${now}, expected ${expected}`);
  }
  const found = new Map();
  for (let offset = 0; ; offset += 200) {
    const page = await get(
      `/purchase_order?notes[like]=load-${run}-*&limit=200&offset=${offset}&sort=record_name`,
    );
    for (const r of page.data) found.set(r.id, r.record_name);
    if (page.data.length < 200) break;
  }
  for (const [id, name] of inserted)
    if (found.get(id) !== name) wrong.push(`${name} was answered but is not there`);
  if (found.size !== inserted.size)
    wrong.push(`${found.size} new records, ${inserted.size} answered`);
  if (new Set(found.values()).size !== found.size) wrong.push('a number was given twice');
  if (exited !== undefined) wrong.push(`the server stopped (${exited})`);
} finally {
  server.kill();
}

const f = (n) => (Number.isFinite(n) ? n.toFixed(0) : '–');
const failed = rows.reduce((n, r) => n + r.failed, 0);
const changes = [...updated.values()].reduce((a, b) => a + b, 0);
const last = rows.at(-2) ?? rows[0];
const report = [
  `# Load — ${new Date().toISOString().slice(0, 10)}`,
  '',
  `${count.toLocaleString('en')} orders and suppliers on PostgreSQL, one server process; server, database and clients share ${cpus().length} CPUs (${cpus()[0]?.model ?? '?'}). Each step ${seconds} s; a person does something every ${pause / 1000} s on average and keeps a list and a live stream open.`,
  '',
  '| Step | Requests/s | p50 | p95 | Slowest | Failed | Conflicts (409) | Live change p95 | Waiting for a connection | Server memory |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...rows.map(
    (r) =>
      `| ${r.title} | ${f(r.rate)} | ${f(r.p50)} ms | ${f(r.p95)} ms | ${f(r.max)} ms | ${r.failed} | ${r.conflicts} | ${f(r.live[1])} ms | ${r.waiting} | ${f(r.rss)} MB |`,
  ),
  '',
  `By request, ${last.title}:`,
  '',
  '| Request | Count | p50 | p95 | Slowest |',
  '| --- | --- | --- | --- | --- |',
  ...last.kinds.map(([k, n, a, b, c]) => `| ${k} | ${n} | ${f(a)} ms | ${f(b)} ms | ${f(c)} ms |`),
  '',
  ...rows.flatMap((r) => [...r.errors].map(([k, n]) => `- ${r.title}: ${n} × ${k}`)),
  `${inserted.size} new records and ${changes} changes: ${wrong.length ? wrong.slice(0, 10).join('; ') : 'each is there once'}. The clients' own delay: p95 ${f(Math.max(...rows.map((r) => r.lag)))} ms.`,
].join('\n');
mkdirSync('load-out', { recursive: true });
writeFileSync('load-out/load.md', report + '\n');
console.log(report);
process.exit(wrong.length || failed ? 1 : 0);
