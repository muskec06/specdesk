// SPDX-License-Identifier: AGPL-3.0-or-later
/** One step and one file of a record from the command line, and screens of a server (faz-35/06). */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createPgliteDb, createPlatform, createRecordService, memoryStore } from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { beforeAll, describe, expect, it } from 'vitest';
import { dataCommand } from './data.js';
import { run } from './index.js';
import { renderCommand } from './render.js';

const APP = resolve(import.meta.dirname, '../../../examples/workshop');
const tmp = mkdtempSync(join(tmpdir(), 'specdesk-record-'));
const data = join(tmp, 'pg');
const db = ['--pglite', data];
const png = join(tmp, 'lathe.png');
let model: SpecModel;
let tenantId = '';
let fault = '';
let machine = '';

beforeAll(async () => {
  writeFileSync(
    png,
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  );
  model = (await loadSpecDir(APP)).model!;
  await run(['db', 'apply', APP, ...db]);
  tenantId = (await run(['admin', 'create-tenant', 'Plant', ...db])).stdout.split(' ')[1]!;
  for (const [who, role] of [
    ['cy', 'chief'],
    ['wil', 'sensor'],
  ] as const) {
    await run(['admin', 'create-user', `${who}@x.test`, ...db]);
    await run(['admin', 'add-member', tenantId, `${who}@x.test`, role, ...db]);
  }
  const pg = await createPgliteDb(data);
  const svc = createRecordService(pg, model);
  const cy = (await createPlatform(pg).findUserByEmail('cy@x.test'))!;
  const ctx = { tenantId, userId: cy.id };
  const m = await svc.insert(ctx, 'machine', { name: 'Lathe', hall: 'north' });
  const f = await svc.insert(ctx, 'fault', { machine: m.id, title: 'Chuck slips' });
  [machine, fault] = [m.id, f.record_name];
  await pg.close();
}, 60_000);

const chief = [...db, '--user', 'cy@x.test'];
const step = (name: string, ...more: string[]) =>
  dataCommand(['transition', APP, 'fault', fault, name, ...more], {});

describe('specdesk data transition and attach', () => {
  it('moves a record with the rights of the user', async () => {
    const no = await step('start', ...db, '--user', 'wil@x.test');
    expect(no.code).toBe(1);
    expect(no.stderr).toMatch(/PE001/);
    const ok = await step('start', ...chief);
    expect(ok).toEqual({ code: 0, stdout: `fault ${fault} is repair`, stderr: '' });
    expect((await step('start', ...chief)).stderr).toBe(
      "fault.status DV015 'start' runs from reported, not repair\n  hint: from repair: finish",
    );
    const none = await dataCommand(['transition', APP, 'fault', '@2', 'finish', ...chief], {});
    expect(none.stderr).toBe('fault DA003 record @2 not found');
    expect((await step('begin', ...chief)).stderr).toMatch(/transitions: /);
  }, 60_000);

  it('puts a file on a record', async () => {
    const attach = (...more: string[]) =>
      dataCommand(['attach', APP, 'machine', machine, ...more, ...chief], {});
    const ok = await attach('photo', png);
    expect(ok.stderr).toBe('');
    expect(ok.stdout).toMatch(/^attached lathe.png to photo of machine /);
    expect(readdirSync(join(`${data}.files`, tenantId, 'machine')).length).toBeGreaterThan(0);
    expect((await attach('name', png)).stderr).toMatch(/not an attachment field/);
    expect((await attach('photo', join(tmp, 'none.png'))).stderr).toMatch(/no such file/);
    const text = join(tmp, 'a.txt');
    writeFileSync(text, 'x');
    expect((await attach('photo', text)).stderr).toMatch(/DA013/);
  }, 60_000);

  it('says what is missing', async () => {
    const admin = await renderCommand(
      ['--text', APP, '/admin/people', '--user', 'cy@x.test', ...db],
      {},
    );
    expect(admin.stdout).toBe('/admin AU006 needs the admin role; the user has chief');
    const said = async (...a: string[]) => (await dataCommand(a, {})).stderr.split('\n')[0];
    expect(await said('transition', APP, 'fault', 'F-1')).toMatch(/needs <dir> <object> <record>/);
    expect(await said('transition', APP, 'fault', 'F-1', 'start')).toMatch(/pass --user/);
    expect(await said('transition', APP, 'fault', 'F-1', 'start', '--user', 'a')).toMatch(
      /no database/,
    );
    expect(await said('transition', APP, 'fault', 'F-1', 'start', '--server', 'http://h')).toMatch(
      /SPECDESK_TOKEN/,
    );
    expect(await said('transition', APP, 'fault', 'F-1', 'start', '--values', '[1]')).toMatch(
      /object in JSON/,
    );
    expect((await step('start', ...db, '--user', 'no@x.test')).stderr).toMatch(/PL004/);
    // In two organisations the same number can stand on two records.
    const two = (await run(['admin', 'create-tenant', 'Other', ...db])).stdout.split(' ')[1]!;
    await run(['admin', 'add-member', two, 'cy@x.test', 'chief', ...db]);
    expect((await step('start', ...chief)).stderr).toMatch(
      /several organisations\n {2}hint: pass --tenant/,
    );
    expect((await step('start', ...chief, '--tenant', two)).stderr).toMatch(/DA003/);
    expect((await step('start', ...chief, '--tenant', tenantId)).stderr).toMatch(/DV015/);
  }, 60_000);
});

