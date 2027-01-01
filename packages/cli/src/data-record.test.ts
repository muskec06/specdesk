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
    expect((await step('begin', ...chief)).stderr).toMatch(
      /DA007 no step .begin.\n {2}hint: from repair: finish; steps: start, finish/,
    );
  }, 60_000);

  it('takes an option by its label, in any language', async () => {
    const add = (hall: string) =>
      dataCommand(
        [
          'insert',
          APP,
          'machine',
          '--values',
          JSON.stringify({ name: `Saw ${hall}`, hall }),
          ...chief,
          '--dry-run',
        ],
        {},
      );
    const o = model.objects
      .find((x) => x.name === 'machine')!
      .fields.find((f) => f.name === 'hall')!;
    const { value, label } = o.options![1]!;
    for (const text of [value, ...Object.values(label), label['tr']!.toLowerCase()])
      expect((await add(text)).stdout).toContain(`  hall: ${value}\n`);
    expect((await add('attic')).stderr).toMatch(/DV006 'attic' is not an option/);
  }, 60_000);

  it('copies a record as the button does', async () => {
    const copy = (...more: string[]) =>
      dataCommand(['copy', APP, 'machine', ...more, ...chief], {});
    const values = JSON.stringify({ name: 'Lathe 2' });
    const made = await copy('Lathe', '--values', values, '--dry-run');
    expect(made.stderr).toBe('');
    expect(made.stdout).toMatch(/^dry run: added machine Lathe 2 \(\S+\), a copy of Lathe \(\S+\)/);
    expect(made.stdout).toContain('  name: Lathe 2');
    expect(made.stdout).toContain('  hall: ');
    expect((await copy('Nothing')).stderr).toMatch(/DA003|no machine/);
    expect((await copy()).stderr).toMatch(/data copy needs <dir> <object> <record>/);
  }, 60_000);

  it('adds and changes a record', async () => {
    const write = (sub: string, ...more: string[]) =>
      dataCommand([sub, APP, 'machine', ...more, ...chief], {});
    const values = (v: object) => ['--values', JSON.stringify(v)];
    expect((await write('insert', ...values({ name: 'Drill', hall: 'south' }))).stdout).toMatch(
      /^added machine /,
    );
    expect((await write('update', 'Drill', ...values({ hall: 'north' }))).stdout).toMatch(
      /^updated machine /,
    );
    const rows = await dataCommand(
      [
        'export',
        APP,
        'machine',
        '--names',
        '--columns',
        'hall',
        '--filter',
        'name=Drill',
        ...chief,
      ],
      {},
    );
    expect(rows.stdout.split('\r\n')[1]).toMatch(/,north$/);
    expect((await write('insert', ...values({ hall: 'west' }))).stderr).toMatch(/machine\.hall DV/);
    expect((await write('update', 'Saw', ...values({ hall: 'north' }))).stderr).toMatch(/DA003/);
    expect((await write('update', 'Drill', '--values', '{}')).stderr).toMatch(/names no field/);
    expect((await write('insert')).stderr).toMatch(/data insert needs <dir> <object> --values/);
  }, 60_000);

  it('takes an import back and removes a record (faz-45/05)', async () => {
    const at = (...args: string[]) => dataCommand([...args, ...chief], {});
    const file = join(tmp, 'new.csv');
    writeFileSync(file, 'ID,Name,hall\nx1,Press A,north\nx2,Press B,north\n');
    expect((await at('undo', APP, 'machine', 'last')).stderr).toMatch(/DA003 no import/);
    expect((await at('imports', APP, 'machine')).stdout).toBe('nothing was imported into machine');
    expect((await at('import', APP, 'machine', file)).stdout).toMatch(/2 inserted/);
    expect((await at('imports', APP, 'machine')).stdout).toMatch(
      /^\S{36} [\d-]+ [\d:]+ UTC new\.csv: 2 inserted, 0 updated by cy@x\.test$/,
    );
    // Only who may add records there, and nothing that was changed since.
    const other = ['undo', APP, 'machine', 'last', ...db, '--user', 'wil@x.test'];
    expect((await dataCommand(other, {})).stderr).toMatch(/PE001/);
    await at('update', APP, 'machine', 'Press A', '--values', '{"name":"Press C"}');
    const no = await at('undo', APP, 'machine', 'last');
    expect(no).toMatchObject({ code: 1, stdout: expect.stringMatching(/^machine Press C: DA021/) });
    expect(no.stdout).toMatch(/nothing was taken back$/);
    expect((await at('remove', APP, 'machine', 'Press B')).stdout).toMatch(
      /^deleted machine Press B/,
    );
    expect((await at('import', APP, 'machine', file)).stdout).toMatch(/2 inserted/);
    expect((await at('undo', APP, 'machine', 'last')).stdout).toBe(
      'took the import back: 2 machine deleted, 0 put back',
    );
    expect((await at('imports', APP, 'machine')).stdout).toMatch(/; taken back .* by cy@x\.test\n/);
    expect((await at('remove', APP, 'machine', 'Press C', '--dry-run')).stdout).toMatch(
      /^dry run: deleted machine Press C/,
    );
    expect((await at('remove', APP, 'machine', 'Press C')).stdout).toMatch(
      /^deleted machine Press C/,
    );
    expect((await at('remove', APP, 'machine', 'Press C')).stderr).toMatch(/DA003/);
    const back = await at('restore', APP, 'machine', 'Press C');
    expect(back.stdout).toMatch(/^brought back machine Press C/);
    expect((await at('restore', APP, 'machine', 'Press C')).stderr).toMatch(
      /DA003 record Press C is not among the deleted ones/,
    );
    const id = /\((\S+)\)/.exec(back.stdout)![1]!;
    await at('remove', APP, 'machine', id);
    expect((await at('restore', APP, 'machine', id, '--dry-run')).stdout).toMatch(
      /^dry run: brought/,
    );
    expect((await at('undo', APP, 'machine')).stderr).toMatch(
      /needs <dir> <object> <import\|last>/,
    );
  }, 60_000);

  it('refuses in the language the person chose as well (faz-39/02b)', async () => {
    const add = () => dataCommand(['insert', APP, 'fault', '--values', '{}', ...chief], {});
    expect((await add()).stderr).toMatch(/^fault\.title DV001 /);
    const pg = await createPgliteDb(data);
    const pf = createPlatform(pg);
    const cy = (await pf.findUserByEmail('cy@x.test'))!;
    await pf.setUserLang(cy.id, 'tr');
    await pg.close();
    const said = (await add()).stderr;
    // The words for the person first, then the lines for programs.
    expect(said).toMatch(
      /^Sorun: Lütfen doldurun\.\nMakine: Lütfen doldurun\.\nfault\.title DV001 /,
    );
    const again = await createPgliteDb(data);
    await createPlatform(again).setUserLang(cy.id, 'en');
    await again.close();
  });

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

    const copied = await dataCommand(
      ['copy', APP, 'fault', '@1', ...at, '--values', '{"nope":1}'],
      env,
    );
    // It got as far as the server with the fields of the record; nothing was made.
    expect(copied.stderr).toMatch(/nope/);

    // Rows out of the server, and a live value to it (faz-36/03a).
    const rows = (...more: string[]) =>
      dataCommand(['export', APP, 'machine', ...at, ...more], env);
    const json = JSON.parse((await rows('--format', 'json')).stdout) as { id: string }[];
    expect(json).toHaveLength(2);
    expect(json[1]!.id).toBe(machine);
    expect((await rows('--names', '--columns', 'name', '--filter', 'name=Mill')).stdout).toBe(
      '\ufeffrecord_name,name',
    );
    expect((await rows('--names', '--columns', 'id,name', '--filter', 'name=Lathe')).stdout).toBe(
      `\ufeffrecord_name,id,name\r\n${machine},${machine},Lathe`,
    );
    // An import there, taken back, and a record gone (faz-45/05).
    const file = join(tmp, 'there.csv');
    writeFileSync(file, 'name,hall\nCrane,north\n');
    const there = (...args: string[]) => dataCommand([...args, ...at], env);
    expect(await there('import', APP, 'machine', file)).toMatchObject({ code: 0 });
    expect((await there('imports', APP, 'machine')).stdout).toMatch(/there\.csv: 1 inserted/);
    expect((await there('undo', APP, 'machine', 'last')).stdout).toMatch(/1 machine deleted/);
    expect((await there('undo', APP, 'machine', 'nope')).stderr).toMatch(/not found/);
    expect((await there('import', APP, 'machine', file)).code).toBe(0);
    const gone = (await there('remove', APP, 'machine', 'Crane')).stdout;
    expect(gone).toMatch(/^deleted machine Crane/);
    // The one of the import taken back is among the deleted ones as well.
    const two = await there('restore', APP, 'machine', 'Crane');
    expect(two.code).toBe(1);
    expect(two.stderr).toMatch(/is not one alone/);
    expect((await there('restore', APP, 'machine', /\((\S+)\)/.exec(gone)![1]!)).stdout).toMatch(
      /^brought back machine/,
    );
    expect((await there('remove', APP, 'machine', 'Crane')).code).toBe(0);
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

    // The script of a program that has a key, and no curl (faz-37/03).
    const cli = (...a: string[]) => dataCommand([...a, ...at], env);
    const call = await cli(
      'insert',
      APP,
      'fault',
      '--values',
      '{"title":"Belt slips","machine":"Lathe"}',
    );
    expect(call.stdout).toMatch(/^added fault F-\d{4}-\d{4} is reported$/);
    const no = call.stdout.split(' ')[2]!;
    expect((await cli('update', APP, 'fault', no, '--values', '{"weight":"stops"}')).stdout).toBe(
      `updated fault ${no} is reported`,
    );
    // Over the API as well: no version for what is there already (faz-38/06).
    expect((await cli('update', APP, 'fault', no, '--values', '{"weight":"stops"}')).stdout).toBe(
      `nothing to change: fault ${no} is reported, and as given`,
    );
    expect((await cli('transition', APP, 'fault', no, 'start')).stdout).toBe(
      `fault ${no} is repair`,
    );
    expect((await cli('update', APP, 'fault', no, '--values', '{"weight":"bad"}')).stderr).toMatch(
      /^fault\.weight DV/,
    );
    const csv = join(tmp, 'halls.csv');
    writeFileSync(csv, 'name,hall\nLathe,south\nSaw,north\n');
    const load = (...more: string[]) =>
      cli('import', APP, 'machine', csv, '--upsert', 'name', ...more);
    expect((await load('--dry-run')).stdout).toBe(
      'dry run ok: 2 row(s), 1 to insert, 1 to update; nothing written',
    );
    expect((await load()).stdout).toBe('ok: 2 row(s), 1 inserted, 1 updated');
    expect((await load()).stdout).toBe(
      'ok: 2 row(s), nothing to change: the records are as the file says',
    );
    writeFileSync(csv, 'name,hall\nLathe,west\n');
    expect(await load()).toMatchObject({
      code: 1,
      stdout: expect.stringMatching(/^halls\.csv:2 hall IM003 [^]*nothing written$/) as string,
    });
    expect((await cli('seed', APP, 'machine', '--count', '2')).stderr).toMatch(/not at a server/);
    // Who silences an alert is a person: the command says where.
    const quiet = `AU014 a person silences alerts, no command and no key: ${url}/machine/${machine}`;
    for (const what of ['temperature', 'machine'])
      expect(await cli('silence', APP, what, 'Lathe', '--hours', '4')).toEqual({
        code: 1,
        stdout: '',
        stderr: `${what} ${quiet}`,
      });
    expect((await cli('silence', APP, 'speed', 'Lathe')).stderr).toMatch(
      /signals: temperature, mode/,
    );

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
