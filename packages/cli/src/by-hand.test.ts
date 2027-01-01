// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a person types at `data` is read as on the screen (faz-42/03). */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyMigration, createPgliteDb, createPlatform, toPhysical } from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { beforeAll, expect, it } from 'vitest';
import { run } from './index.js';

const root = mkdtempSync(join(tmpdir(), 'specdesk-hand-'));
const dir = join(root, 'app');
const data = join(root, 'pg');
const by = ['--user', 'ann@x.test', '--pglite', data];

beforeAll(async () => {
  mkdirSync(join(dir, 'objects'), { recursive: true });
  writeFileSync(
    join(dir, 'app.yaml'),
    'app: clinic\nroles: [vet]\ntimezone: Europe/Istanbul\ncurrency: TRY\nlanguages: [en, tr]\n',
  );
  writeFileSync(
    join(dir, 'objects/visit.yaml'),
    `object: visit
title_field: animal
naming: "S-{YYYY}-{###}"
fields:
  animal: {type: text, required: true}
  address: {type: text}
  starts_at: {type: datetime}
  vet: {type: link, to: user}
  stock: {type: decimal, scale: 3}
  price: {type: money}
  code: {type: text}
  tongue: {type: select, options: [en, tr]}
  state: {type: select, options: [open, done], default: open, readonly: true}
workflow:
  field: state
  amend: {from: done, roles: [vet]}
  transitions:
    finish: {from: open, to: done, roles: [vet]}
emails:
  welcome:
    on: create
    to: address
    subject: {en: "Visit of {animal}", tr: "{animal} randevusu"}
    text: {en: "Hello", tr: "Merhaba"}
    lang: tongue
permissions: {vet: all}
`,
  );
  const db = await createPgliteDb(data);
  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) throw new Error(JSON.stringify(diagnostics));
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  for (const [email, name] of [
    ['ann@x.test', 'Ann Lee'],
    ['bo@x.test', 'Bo'],
    ['bo2@x.test', 'Bo'],
    ['ibo@x.test', 'İbrahim Işık'],
  ]) {
    const u = await pf.createUser({ email: email!, full_name: name! });
    await pf.addMember(t.id, u.id, ['vet', 'admin']);
  }
  await db.close();
}, 60_000);

const values = (v: object) => ['--values', JSON.stringify(v)];
const add = (v: object, ...more: string[]) =>
  run(['data', 'insert', dir, 'visit', ...values(v), ...more, ...by]);

it('reads a time on the clock of the app and a user by name', async () => {
  const one = { animal: 'Rex', starts_at: '2026-10-05T09:30', vet: 'ann lee' };
  const r = await add(one, '--dry-run');
  expect(r.stderr).toBe('');
  expect(r.stdout).toContain('starts_at: 2026-10-05T06:30:00.000Z');
  // As an import reads a day.
  const dots = await add(
    { animal: 'Rex', starts_at: '05.10.2026 09:30', vet: 'ann@x.test' },
    '--dry-run',
  );
  expect(dots.stdout).toContain('starts_at: 2026-10-05T06:30:00.000Z');
  // A link by the name of what it leads to.
  expect(dots.stdout).toContain('  vet: ann@x.test');
  expect((await add({ animal: 'Rex', starts_at: '2026-10-05 9' })).stderr).toMatch(/starts_at DV/);
  // No other day in place of one there is not.
  for (const starts_at of ['2026-02-30T09:30', '2026-04-31'])
    expect((await add({ animal: 'Rex', starts_at })).stderr).toMatch(/starts_at DV/);
  expect((await add({ animal: 'Rex', vet: 'İbrahim Işık' }, '--dry-run')).stderr).toBe('');
  // Two of one name: the emails are for who may see them.
  const two = (await add({ animal: 'Rex', vet: 'Bo' })).stderr;
  expect(two).toMatch(/visit\.vet DV020 'Bo' is the name of several users: say which by email/);
  expect(two).not.toContain('bo2@');
}, 60_000);

it('says numbers in a dry run as people do', async () => {
  expect((await add({ animal: 'Kit', stock: 41, price: 9, code: '7.000' })).code).toBe(0);
  const r = await run([
    ...['data', 'update', dir, 'visit', 'Kit', ...values({ stock: 28.5, price: 12 })],
    ...['--dry-run', ...by],
  ]);
  expect(r.stdout).toContain('  stock: 41 -> 28.5\n');
  expect(r.stdout).toContain('  price: 9.00 -> 12.00');
  // A code is a text and keeps its zeros.
  const t = await run([
    ...['data', 'update', dir, 'visit', 'Kit', ...values({ code: '8.000' }), '--dry-run', ...by],
  ]);
  expect(t.stdout).toContain('  code: 7.000 -> 8.000');
}, 60_000);

