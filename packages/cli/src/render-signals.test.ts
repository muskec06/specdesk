// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from './index.js';
import { renderCommand } from './render.js';

const app = mkdtempSync(join(tmpdir(), 'specdesk-signals-'));
let server: http.Server;
let url = '';
const seen: string[] = [];

beforeAll(async () => {
  for (const d of ['objects', 'views']) mkdirSync(join(app, d));
  writeFileSync(
    join(app, 'app.yaml'),
    `app: plant
roles: [chief]
signals:
  heat: { type: decimal, unit: °C, of: machine, write: [chief], sample: [61.5, 72.25, 88] }
  queue: { type: int, read: [chief], write: [chief], stale_after: 1m }
`,
  );
  writeFileSync(
    join(app, 'objects/machine.yaml'),
    'object: machine\ntitle_field: name\nfields: { name: text }\npermissions: { chief: all }\n',
  );
  writeFileSync(
    join(app, 'views/_app.yaml'),
    `pages:
  home:
    type: dashboard
    blocks:
      - kpi: { signal: queue, key: desk, marks: { danger: '>10' } }
      - kpi: { signal: queue, key: door }
      - kpi: { signal: heat, filter: name=nobody }
      - chart: { signal: heat, chart: bar, limit: 3, marks: { danger: '>80', warning: '>60' } }
      - chart: { signal: queue, chart: line, key: desk }
  hall:
    type: dashboard
    filters: { which: { on: { machine: name } } }
    blocks:
      - kpi: { signal: queue, key: desk }
      - chart: { signal: heat, chart: bar }
`,
  );
  server = http.createServer((req, res) => {
    seen.push(`${req.url!} ${req.headers.authorization!}`);
    const v = { signal: 'queue', key: 'desk', value: 1200, at: 'x', age: 90_000, stale: true };
    const ok = req.headers.authorization === 'Bearer sdk_x';
    res.statusCode = ok ? 200 : 401;
    res.end(
      JSON.stringify(ok ? { data: [v] } : { errors: [{ code: 'AU001', message: 'token is bad' }] }),
    );
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe('render --text of signals (faz-33/04)', () => {
  it('shows samples, the same each time', async () => {
    const one = await run(['render', '--text', app, '/p/home']);
    expect(one.stdout).toMatch(/# Queue · desk: —\s*\(no value yet\)/);
    expect(one.stdout).toContain('# Heat: — (no such record)');
    const bars = one.stdout.slice(one.stdout.indexOf('## Heat (bar'));
    for (const text of ['! 61.5 °C', '!! 88 °C']) expect(bars).toContain(text);
    expect(bars).toContain('(2 more not shown)');
    expect((await run(['render', '--text', app, '/p/home'])).stdout).toBe(one.stdout);
  }, 60_000);

  it('says that a filter of the page does not reach live values of no records (faz-38/06)', async () => {
    const { stdout } = await run(['render', '--text', app, '/p/hall?which=nobody']);
    const [queue, heat] = stdout.slice(stdout.indexOf('# Queue')).split('## Heat');
    expect(queue).toContain('(not filtered by Name)');
    expect(heat).not.toContain('not filtered');
    expect((await run(['render', '--text', app, '/p/hall'])).stdout).not.toContain('not filtered');
  }, 60_000);

  it('asks a running server with --server', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-render-')), 'pg');
    await run(['db', 'apply', app, '--pglite', data]);
    const db = ['--pglite', data];
    const made = await run(['admin', 'create-tenant', 'Acme', ...db]);
    await run(['admin', 'create-user', 'rita@acme.test', ...db]);
    await run([
      'admin',
      'add-member',
      made.stdout.split(' ')[1]!,
      'rita@acme.test',
      'chief',
      ...db,
    ]);
    const args = ['--text', app, '/p/home', ...db, '--user', 'rita@acme.test', '--server'];
    const got = await renderCommand([...args, `${url}/`], { SPECDESK_TOKEN: 'sdk_x' });
    expect(got.stdout).toContain('# Queue · desk: !! 1,200 (1 min ago)');
    expect(got.stdout).toContain('# Queue · door: — (no value yet)');
    // The key may be a slip: which there are.
    expect(got.stdout).toContain('(keys there are: desk)');
    expect(new Set(seen)).toEqual(new Set(['/api/v1/_signals?signal=queue Bearer sdk_x']));
    const no = await renderCommand([...args, url], { SPECDESK_TOKEN: 'other' });
    expect(no.stdout).toContain('AU001 token is bad');
    expect((await renderCommand([...args, url], {})).stderr).toMatch(
      /needs an API key in SPECDESK/,
    );
    // Without a user all of it comes from the server, which does not know this key.
    const all = await renderCommand(['--text', app, '/p/home', '--server', url], {
      SPECDESK_TOKEN: 'x',
    });
    expect(all.stdout).toContain('AU001 token is bad');
  }, 60_000);
});
