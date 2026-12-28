// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What live values cost (faz-33/06): 1,000 keys with one value a second each, sent through the
 * API, and 20 clients that follow all of them, on one server process and on two, beside people who
 * save records and without them; then a long run for the memory. Writes load-out/signals.md. A
 * request that fails, or a client that does not have the newest values in the end, exits 1; a goal
 * that is missed is named in the report, as it depends on the machine. Needs `pnpm -s build` and
 * Linux (processor time and memory come from /proc).
 * Usage: DATABASE_URL=postgres://.../<empty database> [SIGNAL_SECONDS=30] [SIGNAL_MINUTES=10]
 *   [SIGNAL_KEYS=1000] [SIGNAL_CLIENTS=20] node scripts/load-signals.mjs [port]
 */
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { TextDecoder } from 'node:util';
import { Worker } from 'node:worker_threads';
import { createPgDb, createPlatform, createRecordService } from '../packages/core/dist/index.js';
import { loadSpecDir } from '../packages/spec/dist/index.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('load-signals: set DATABASE_URL to an empty PostgreSQL database');
const port = Number(process.argv[2] ?? 3710);
const KEYS = Number(process.env.SIGNAL_KEYS ?? 1000);
const CLIENTS = Number(process.env.SIGNAL_CLIENTS ?? 20);
const seconds = Number(process.env.SIGNAL_SECONDS ?? 30);
const minutes = Number(process.env.SIGNAL_MINUTES ?? 10);
/** The values of a second come in so many requests, one after the other. */
const REQUESTS = 10;
/** People who save, and saves a second of all together. */
const SAVERS = 10;
const SAVES = 40;
const GOAL = { one: 500, two: 1000, core: 25, memory: 10, saves: 10 };

const say = (s) => console.log(`signals: ${s}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env, LOG_LEVEL: 'warn' };
const dir = mkdtempSync(join(tmpdir(), 'specdesk-load-signals-'));
mkdirSync(join(dir, 'objects'));
writeFileSync(
  join(dir, 'app.yaml'),
  `app: plant
roles: [chief, sensor]
signals:
  level: { type: int, of: tank, write: [sensor], every: 500ms, stale_after: 10s }
`,
);
writeFileSync(
  join(dir, 'objects/tank.yaml'),
  'object: tank\nfields: { name: text }\npermissions: { chief: all, sensor: [read] }\n',
);
writeFileSync(
  join(dir, 'objects/note.yaml'),
  'object: note\nfields: { body: text, tank: { type: link, to: tank } }\npermissions: { chief: all }\n',
);

execFileSync('node', ['packages/cli/bin/specdesk.js', 'db', 'apply', dir], { env });
const db = createPgDb(url);
const pf = createPlatform(db);
const tenantId = (await pf.createTenant('Plant')).id;
const session = async (name, role) => {
  const user = await pf.createUser({ email: `${name}-${Date.now()}@example.com` });
  await pf.addMember(tenantId, user.id, [role]);
  return (await pf.issueToken(tenantId, user.id, { kind: 'session' })).token;
};
const sensor = await session('sensor', 'sensor');
const people = [];
for (let i = 0; i < Math.max(CLIENTS, SAVERS); i++) people.push(await session(`p${i}`, 'chief'));
const records = createRecordService(db, (await loadSpecDir(dir)).model);
const keys = [];
for (let i = 0; i < KEYS; i++)
  keys.push((await records.insert({ tenantId }, 'tank', { name: `Tank ${i}` })).id);
await db.close();

const wrong = [];
const errors = new Map();
const failed = (what) => errors.set(what, (errors.get(what) ?? 0) + 1);

async function start(n) {
  const base = `http://127.0.0.1:${port + n}/api/v1`;
  const child = spawn(
    'node',
    ['packages/cli/bin/specdesk.js', 'serve', dir, '--api-only', '--port', String(port + n)],
    { env, stdio: ['ignore', 'ignore', 'inherit'] },
  );
  for (let i = 0; ; i++) {
    const up = await fetch(`${base}/_health`).then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    if (i > 150 || child.exitCode !== null) throw new Error('server did not start');
    await sleep(200);
  }
  return { base, pid: child.pid, child };
}
const running = [];

/** Processor seconds of a process so far. */
const used = ({ pid }) => {
  const f = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
  return (Number(f[11]) + Number(f[12])) / 100;
};
const memory = ({ pid }) =>
  Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) / 1024;