it('reads a number as people write it, and asks when it may be two', async () => {
  const price = async (v: string, field = 'price') =>
    add({ animal: 'Num', [field]: v }, '--dry-run').then(
      (r) => r.stderr.split('\n')[0] || / {2}(?:price|stock): (\S+)/.exec(r.stdout)![1],
    );
  expect(await price('1.250,50')).toBe('1250.50');
  expect(await price('1,250.50')).toBe('1250.50');
  expect(await price('10,5')).toBe('10.50');
  expect(await price('1.250.000')).toBe('1250000.00');
  expect(await price('12.5')).toBe('12.50');
  expect(await price('1.250')).toBe("visit.price IM003 '1.250' may be 1250 or 1.25");
  expect(await price('1,250')).toBe("visit.price IM003 '1,250' may be 1250 or 1.25");
  // Three places are what the field has.
  expect(await price('1.250', 'stock')).toBe('1.25');
  expect(await price('much')).toMatch(/DV/);
}, 60_000);

it('corrects a closed record as the button does', async () => {
  expect((await add({ animal: 'Tom', code: 'A' })).code).toBe(0);
  const amend = (...more: string[]) => run(['data', 'amend', dir, 'visit', 'Tom', ...more, ...by]);
  expect((await amend()).code).toBe(1);
  expect((await run(['data', 'transition', dir, 'visit', 'Tom', 'finish', ...by])).code).toBe(0);
  const r = await amend(...values({ code: 'B' }));
  expect(r.stderr).toBe('');
  expect(r.stdout).toMatch(/^added visit (\S+)-1 is open, a correction of \1$/);
}, 60_000);

it('shows an email in the language asked for, and what it would do without a mail server', async () => {
  await add({ animal: 'Fox', address: 'x@y.test' });
  const show = (...more: string[]) =>
    run(['render', '--text', dir, '/visit/Fox/email/welcome', ...more, ...by]);
  expect((await show()).stdout).toContain('Visit of Fox');
  expect((await show('--lang', 'tr')).stdout).toMatch(/Fox randevusu[^]*Merhaba/);
  // As it goes out: in the language the record says.
  await add({ animal: 'Kurt', address: 'x@y.test', tongue: 'tr' });
  const kurt = ['render', '--text', dir, '/visit/Kurt/email/welcome', ...by];
  expect((await run(kurt)).stdout).toContain('Kurt randevusu');
  expect((await run([...kurt, '--lang', 'en'])).stdout).toContain('Visit of Kurt');
  const r = await run(['admin', 'emails', dir, 'on', 'visit.welcome', ...by]);
  expect(r.stdout).toMatch(/Subject: Visit of \{animal\}[^]*nothing is changed; no mail server/);
}, 60_000);

it('takes a step by its label, and says what there is to whoever types a wrong one', async () => {
  expect((await add({ animal: 'Ute' })).code).toBe(0);
  const step = (name: string, ...more: string[]) =>
    run(['data', 'transition', dir, 'visit', 'Ute', name, ...more, ...by]);
  const wrong = await step('fnish');
  expect(wrong.stderr).toMatch(
    /^visit\.\w+ DA007 no step 'fnish'\n {2}hint: from \w+: finish; steps: finish$/,
  );
  const dry = await step('FINISH', '--dry-run');
  expect(dry.stdout).toMatch(/^dry run: visit /);
  expect((await step('Finish')).code).toBe(0);
}, 60_000);

it('brings records in the state they are in, and says so to whoever did not ask', async () => {
  const file = join(root, 'visits.csv');
  writeFileSync(file, 'animal,state\nOld,done\nNew,open\n');
  const load = (...more: string[]) => run(['data', 'import', dir, 'visit', file, ...more, ...by]);
  expect((await load('--dry-run')).stdout).toContain(
    `  hint: --under-way brings them along for records under way (an admin)\n  hint: a step moves state: specdesk data transition ${dir} visit <record> <step>`,
  );
  expect((await load('--under-way', '--upsert', 'record_name')).code).toBe(2);
  expect((await load('--under-way')).stdout).toMatch(/^ok: 2 row\(s\), 2 inserted/);
  const out = await run(['data', 'export', dir, 'visit', '--columns', 'animal,state', ...by]);
  expect(out.stdout).toMatch(/Old,done/);
}, 60_000);
