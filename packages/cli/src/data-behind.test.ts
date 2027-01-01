// SPDX-License-Identifier: AGPL-3.0-or-later
/** Commands that write wait for `db apply`; columns left out by name (faz-46/03). */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { run } from './index.js';

it('refuses to write before the database has the fields of the spec', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'specdesk-behind-'));
  const app = join(dir, 'app');
  mkdirSync(join(app, 'objects'), { recursive: true });
  const db = ['--pglite', join(dir, 'db')];
  const spec = (more: string) =>
    writeFileSync(
      join(app, 'objects/tour.yaml'),
      `object: tour\ntitle_field: name\nfields:\n  name: text\n${more}permissions: { desk: all }\n`,
    );
  writeFileSync(join(app, 'app.yaml'), 'app: tours\n');
  spec('');
  const ok = async (...args: string[]) => {
    const r = await run(args);
    expect(r.code, r.stdout + r.stderr).toBe(0);
    return r.stdout;
  };
  await ok('db', 'apply', app, ...db);
  const tenant = /[0-9a-f-]{36}/.exec(await ok('admin', 'create-tenant', 'T', ...db))![0];
  await ok('admin', 'create-user', 'ann@x.test', ...db);
  await ok('admin', 'add-member', tenant, 'ann@x.test', 'desk', ...db);
  const as = ['--user', 'ann@x.test', ...db];
  const file = join(dir, 't.csv');
  writeFileSync(file, 'name,Agent\nAlps,Bo\n');
  expect((await run(['data', 'import', app, 'tour', file, ...as])).stdout).toMatch(
    /Agent IM001 no field 'Agent'/,
  );
  expect(await ok('data', 'import', app, 'tour', file, '--leave', 'agent', ...as)).toMatch(
    /1 inserted/,
  );
  spec('  days: int\n');
  for (const args of [
    ['import', app, 'tour', file, '--leave', 'Agent', '--dry-run'],
    ['insert', app, 'tour', '--values', '{"name":"Kars"}'],
    ['update', app, 'tour', 'Alps', '--values', '{"name":"Alp"}', '--dry-run'],
    ['undo', app, 'tour', 'last'],
  ]) {
    const r = await run(['data', ...args, ...as]);
    expect([r.code, r.stderr.split('\n')[0]]).toEqual([
      1,
      'the database is behind the spec: + column tour.days int8; nothing written',
    ]);
  }
  await ok('db', 'apply', app, ...db);
  await ok('data', 'insert', app, 'tour', '--values', '{"name":"Kars","days":3}', ...as);
}, 60_000);
