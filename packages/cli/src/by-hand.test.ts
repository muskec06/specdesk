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
  const r = await run(['admin', 'emails', dir, 'on', 'visit.welcome', ...by]);
  expect(r.stdout).toMatch(/Subject: Visit of \{animal\}[^]*nothing is changed; no mail server/);
}, 60_000);