async function post(server, token, path, body) {
  const s = performance.now();
  try {
    const r = await fetch(server.base + path, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await r.json();
    if (!r.ok || json.errors) failed(`${path} ${r.status} ${JSON.stringify(json.errors?.[0])}`);
  } catch (e) {
    failed(`${path} ${String(e?.cause ?? e)}`);
  }
  return performance.now() - s;
}

/** Values are the time they were sent at, so that whoever gets one knows how long it took. */
const clock = () => Math.round(performance.now());
const sentLast = new Map();
/** Sends every key once a second until the answer is called. */
function source(server) {
  let on = true;
  const part = Math.ceil(KEYS / REQUESTS);
  const loop = (async () => {
    const from = performance.now();
    for (let i = 0; on; i++) {
      await sleep(from + (i * 1000) / REQUESTS - performance.now());
      const mine = keys.slice((i % REQUESTS) * part, ((i % REQUESTS) + 1) * part);
      const values = mine.map((key) => {
        const value = clock();
        sentLast.set(key, value);
        return { signal: 'level', key, value };
      });
      await post(server, sensor, '/_signals', { values });
    }
  })();
  return async () => {
    on = false;
    await loop;
  };
}

/** A client that follows all keys; delays go to `delay`, one place for each millisecond. */
function follow(server, token, out) {
  const stop = new globalThis.AbortController();
  const has = new Map();
  const done = (async () => {
    const r = await fetch(`${server.base}/_live?watch=level`, {
      headers: { authorization: `Bearer ${token}` },
      signal: stop.signal,
    });
    const text = new TextDecoder();
    let rest = '';
    for await (const part of r.body) {
      out.bytes += part.length;
      const events = (rest + text.decode(part, { stream: true })).split('\n\n');
      rest = events.pop();
      const now = performance.now();
      for (const e of events) {
        if (!e.includes('event: signal')) continue;
        const data = JSON.parse(e.slice(e.indexOf('data: ') + 6));
        for (const v of data.values) {
          has.set(v.key, v.value);
          // The first event tells what was there already.
          if (data.all) continue;
          out.values++;
          const ms = Math.min(out.delay.length - 1, Math.max(0, Math.round(now - v.value)));
          out.delay[ms]++;
        }
      }
    }
    if (!stop.signal.aborted) failed('a stream ended');
  })().catch((e) => {
    if (!stop.signal.aborted) failed(`stream: ${e}`);
  });
  return {
    has,
    stop: async () => {
      stop.abort();
      await done;
    },
  };
}

/**
 * People who save, at a pace that does not depend on how fast the answers are. They have a thread
 * of their own: reading what 20 clients get would make their clocks late.
 */
async function save(server, ms) {
  const worker = new Worker(new globalThis.URL('./load-signals-savers.mjs', import.meta.url), {
    workerData: { base: server.base, tokens: people.slice(0, SAVERS), keys, saves: SAVES, ms },
  });
  const [{ times, errors: bad }] = await once(worker, 'message');
  for (const e of bad) failed(e);
  return times.sort((x, y) => x - y);
}
const at = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * q) - 1)];
const atMs = (delay, q) => {
  const all = delay.reduce((a, b) => a + b, 0);
  let n = 0;
  return delay.findIndex((x) => (n += x) >= all * q);
};

/** One step; the clients are shared out among the servers, the source knows the first only. */
async function measure(title, servers, { signals = true, saves = false, time = seconds } = {}) {
  const outs = servers.map(() => ({ bytes: 0, values: 0, delay: new Array(20_000).fill(0) }));
  const clients = people
    .slice(0, CLIENTS)
    .map((t, i) => follow(servers[i % servers.length], t, outs[i % servers.length]));
  const quiet = signals ? source(servers[0]) : undefined;
  await sleep(2000);
  for (const o of outs) Object.assign(o, { bytes: 0, values: 0, delay: o.delay.fill(0) });
  const cpu = servers.map(used);
  const s = performance.now();
  const mem = [];
  const watching = (async () => {
    while (performance.now() - s < time * 1000) {
      mem.push(servers.map(memory));
      await sleep(Math.min(1000, s + time * 1000 - performance.now()));
    }
  })();
  const saved = saves ? await save(servers[0], time * 1000) : [];
  await watching;
  const took = (performance.now() - s) / 1000;
  const row = {
    title,
    core: servers.map((x, i) => ((used(x) - cpu[i]) / took) * 100),
    memory: mem.at(-1),
    mem,
    rate: outs.reduce((n, o) => n + o.values, 0) / took / CLIENTS,
    bytes: outs.reduce((n, o) => n + o.bytes, 0) / took / CLIENTS / 1024,
    delay: outs.map((o) => [0.5, 0.95, 0.99].map((q) => atMs(o.delay, q))),
    saves: saved.length ? [0.5, 0.95].map((q) => at(saved, q)) : undefined,
    mean: saved.reduce((a, b) => a + b, 0) / saved.length,
  };
  await quiet?.();
  await sleep(1500);
  if (signals)
    clients.forEach((c, i) => {
      const old = keys.filter((k) => c.has.get(k) !== sentLast.get(k)).length;
      if (old) wrong.push(`${title}: client ${i} has ${old} keys that are not the newest`);
    });
  for (const c of clients) await c.stop();
  say(
    `${title}: ${row.core.map((c) => `${c.toFixed(1)}%`).join(' and ')} of a core` +
      (signals ? `, p95 ${row.delay.map((d) => d[1]).join(' and ')} ms` : '') +
      (saves ? `, saves mean ${row.mean.toFixed(1)} ms` : ''),
  );
  return row;
}

