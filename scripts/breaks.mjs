// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * When things break (faz-32/09, nightly): a PostgreSQL of its own and `specdesk serve` as people run
 * it. The connection is cut in the middle of a save, the server is killed during an upload, an import,
 * an upgrade and a backup, and the disk of the files and of the database is full. Each time: is what is
 * there whole, is it said in words, and does the work go on?
 * Needs `pnpm -s build`, the programs of PostgreSQL and the right to mount a small disk (root or sudo).
 * Usage: node scripts/breaks.mjs [case ...]
 */
import { Buffer } from 'node:buffer';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { chmodSync, utimesSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createPgDb, sql } from '../packages/core/dist/index.js';

const only = process.argv.slice(2);
const root = mkdtempSync(join(tmpdir(), 'specdesk-breaks-'));
chmodSync(root, 0o755);
const PG = '/usr/lib/postgresql';
const bin = join(PG, readdirSync(PG).sort().at(-1), 'bin');
const PGPORT = 5470;
const PORT = 4470;
const api = `http://127.0.0.1:${PORT}/api/v1`;
const asRoot = process.getuid() === 0;
const me = process.getuid();
const pgUser = asRoot ? Number(execFileSync('id', ['-u', 'postgres'])) : me;
/** As the user of the database: it does not run as root. */
const pg = (program, ...args) =>
  execFileSync(
    asRoot ? 'runuser' : join(bin, program),
    asRoot ? ['-u', 'postgres', '--', join(bin, program), ...args] : args,
    { stdio: 'ignore' },
  );
const sudo = (...args) =>
  asRoot ? execFileSync(args[0], args.slice(1)) : execFileSync('sudo', ['-n', ...args]);
const mounts = [];
const disk = (name, size, uid) => {
  const dir = join(root, name);
  mkdirSync(dir);
  sudo('mount', '-t', 'tmpfs', '-o', `size=${size},uid=${uid},mode=700`, 'tmpfs', dir);
  mounts.push(dir);
  return dir;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, ask, ms = 20_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const got = await ask();
    if (got) return got;
    if (Date.now() > end) throw new Error(`waited in vain for: ${what}`);
    await sleep(25);
  }
};
let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: ${detail}`}`);
  if (!ok) failed++;
};

// The app.
const app = join(root, 'app');
mkdirSync(join(app, 'objects'), { recursive: true });
writeFileSync(
  join(app, 'app.yaml'),
  'app: breaks\nroles: [clerk]\nsignals: { level: { type: int, read: [clerk], write: [clerk] } }\n',
);
const PAPER = `object: paper
title_field: title
fields:
  title: { type: text, required: true }
  note: { type: longtext }
  qty: { type: int }
  file: { type: attachment }
  lines: { type: table, fields: { text: { type: text } } }
permissions: { clerk: all }
`;
const spec = (more = '') =>
  writeFileSync(join(app, 'objects/paper.yaml'), PAPER.replace('  file:', `${more}  file:`));
spec();

const data = join(root, 'pg');
mkdirSync(data);
if (asRoot) execFileSync('chown', ['postgres', data]);
const pgStart = () =>
  pg(
    'pg_ctl',
    ...['-D', data, '-w', '-l', join(data, 'log'), '-o', `-p ${PGPORT} -k ${data}`, 'start'],
  );
const url = (db) => `postgres://postgres@127.0.0.1:${PGPORT}/${db}`;

