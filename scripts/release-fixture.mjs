// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Writes what an organisation has after some use of an older release (faz-27/01): its database as
 * SQL and its backup, for the upgrade tests. Usage, with a built checkout of that release:
 *   DATABASE_URL=postgres://… node scripts/release-fixture.mjs <checkout> <out dir> <version>
 * The database must be empty; pg_dump and psql must be on the PATH.
 */
import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [checkout, out, version] = process.argv.slice(2);
const bin = resolve(checkout, 'packages/cli/bin/specdesk.js');
const app = resolve(checkout, 'examples/purchasing');
const files = mkdtempSync(join(tmpdir(), 'specdesk-old-'));
const PORT = 3711;
const env = { ...process.env, SPECDESK_PASSWORD: 'old-password-1', FILES_DIR: files };
const cli = (...a) => execFileSync('node', [bin, ...a], { env, encoding: 'utf8' });
const idIn = (text) => /[0-9a-f]{8}-[0-9a-f-]{27}/.exec(text)[0];

cli('db', 'apply', app);
const tenant = idIn(
  cli('admin', 'init', app, '--email', 'old@example.test', '--tenant', 'Old Ltd'),
);
cli('admin', 'create-user', 'ann@example.test', '--name', 'Ann Approver');
cli('admin', 'add-member', tenant, 'ann@example.test', 'approver');
cli('admin', 'integration', 'add', tenant, 'shop', '--roles', 'buyer', '--read', 'supplier');

const server = spawn('node', [bin, 'serve', app, '--port', String(PORT)], {
  env,
  stdio: ['ignore', 'ignore', 'inherit'],
});
const base = `http://127.0.0.1:${PORT}/api/v1`;
for (let i = 0; ; i++) {
  if (
    await fetch(`${base}/_health`).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  if (i > 100) throw new Error('the server does not start');
  await new Promise((r) => setTimeout(r, 200));
}
async function as(email) {
  const call = async (method, path, body, type = 'application/json') => {
    const r = await fetch(base + path, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'content-type': type }),
      },
      ...(body === undefined ? {} : { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) }),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${path}: ${JSON.stringify(json)}`);
    return json.data;
  };
  let token;
  token = (await call('POST', '/_auth/login', { email, password: 'old-password-1' })).token;
  return call;
}
try {
  const old = await as('old@example.test');
  const ann = await as('ann@example.test');
  const supplier = await old('POST', '/supplier', {
    supplier_name: 'Müller & Söhne GmbH',
    email: 'info@mueller.test',
    address: 'Hafenstraße 1\n20457 Hamburg',
  });
  const items = [];
  for (const [item_code, item_name] of [
    ['BOLT-8', 'Bolt M8 "zinc"'],
    ['NUT-8', "Nut M8, 100 pcs' box"],
  ])
    items.push(await old('POST', '/item', { item_code, item_name, default_supplier: supplier.id }));
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  await old('POST', `/item/${items[0].id}/files/image?name=bolt.png`, png, 'image/png');
  // 0.2.0 could not put several files into one field on PostgreSQL (fixed in faz-20/04).
  await old('POST', '/purchase_request', {
    subject: 'Bolts for the workshop',
    lines: [{ item: items[0].id, qty: '10', note: 'soon' }],
  });
  const order = async (qty, price) =>
    old('POST', '/purchase_order', {
      supplier: supplier.id,
      delivery_date: '2030-01-31',
      lines: items.map((i, n) => ({ item: i.id, qty, price: `${price + n}.25`, tax_rate: 20 })),
    });
  const go = async (who, doc, name) =>
    who('POST', `/purchase_order/${doc.id}/_transition/${name}`, {
      version: (await who('GET', `/purchase_order/${doc.id}`)).version,
    });
  const received = await order('3', 10);
  for (const [who, name] of [
    [old, 'submit'],
    [ann, 'approve'],
    [old, 'send'],
    [old, 'receive'],
  ])
    await go(who, received, name);
  await go(old, await order('2.5', 40), 'submit');
  await order('1', 7);
  await old('DELETE', `/purchase_order/${(await order('1', 1)).id}`);
  await old('POST', '/_views/filters', {
    object: 'purchase_order',
    name: 'Big ones',
    query: 'grand_total[gte]=100&sort=-grand_total',
    shared: true,
  });
  await old('PATCH', '/_auth/me', { lang: 'tr' });
  await old('POST', '/_auth/keys', { name: 'script' });
} finally {
  server.kill();
  await new Promise((r) => server.on('exit', r));
}
cli('admin', 'backup', app, '--out', resolve(out, `release-${version}.sdbackup`));
// The tests read the file into PGlite, which has no pg_trgm; its search indexes are made again anyway.
execFileSync('psql', ['-qc', 'DROP EXTENSION IF EXISTS pg_trgm CASCADE', process.env.DATABASE_URL]);
const dump = execFileSync(
  'pg_dump',
  ['--inserts', '--no-owner', '--no-privileges', '--no-comments', process.env.DATABASE_URL],
  { encoding: 'utf8', maxBuffer: 1e8 },
);
// What psql reads and a driver does not, and settings that would stay in the connection.
const sql = dump
  .split('\n')
  .filter((l) => !/^(--|SET |\\|SELECT pg_catalog\.set_config)/.test(l))
  .join('\n')
  .replace(/\n{3,}/g, '\n\n');
writeFileSync(
  resolve(out, `release-${version}.sql`),
  `-- SPDX-License-Identifier: AGPL-3.0-or-later
-- A database written by specdesk ${version} for examples/purchasing (scripts/release-fixture.mjs).
-- As pg_dump has it: a function may come before the table it names.
SET check_function_bodies = false;
${sql}RESET check_function_bodies;
`,
);
console.log('written');