it('does the same at a running server, and shows its screens', async () => {
  const pg = await createPgliteDb(data);
  const pf = createPlatform(pg);
  const key = async (email: string) => {
    const u = (await pf.findUserByEmail(email))!;
    return (await pf.issueToken(tenantId, u.id, { kind: 'api_key' })).token;
  };
  const app = await createServer({ db: pg, model, files: memoryStore() });
  try {
    const url = await app.listen({ port: 0, host: '127.0.0.1' });
    const at = ['--server', url];
    const env = { SPECDESK_TOKEN: await key('cy@x.test') };
    const args = ['transition', APP, 'fault', '@1', 'finish', ...at];
    expect((await dataCommand(args, { SPECDESK_TOKEN: await key('wil@x.test') })).stderr).toMatch(
      /PE001/,
    );
    expect((await dataCommand(args, env)).stdout).toBe(`fault ${fault} is done`);
    expect(
      (await dataCommand(['attach', APP, 'machine', machine, 'photo', png, ...at], env)).stdout,
    ).toMatch(/^attached lathe.png/);

    // Rows out of the server, and a live value to it (faz-36/03a).
    const rows = (...more: string[]) =>
      dataCommand(['export', APP, 'machine', ...at, ...more], env);
    const json = JSON.parse((await rows('--format', 'json')).stdout) as { id: string }[];
    expect(json.map((r) => r.id)).toEqual([machine]);
    expect((await rows('--names', '--columns', 'name', '--filter', 'name=Mill')).stdout).toBe(
      '\ufeffrecord_name,name',
    );
    const out = join(tmp, 'machines.xlsx');
    expect((await rows('--format', 'xlsx', '--out', out)).stdout).toMatch(/^wrote .*bytes\)$/);
    expect(readFileSync(out).subarray(0, 2).toString()).toBe('PK');
    expect((await rows('--columns', 'nope')).stderr).toMatch(/DA002/);
    expect((await rows('--user', 'cy@x.test')).stderr).toMatch(/knows the user by the key/);
    const send = async (value: string, who = 'wil@x.test', of = 'Lathe') =>
      dataCommand(['send', APP, 'temperature', of, value, ...at], {
        SPECDESK_TOKEN: await key(who),
      });
    expect(await send('71.5')).toMatchObject({
      code: 0,
      stdout: 'temperature of machine Lathe is 71.5',
    });
    expect((await send('warm')).stderr).toMatch(/^values/);
    expect((await send('70', 'cy@x.test')).code).toBe(1);
    expect((await send('70', 'wil@x.test', 'Mill')).stderr).toMatch(/DA003/);

    const show = (route: string, e = env, ...more: string[]) =>
      renderCommand(['--text', APP, route, ...at, ...more], e);
    expect((await show('/')).stdout).toContain('/fault');
    expect((await show('/fault')).stdout).toContain('Chuck slips');
    expect((await show(`/machine/${machine}`)).stdout).toContain('lathe.png');
    expect((await show(`/machine/${machine}`)).stdout).toContain('# Temperature: 71.5 °C\n');
    expect((await show('/p/home')).stdout).toMatch(/Temperature/i);
    expect((await show('/_inbox')).code).toBe(0);
    expect((await show('/admin/people')).stderr).toMatch(/read from the database/);
    expect((await show('/fault', { SPECDESK_TOKEN: 'sdk_no' })).stdout).toMatch(/AU00\d/);
    expect((await show('/fault', env, '--as', 'worker')).stderr).toMatch(/--as goes with/);
  } finally {
    await app.close();
    await pg.close();
  }
  const gone = await dataCommand(
    ['transition', APP, 'fault', fault, 'finish', '--server', 'http://127.0.0.1:1'],
    { SPECDESK_TOKEN: 'x' },
  );
  expect(gone.stderr).toBe('no answer from http://127.0.0.1:1');
}, 60_000);