const env = (db, more = {}) => ({
  ...process.env,
  DATABASE_URL: url(db),
  SPECDESK_PASSWORD: 'breaks-password-1',
  ...more,
});
const CLI = resolve('packages/cli/bin/specdesk.js');
const cli = (db, ...args) => {
  const r = spawnSync('node', [CLI, ...args], { env: env(db), encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}`.trim() };
};
/** A database with the app in it, a connection of ours, and what the server needs. */
const EMAIL = 'clerk@example.test';
async function fresh(db, tablespace) {
  const main = createPgDb(url('postgres'));
  await main.exec(`CREATE DATABASE ${db}${tablespace ? ` TABLESPACE ${tablespace}` : ''}`);
  await main.close();
  const r = cli(db, 'db', 'apply', app);
  if (r.code) throw new Error(r.out);
  const i = cli(db, 'admin', 'init', app, '--email', EMAIL);
  if (i.code) throw new Error(i.out);
}
const servers = new Set();
async function serve(db, more = {}, port = PORT) {
  const api = `http://127.0.0.1:${port}/api/v1`;
  const files = join(root, `files-${db}`);
  const log = [];
  const child = spawn('node', [CLI, 'serve', app, '--api-only', '--port', `${port}`], {
    env: env(db, { FILES_DIR: files, ...more }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => log.push(String(d)));
  const s = { child, files: more.FILES_DIR ?? files, log, dead: false };
  child.on('exit', () => (s.dead = true));
  servers.add(s);
  await until('the server', async () => {
    if (s.dead) throw new Error(`the server did not start: ${log.join('')}`);
    return fetch(`${api}/_health`).then(
      (r) => r.ok,
      () => false,
    );
  });
  const signIn = await fetch(`${api}/_auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: 'breaks-password-1' }),
  }).then((r) => r.json());
  s.token = signIn.data?.token ?? signIn.token;
  s.call = async (method, path, body, type = 'application/json') => {
    try {
      const r = await fetch(`${api}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${s.token}`,
          ...(body === undefined ? {} : { 'content-type': type }),
        },
        body: body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body),
      });
      const text = await r.text();
      const json = text.startsWith('{') ? JSON.parse(text) : {};
      return { status: r.status, data: json.data, code: json.errors?.[0]?.code, json };
    } catch (e) {
      return { status: 0, code: String(e.cause ?? e) };
    }
  };
  s.stop = async (signal = 'SIGTERM') => {
    child.kill(signal);
    await until('the end of the server', () => s.dead);
    servers.delete(s);
  };
  return s;
}
/** The files of records the server keeps, wherever in its folder; half written ones too. */
const kept = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && !f.parentPath.includes('_pending'))
        .map((f) => f.name)
    : [];
/** Everything that writes to the history waits: a save stands in its middle. */
async function held(db, run) {
  const own = createPgDb(url(db));
  const watch = createPgDb(url(db));
  try {
    await own.transaction(async (tx) => {
      await tx.exec('LOCK TABLE sd_core.audit_heads IN ACCESS EXCLUSIVE MODE');
      const waiting = () =>
        until('a save that waits', async () => {
          const [r] = await watch.query(sql`SELECT pid FROM pg_stat_activity
            WHERE wait_event_type = 'Lock' AND datname = current_database()`);
          return r?.pid;
        });
      await run(waiting, watch);
    });
  } finally {
    await own.close().catch(() => undefined);
    await watch.close().catch(() => undefined);
  }
}
const rows = async (db, q) => {
  const d = createPgDb(url(db));
  try {
    return await d.query(q);
  } finally {
    await d.close();
  }
};
const papers = async (db) =>
  (await rows(db, sql`SELECT count(*)::int AS n FROM app_breaks.paper`))[0].n;

const CASES = {
  /** Many ask for the largest answers and read nothing (faz-34/08). */
  async unread() {
    await fresh('unread');
    // The process picks up its garbage when we say so: only what is held counts.
    const sweep = join(root, 'sweep.cjs');
    writeFileSync(
      sweep,
      `require('node:v8').setFlagsFromString('--expose_gc');
      const gc = require('node:vm').runInNewContext('gc');
      process.on('SIGUSR2', () => {
        gc(), gc();
        const m = process.memoryUsage();
        console.error('HELD ' + (m.heapUsed + m.external + m.arrayBuffers));
      });`,
    );
    const s = await serve('unread', { NODE_OPTIONS: `--require=${sweep}` });
    await s.call('POST', '/paper', { title: 'first' });
    // 500 rows of 16 KB: eight megabytes an answer. The system takes four of a connection itself.
    await rows(
      'unread',
      sql`INSERT INTO app_breaks.paper (id, tenant_id, record_name, title, note)
        SELECT gen_random_uuid(), tenant_id, 'P-' || i, 'n' || i, repeat('abcdefgh', 2048)
        FROM app_breaks.paper, generate_series(1, 3000) i`,
    );
    const memory = () =>
      Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${s.child.pid}/status`, 'utf8'))[1]) / 1024;
    const path = (i) => (i % 3 ? 'limit=500' : `format=${i % 2 ? 'csv' : 'json'}`);
    // Warm: what the process keeps after its first large answers is not what waits. One after the
    // other, or this would already be the crowd that is measured.
    for (let i = 0; i < 20; i++) await s.call('GET', `/paper?${path(i)}`);
    // Of the process as a whole the system may see 500 MB more or less: pages not given back yet.
    const held = async () => {
      const seen = s.log.length;
      s.child.kill('SIGUSR2');
      const line = await until('its memory', () => /HELD (\d+)/.exec(s.log.slice(seen).join('')));
      return Number(line[1]) / 1024 / 1024;
    };
    const held0 = await held();
    const before = memory();
    let [most, mostHeld] = [0, 0];
    const ask = (what) => {
      const c = connect(PORT, '127.0.0.1');
      c.on('error', () => undefined);
      c.write(
        `GET /api/v1/paper?${what} HTTP/1.1\r\nhost: x\r\nauthorization: Bearer ${s.token}\r\n\r\n`,
      );
      c.pause();
      return c;
    };
    const all = Array.from({ length: 150 }, (_, i) => ask(path(i)));
    const from = Date.now();
    while (Date.now() - from < 12_000) {
      await new Promise((r) => setTimeout(r, 200));
      most = Math.max(most, memory());
      mostHeld = Math.max(mostHeld, await held());
    }
    const [waits, peak, seen] = [(await held()) - held0, mostHeld - held0, most - before].map(
      Math.round,
    );
    console.log(
      `   ${waits} MB more than ${Math.round(held0)} MB held while they wait, ${peak} at most; the system saw ${seen}`,
    );
    // Without limits: 4200 MB, for as long as they stay.
    check('150 that read nothing leave the memory', waits < 200, `${waits} MB`);
    // The work of eight at once comes and goes. What the system sees has garbage in it, and depends
    // on when it is collected.
    check('nor does their work fill it', peak < 400, `${peak} MB`);
    const next = await Promise.all(
      Array.from({ length: 20 }, () => s.call('GET', '/paper?limit=500')),
    );
    check(
      'more are refused in words',
      next.some((r) => r.status === 429 && r.code === 'AP009'),
      next.map((r) => r.status).join(),
    );
    check('the server goes on', !s.dead, s.log.slice(-3).join(''));
    // Nobody read for a while: their connections end, and the person is served again.
    const ok = await until(
      'an answer',
      async () => (await s.call('GET', '/paper?limit=500')).status === 200,
      90_000,
    ).catch(() => false);
    check('their connections end after a minute', ok);
    for (const c of all) c.destroy();
    const whole = await fetch(`${api}/paper?format=csv`, {
      headers: { authorization: `Bearer ${s.token}` },
    }).then((r) => r.text());
    check(
      'an export that is read is whole',
      whole.trim().split('\n').length === 3002,
      whole.length,
    );
  },

  /** A query that takes too long is stopped, and that is said (faz-34/08). */
  async slow() {
    await fresh('slow');
    const s = await serve('slow', { QUERY_TIMEOUT: '1' });
    const p = (await s.call('POST', '/paper', { title: 'a' })).data;
    const own = createPgDb(url('slow'));
    try {
      await own.transaction(async (tx) => {
        await tx.exec('LOCK TABLE app_breaks.paper IN ACCESS EXCLUSIVE MODE');
        const t0 = Date.now();
        const [list, save] = await Promise.all([
          s.call('GET', '/paper'),
          s.call('PATCH', `/paper/${p.id}`, { title: 'b', version: p.version }),
        ]);
        const ms = Date.now() - t0;
        check(
          'a list that waits is stopped',
          list.status === 504 && list.code === 'AP504',
          list.code,
        );
        check('a save too', save.status === 504 && save.code === 'AP504', save.code);
        check('after the time that was set', ms > 900 && ms < 4000, `${ms} ms`);
      });
      const now = (await s.call('GET', `/paper/${p.id}`)).data;
      check('nothing of it was saved', now.title === 'a' && now.version === p.version, now.title);
      // An export has ten times that: it waits, and goes on when the lock is gone.
      let csv;
      await own.transaction(async (tx) => {
        await tx.exec('LOCK TABLE app_breaks.paper IN ACCESS EXCLUSIVE MODE');
        csv = s.call('GET', '/paper?format=csv');
        await new Promise((r) => setTimeout(r, 2500));
      });
      check('an export has longer', (await csv).status === 200, (await csv).code);
    } finally {
      await own.close();
    }
    check('the server goes on', !s.dead, s.log.slice(-3).join(''));
  },

  async signals() {
    await fresh('sig');
    const a = await serve('sig');
    const b = await serve('sig', {}, PORT + 1);
    const send = (s, key, value) =>
      s.call('POST', '/_signals', { values: [{ signal: 'level', key, value }] });
    const seen = async (s) =>
      ((await s.call('GET', '/_signals')).data ?? []).map((r) => `${r.key}=${r.value}`).join();
    const show = async (what, want, ...of) => {
      const right = async () => (await Promise.all(of.map(seen))).every((x) => x === want);
      const ok = await until(want, right).catch(() => false);
      check(what, ok, (await Promise.all(of.map(seen))).join(' | '));
    };
    await send(a, 'x', 1);
    await send(b, 'y', 2);
    await show('two servers show the same values', 'x=1,y=2', a, b);
    // The connections that listen; what is sent before they are back must not be lost.
    const cut = await rows(
      'sig',
      sql`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE datname = 'sig' AND query = 'LISTEN specdesk_signals'`,
    );
    check('both were listening', cut.length === 2, cut.length);
    await send(a, 'x', 3);
    await send(b, 'z', 4);
    await show('they find each other again', 'x=3,y=2,z=4', a, b);
    pg('pg_ctl', '-D', data, '-m', 'immediate', '-w', 'stop');
    const no = await send(a, 'x', 5);
    check('without a database sending says so', no.status === 503 && no.code === 'AP503', no.code);
    pgStart();
    await show('the values are there when it is back', 'x=3,y=2,z=4', a, b);
    await until('sending', async () => (await send(b, 'x', 6)).status === 200);
    await show('and go on', 'x=6,y=2,z=4', a, b);
    await a.stop();
    const c = await serve('sig');
    await show('a server that starts later has them too', 'x=6,y=2,z=4', c);
    const [t] = await rows(
      'sig',
      // The one of alerts knows who was told, the one of silence who wants quiet, the one of notices when; none the values.
      sql`SELECT count(*)::int AS n, (SELECT count(*)::int FROM sd_core.signal_alerts) AS told
        FROM information_schema.tables
        WHERE table_name LIKE '%signal%' AND table_name NOT IN
          ('signal_alerts', 'signal_silence', 'signal_key_silence', 'signal_notices')`,
    );
    check('no table holds them', t.n === 0 && t.told === 0, `${t.n} ${t.told}`);
    await b.stop();
    await c.stop();
  },

  async connection() {
    await fresh('conn');
    const s = await serve('conn');
    const { data: p } = await s.call('POST', '/paper', { title: 'before' });
    let change;
    await held('conn', async (waiting, watch) => {
      change = s.call('PATCH', `/paper/${p.id}`, {
        version: p.version,
        title: 'half',
        lines: [{ text: 'x' }],
      });
      const pid = await waiting();
      await watch.query(sql`SELECT pg_terminate_backend(${pid})`);
      change = await change;
    });
    check('a save whose connection is cut says so', change.status === 503, change.code);
    check('and why in its code', change.code === 'AP503', change.code);
    check('the server goes on', !s.dead, s.log.slice(-3).join(''));
    if (s.dead) return;
    const now = (await s.call('GET', `/paper/${p.id}`)).data;
    check(
      'nothing of the save is there',
      now?.title === 'before' && !now.lines.length && now.version === p.version,
      JSON.stringify(now),
    );
    // Connections that nobody uses at that time.
    await rows(
      'conn',
      sql`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE datname = 'conn' AND pid <> pg_backend_pid()`,
    );
    await sleep(300);
    check('idle connections that are cut do no harm', !s.dead, s.log.slice(-3).join(''));
    if (s.dead) return;
    const again = await s.call('PATCH', `/paper/${p.id}`, { version: p.version, title: 'after' });
    check('the same save works afterwards', again.status === 200, again.code);
    // An upload in the same place: its file does not stay.
    let up;
    await held('conn', async (waiting, watch) => {
      up = s.call('POST', `/paper/${p.id}/files/file?name=a.txt`, Buffer.from('a'), 'text/plain');
      await watch.query(sql`SELECT pg_terminate_backend(${await waiting()})`);
      up = await up;
    });
    check('an upload that is cut says so', up.status === 503, up.code);
    check('its file is gone', !kept(s.files).length, kept(s.files).join());
    await s.stop();
    const v = cli('conn', 'db', 'verify');
    check('the history fits', v.code === 0, v.out);
  },

  async database() {
    await fresh('gone');
    const s = await serve('gone');
    const { data: p } = await s.call('POST', '/paper', { title: 'before' });
    let change;
    await held('gone', async (waiting) => {
      change = s.call('PATCH', `/paper/${p.id}`, { version: p.version, title: 'half' });
      await waiting();
      pg('pg_ctl', '-D', data, '-m', 'immediate', '-w', 'stop');
      change = await change;
    }).catch(() => undefined);
    check('a save while the database ends says so', change.status === 503, change.code);
    check('the server goes on without it', !s.dead, s.log.slice(-3).join(''));
    if (s.dead) return pgStart();
    const health = await s.call('GET', '/_health');
    check(
      'health tells it',
      health.status === 503 && health.json.database === 'unreachable',
      health.status,
    );
    const list = await s.call('GET', '/paper');
    check('every request says so', list.status === 503 && list.code === 'AP503', list.code);
    pgStart();
    await until('the database', async () => (await s.call('GET', '/_health')).status === 200);
    const again = await s.call('PATCH', `/paper/${p.id}`, { version: p.version, title: 'after' });
    check('it goes on by itself when the database is back', again.status === 200, again.code);
    await s.stop();
  },

  async upload() {
    await fresh('upl');
    let s = await serve('upl');
    const { data: p } = await s.call('POST', '/paper', { title: 'x' });
    await s.call('POST', `/paper/${p.id}/files/file?name=a.txt`, Buffer.from('a'), 'text/plain');
    const [first] = kept(s.files);
    await held('upl', async (waiting) => {
      void s.call('POST', `/paper/${p.id}/files/file?name=b.txt`, Buffer.from('b'), 'text/plain');
      await waiting();
      await s.stop('SIGKILL');
    });
    // The server looks after what an hour ago was not finished.
    const pending = join(s.files, '_pending');
    const old = new Date(Date.now() - 2 * 3600_000);
    for (const f of existsSync(pending) ? readdirSync(pending) : [])
      utimesSync(join(pending, f), old, old);
    s = await serve('upl');
    const left = await until(
      'the file without a record to go',
      () => kept(s.files).length === 1,
      5000,
    )
      .then(() => kept(s.files))
      .catch(() => kept(s.files));
    check(
      'a file whose record was never saved goes, the other stays',
      left.length === 1 && left[0] === first,
      left.join(),
    );
    const got = await fetch(`${api}/paper/${p.id}/files/file`, {
      headers: { authorization: `Bearer ${s.token}` },
    });
    check('the file from before is there', (await got.text()) === 'a', got.status);
    await s.stop();
  },

  async import() {
    await fresh('imp');
    let s = await serve('imp');
    const N = 4000;
    const body = Buffer.from(
      `title,qty\n${Array.from({ length: N }, (_, i) => `Paper ${i},${i}\n`).join('')}`,
    );
    const send = () => s.call('POST', '/paper/_import?file=papers.csv', body, 'text/csv');
    const going = send();
    await until('the import to write', async () => {
      const [r] = await rows(
        'imp',
        sql`SELECT 1 AS x FROM pg_stat_activity
        WHERE datname = 'imp' AND xact_start < now() - interval '400 milliseconds'`,
      );
      return r;
    });
    await s.stop('SIGKILL');
    const cut = await going;
    check('the import was cut', cut.status === 0, cut.status);
    s = await serve('imp');
    check('nothing of it is there', (await papers('imp')) === 0, await papers('imp'));
    const list = await s.call('GET', '/paper/_imports');
    check('nor in the list of imports', list.data.length === 0, JSON.stringify(list.data));
    const again = await send();
    check(
      'the same file goes in afterwards, whole',
      again.status === 200 && (await papers('imp')) === N,
      `${again.status} ${again.code} ${await papers('imp')}`,
    );
    await s.stop();
  },

  async upgrade() {
    await fresh('upg');
    await rows(
      'upg',
      sql`INSERT INTO app_breaks.paper (id, tenant_id, record_name, title, qty)
        SELECT gen_random_uuid(), (SELECT id FROM sd_core.tenants), 'P-' || n, 'x', n
        FROM generate_series(1, 60000) n`,
    );
    const before = cli('upg', 'db', 'plan', app).out;
    spec('  twice: { type: int, computed: qty * 2 }\n');
    const planned = cli('upg', 'db', 'plan', app).out;
    const child = spawn('node', [CLI, 'db', 'apply', app], { env: env('upg'), stdio: 'ignore' });
    await until('the upgrade to work', async () => {
      const [r] = await rows(
        'upg',
        sql`SELECT 1 AS x FROM pg_stat_activity
        WHERE datname = 'upg' AND xact_start < now() - interval '300 milliseconds'
          AND query ILIKE '%twice%'`,
      );
      return r;
    });
    child.kill('SIGKILL');
    await until('the database to notice', async () => {
      const [r] = await rows(
        'upg',
        sql`SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = 'upg' AND pid <> pg_backend_pid() AND state IS NOT NULL`,
      );
      return r.n === 0;
    });
    const still = cli('upg', 'db', 'plan', app).out;
    check(
      'an upgrade that was killed left nothing',
      still === planned && planned !== before,
      still,
    );
    const done = cli('upg', 'db', 'apply', app);
    const [n] = await rows(
      'upg',
      sql`SELECT count(*) FILTER (WHERE twice = qty * 2)::int AS n FROM app_breaks.paper`,
    );
    check('it goes through afterwards', done.code === 0 && n.n === 60000, `${done.out} ${n.n}`);
    spec();
  },

  async backup() {
    await fresh('bak');
    await rows(
      'bak',
      sql`INSERT INTO app_breaks.paper (id, tenant_id, record_name, title, note)
        SELECT gen_random_uuid(), (SELECT id FROM sd_core.tenants), 'P-' || n, 'x',
          (SELECT string_agg(md5(n::text || i), '') FROM generate_series(1, 30) i)
        FROM generate_series(1, 40000) n`,
    );
    const file = join(root, 'good.sdbackup');
    const first = cli('bak', 'admin', 'backup', app, '--out', file);
    if (first.code) throw new Error(first.out);
    const good = readFileSync(file);
    const child = spawn('node', [CLI, 'admin', 'backup', app, '--out', file], {
      env: env('bak'),
      stdio: 'ignore',
    });
    const size = () =>
      readdirSync(root, { withFileTypes: true }).some(
        (f) =>
          f.isFile() &&
          f.name.startsWith('good.sdbackup') &&
          (f.name.endsWith('.partial') || !readFileSync(file).equals(good)),
      );
    await until('the backup to write', size);
    child.kill('SIGKILL');
    await sleep(200);
    check('a backup that was killed leaves the one before', readFileSync(file).equals(good));
    const again = cli('bak', 'admin', 'backup', app, '--out', file);
    const left = readdirSync(root).filter((f) => f.endsWith('.partial'));
    check(
      'the next one works and leaves no half file',
      again.code === 0 && !left.length,
      left.join(),
    );
    // A disk with no room for it.
    const small = disk('small', '1m', me);
    const full = cli('bak', 'admin', 'backup', app, '--out', join(small, 'x.sdbackup'));
    check(
      'a full disk is said in a line',
      full.code === 1 && /no room/.test(full.out) && !/\n\s+at /.test(full.out),
      full.out,
    );
    check('and leaves no file', !readdirSync(small).length, readdirSync(small).join());
  },

  async files() {
    await fresh('fil');
    const dir = disk('files', '6m', me);
    const s = await serve('fil', { FILES_DIR: dir });
    const up = (id, n) =>
      s.call('POST', `/paper/${id}/files/file?name=${n}.bin`, Buffer.alloc(4_000_000, n), 'x/y');
    const { data: a } = await s.call('POST', '/paper', { title: 'a' });
    const { data: b } = await s.call('POST', '/paper', { title: 'b' });
    check('a file fits', (await up(a.id, 1)).status === 201);
    const no = await up(b.id, 2);
    check('the next does not, and that is said', no.status === 507 && no.code === 'AP507', no.code);
    const now = (await s.call('GET', `/paper/${b.id}`)).data;
    check('the record has no file', now.file === null && now.version === b.version);
    check('nor has the disk half of one', kept(dir).length === 1, kept(dir).join());
    const health = await s.call('GET', '/_health');
    check('health tells it', health.json.files === 'no room', JSON.stringify(health.json));
    check('the log too', /ENOSPC|no room/.test(s.log.join('')));
    check(
      'records are saved without a file',
      (await s.call('POST', '/paper', { title: 'c' })).status === 201,
    );
    const gone = await s.call('DELETE', `/paper/${a.id}/files/file`);
    check('a file can go from a full disk', gone.status === 200, gone.code);
    check('and then there is room', (await up(b.id, 3)).status === 201);
    await s.stop();
  },

  async full() {
    const dir = disk('dbdisk', '60m', pgUser);
    const main = createPgDb(url('postgres'));
    await main.exec(`CREATE TABLESPACE small LOCATION '${dir}'`);
    await main.close();
    await fresh('ful', 'small');
    const s = await serve('ful');
    const note = Array.from({ length: 20_000 }, (_, i) => (i * 2654435761).toString(36)).join('');
    let saved = 0;
    let no;
    for (let i = 0; i < 2000 && !no; i++) {
      const r = await s.call('POST', '/paper', { title: `t${i}`, note });
      if (r.status === 201) saved++;
      else no = r;
    }
    check('a full database says so', no?.status === 507 && no.code === 'AP507', no?.code);
    const health = await s.call('GET', '/_health');
    check('health tells it', health.json.database === 'no room', JSON.stringify(health.json));
    const read = await s.call('GET', '/paper?limit=1');
    // Over an open connection. A new one may be refused already (deploy.md); then it says why.
    check(
      'reading goes on, or says why not',
      read.status === 200 ? read.data.length === 1 : read.status === 507 && read.code === 'AP507',
      `${read.status} ${read.code}`,
    );
    // PostgreSQL drops this file now and then; without room to write it anew nobody new gets in.
    for (const f of readdirSync(dir, { recursive: true }))
      if (f.endsWith('pg_internal.init')) rmSync(join(dir, f));
    try {
      writeFileSync(join(dir, 'ballast'), Buffer.alloc(60_000_000));
    } catch {
      // What fits is in it: now there is no room at all.
    }
    const late = cli('ful', 'db', 'verify');
    check(
      'a new connection that is refused for it says why',
      late.code === 1 && /^no room/.test(late.out) && !/\n\s+at /.test(late.out),
      late.out,
    );
    sudo('mount', '-o', 'remount,size=200m', dir);
    const there = await papers('ful');
    check('every record is whole or not there', there === saved, `${there} of ${saved}`);
    const after = await s.call('POST', '/paper', { title: 'after', note });
    check('with room again it saves', after.status === 201, after.code);
    const well = await until(
      'health to be well',
      async () => (await s.call('GET', '/_health')).json.status === 'ok',
    ).catch(() => false);
    check('and health is well', well);
    await s.stop();
    const v = cli('ful', 'db', 'verify');
    check('the history fits', v.code === 0, v.out);
  },
};

try {
  pg('initdb', '-D', data, '-A', 'trust', '-E', 'UTF8', '--locale=C.UTF-8', '-U', 'postgres');
  pgStart();
  for (const [name, run] of Object.entries(CASES)) {
    if (only.length && !only.includes(name)) continue;
    console.log(`-- ${name}`);
    const t0 = Date.now();
    try {
      await run();
    } catch (e) {
      check(`${name} ran`, false, e.stack);
    }
    for (const s of servers) await s.stop('SIGKILL');
    console.log(`   ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
} finally {
  for (const s of servers) s.child.kill('SIGKILL');
  try {
    pg('pg_ctl', '-D', data, '-m', 'immediate', '-w', 'stop');
  } catch {
    // It did not run.
  }
  for (const m of mounts) sudo('umount', '-l', m);
  rmSync(root, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