const rows = [];
let long;
try {
  running.push(await start(0));
  const [one] = running;
  // Code that was never run is slow, for either kind of step.
  await measure('warm up', [one], { saves: true, time: Math.min(10, seconds) });
  rows.push(await measure('One process, nothing sent', [one], { signals: false }));
  rows.push(await measure('One process', [one]));
  // Twice each, by turns: the machine has moods.
  for (let i = 0; i < 2; i++) {
    rows.push(await measure('One process, only saves', [one], { signals: false, saves: true }));
    rows.push(await measure('One process with saves', [one], { saves: true }));
  }
  if (minutes)
    long = await measure(`One process, ${minutes} minutes`, [one], { time: minutes * 60 });
  running.push(await start(1));
  rows.push(await measure('Two processes', running));
  rows.push(await measure('Two processes with saves', running, { saves: true }));
  for (const s of running) if (s.child.exitCode !== null) wrong.push('a server stopped');
} finally {
  for (const s of running) s.child.kill();
  rmSync(dir, { recursive: true, force: true });
}

const f = (n, d = 0) => (Number.isFinite(n) ? n.toFixed(d) : '–');
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const p95 = (r) => Math.max(...r.delay.map((d) => d[1]));
const only = rows.filter((r) => r.title.endsWith('only saves'));
const beside = rows.filter((r) => r.title === 'One process with saves');
const mean = (list) => list.reduce((n, r) => n + r.mean, 0) / list.length;
const slower = (mean(beside) / mean(only) - 1) * 100;
const singles = rows.filter(
  (r) => r.title === 'One process' || r.title.startsWith('One process with'),
);
const doubles = rows.filter((r) => r.title.startsWith('Two'));
const goals = [
  ['p95 with one process', Math.max(...singles.map(p95)), GOAL.one, 'ms'],
  ['p95 across two', Math.max(...doubles.map(p95)), GOAL.two, 'ms'],
  ['processor of the values', rows[1].core[0], GOAL.core, '% of a core'],
  ['saves slower by', slower, GOAL.saves, '%'],
];
if (long) {
  const quarter = Math.floor(long.mem.length / 4);
  const early = middle(long.mem.slice(quarter, quarter * 2).map((m) => m[0]));
  const late = middle(long.mem.slice(-quarter).map((m) => m[0]));
  goals.push([
    `memory from the second to the last quarter of ${minutes} minutes (${f(early)} to ${f(late)} MB)`,
    (late / early - 1) * 100,
    GOAL.memory,
    '%',
  ]);
}
const both = (list, unit) => `${list.join(' / ')} ${unit}`;
const report = [
  `# Live values — ${new Date().toISOString().slice(0, 10)}`,
  '',
  `${KEYS.toLocaleString('en')} keys with one value a second each, in ${REQUESTS} requests a second; ${CLIENTS} clients follow all of them; ${SAVES} saves a second where there are saves. PostgreSQL; servers, database, source and clients share ${cpus().length} CPUs (${cpus()[0]?.model ?? '?'}). Each step ${seconds} s. With two processes the source sends to the first, and half of the clients are at each.`,
  '',
  '| Step | Processor (of a core) | Memory | Values a second at a client | For a client | Arrives p50 | p95 | p99 | Save p50 | p95 | mean |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...[...rows, ...(long ? [long] : [])].map((r) => {
    const sent = r.rate > 0;
    const d = (i) =>
      sent
        ? both(
            r.delay.map((x) => x[i]),
            'ms',
          )
        : '';
    const s = (n) => (r.saves ? `${f(n, 1)} ms` : '');
    return `| ${r.title} | ${both(
      r.core.map((c) => f(c, 1)),
      '%',
    )} | ${both(
      r.memory.map((m) => f(m)),
      'MB',
    )} | ${sent ? f(r.rate) : ''} | ${f(r.bytes, 1)} KB/s | ${d(0)} | ${d(1)} | ${d(2)} | ${s(r.saves?.[0])} | ${s(r.saves?.[1])} | ${s(r.mean)} |`;
  }),
  '',
  ...goals.map(
    ([what, n, most, unit]) =>
      `- ${n <= most ? 'met' : '**missed**'}: ${what} ${f(n, 1)} ${unit} (at most ${most})`,
  ),
  '',
  ...[...errors].map(([k, n]) => `- ${n} × ${k}`),
  wrong.length
    ? wrong.slice(0, 10).join('; ')
    : 'When the source stopped, every client had the newest value of every key.',
].join('\n');
mkdirSync('load-out', { recursive: true });
writeFileSync('load-out/signals.md', report + '\n');
console.log(report);
process.exit(wrong.length || errors.size ? 1 : 0);
