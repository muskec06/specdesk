// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPgliteDb, sql } from '@specdesk/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminCommand } from './admin.js';
import { run } from './index.js';
import { serveCommand } from './serve.js';

const dayIn = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const dir = mkdtempSync(join(tmpdir(), 'specdesk-settings-'));
const app = join(dir, 'app');
const mails = join(dir, 'mails');
const data = ['--pglite', join(dir, 'pg')];
const ann = ['--user', 'ann@acme.test', ...data];
const env = {
  SMTP_URL: `file:${mails}`,
  MAIL_FROM: 'desk@acme.test',
  SECRET_KEY: 'x'.repeat(44),
};
const admin = (args: string[], e: Record<string, string> = env) => adminCommand(args, e);
const audit = async (object: string) => {
  const db = await createPgliteDb(data[1]!);
  try {
    return await db.query<{ email: string; changes: unknown }>(sql`SELECT u.email, a.changes
      FROM sd_core.audit a JOIN sd_core.users u ON u.id = a.user_id
      WHERE a.object = ${object} ORDER BY a.id`);
  } finally {
    await db.close();
  }
};

describe('what an admin decides, by command (faz-40/03)', () => {
  let init = '';
  beforeAll(async () => {
    mkdirSync(join(app, 'objects'), { recursive: true });
    writeFileSync(join(app, 'app.yaml'), 'app: desk\nroles: [clerk, boss]\n');
    writeFileSync(
      join(app, 'objects/visit.yaml'),
      `object: visit
title_field: name
keep: { after: day, for: 1 year, then: delete }
fields:
  name: { type: text, required: true }
  address: { type: text, read: [boss] }
  day: { type: date }
emails:
  welcome:
    on: create
    to: address
    subject: { en: 'Visit of {name}', tr: '{name} ziyareti' }
    text: { en: 'Dear {name}, welcome.', tr: 'Merhaba {name}.' }
  soon:
    date: day
    before: 1
    to: address
    subject: 'See you on {day}'
    text: 'Bring your papers.'
reminders:
  due: { date: day, after: 1, notify: [{ to: clerk, title: 'Visit today' }] }
permissions:
  clerk: all
  boss: all
`,
    );
    init = (await admin(['init', app, '--email', 'ann@acme.test', '--roles', 'boss', ...data]))
      .stdout;
    expect((await run(['db', 'apply', app, ...data])).code).toBe(0);
  }, 60_000);

  it('gives the first admin the roles asked for', async () => {
    expect(init).toMatch(/^admin ann@acme\.test roles boss,admin$/m);
    expect(init).not.toMatch(/told about/);
    const other = ['--pglite', join(dir, 'other')];
    expect(
      (await admin(['init', app, '--email', 'b@acme.test', '--roles', 'chief', ...other])).stderr,
    ).toBe("roles PL028 no role 'chief' in the app\n  hint: clerk, boss, admin");
    expect((await admin(['init', app, '--email', 'b@acme.test', ...other])).stdout).toMatch(
      /^these roles are told about visit\.due; people hear less with fewer roles/m,
    );
  }, 60_000);

  it('says what an email would do before it turns it on', async () => {
    const list = (await admin(['emails', app, ...data])).stdout;
    expect(list).toContain(
      'desk: visit.welcome when a record is made, to address: off; 30 days: 0 sent, 0 waiting, 0 not delivered\n' +
        'desk: visit.soon 1 day before day, to address: off;',
    );
    const on = ['emails', app, 'on', 'visit.welcome', ...ann];
    const asked = await admin(on);
    expect(asked.stdout).toBe(
      [
        'desk: visit.welcome when a record is made, to address',
        '  [en]',
        '  Subject: Visit of {name}',
        '  Dear {name}, welcome.',
        '  [tr]',
        '  Subject: {name} ziyareti',
        '  Merhaba {name}.',
        'warning: not everybody here may read address',
        'none goes now; from the next one on each goes without anybody reading it first',
        'nothing is changed; --apply turns it on',
      ].join('\n'),
    );
    expect((await admin(['emails', app, ...data])).stdout).toMatch(/visit\.welcome .*: off;/);
    expect((await admin([...on, '--apply'], {})).stderr).toMatch(
      /^emails PL050 this installation has no mail server\n {2}hint: .*SMTP_URL/,
    );
    expect((await admin(['emails', app, 'on', 'visit.gone', ...ann])).stderr).toBe(
      "emails PL050 no email 'visit.gone' in the spec\n  hint: visit.welcome, visit.soon",
    );
  }, 60_000);

  it('counts what would go at the next look', async () => {
    for (const [name, d] of [
      ['Bea', dayIn(5)],
      ['Cem', dayIn(1)],
      ['Dan', '2020-01-01'],
    ])
      await run([
        'data',
        'insert',
        app,
        'visit',
        '--values',
        JSON.stringify({ name, address: 'x@example.test', day: d }),
        ...ann,
      ]);
    // The next look is today's or tomorrow's: Cem is within a day of both, Bea and Dan of none.
    const r = await admin(['emails', app, 'on', 'visit.soon', '--apply', ...ann]);
    expect(r.stdout).toMatch(/^1 would go at the next look, \d{4}-\d\d-\d\dT06:10 \(UTC\);/m);
    expect(r.stdout).toMatch(/\ndesk: visit\.soon is on$/);
    // Counting kept nothing: the look itself still sends it.
    const db = await createPgliteDb(data[1]!);
    try {
      expect(await db.query(sql`SELECT 1 FROM sd_core.sendings`)).toEqual([]);
      expect(await db.query(sql`SELECT 1 FROM sd_core.reminders`)).toEqual([]);
    } finally {
      await db.close();
    }
    // Dan's day is years ago: nobody's reminder any more.
    expect((await admin(['emails', app, ...data])).stdout).not.toContain('too old');
    expect((await admin(['emails', app, 'on', 'visit.soon', ...ann])).stdout).toBe(
      'desk: visit.soon is on already',
    );
    // Not in the outbox until it is written, but it waits.
    await run(['jobs', 'run', app, 'reminders', '--apply', ...data]);
    const waits = /^\S+ waiting visit\.soon of \S+ since /m;
    expect((await admin(['outbox', ...data])).stdout).toMatch(waits);
    expect((await admin(['outbox', '--status', 'sent', ...data])).stdout).toBe('outbox: empty');
    expect((await admin(['emails', app, 'off', 'visit.soon', ...ann], {})).stdout).toMatch(
      /^desk: visit\.soon is off;/,
    );
    expect(await audit('_emails')).toEqual([
      { email: 'ann@acme.test', changes: { 'visit.soon': [false, true] } },
      { email: 'ann@acme.test', changes: { 'visit.soon': [true, false] } },
    ]);
  }, 60_000);

  it('turns a keeping time on and off', async () => {
    const on = ['keeping', app, 'on', 'visit', ...ann];
    const asked = (await admin(on)).stdout;
    expect(asked).toMatch(
      /^desk: visit delete 1 year after day: off; 1 past the time, 0 more in 30 days\n {2}2020-01-01 \S+ Dan\n1 record\(s\) are deleted for good in the coming night;/,
    );
    expect(asked).toMatch(/\nnothing is changed; --apply turns it on$/);
    expect((await admin([...on, '--apply'])).stdout).toMatch(/keeping time of visit is on$/);
    expect((await admin(['keeping', app, ...data])).stdout).toMatch(/after day: on;/);
    expect((await admin(['keeping', app, 'off', 'visit', ...ann])).stdout).toMatch(/is off$/);
    expect((await audit('_keeping')).map((a) => a.changes)).toEqual([
      { visit: [false, true] },
      { visit: [true, false] },
    ]);
  }, 60_000);

  it('fills in the organisation and the rules for signing in', async () => {
    expect((await admin(['organisation', ...data])).stdout).toMatch(/\(not filled in: /);
    const r = await admin(['organisation', 'name=Acme Ltd', 'address=Main 1\\nParis', ...ann]);
    expect(r.stdout).toMatch(/\n {2}name: Acme Ltd\n {2}address: Main 1 \/ Paris\n {2}tax_no: -\n/);
    const logo = join(dir, 'logo.png');
    writeFileSync(logo, 'not a picture');
    expect((await admin(['organisation', '--logo', logo, ...ann])).stderr).toMatch(
      /^logo PL041 send a PNG or JPEG picture/,
    );
    expect(await audit('_organisation')).toHaveLength(1);

    const signIn = ['sign-in', app, ...ann];
    expect(
      (await admin([...signIn, '--second-step', 'boss', '--new-device-mail', 'on'])).stdout,
    ).toBe('Acme Ltd: second step for boss; email about a new device on');
    expect((await admin([...signIn, '--second-step', 'chief'])).stderr).toMatch(
      /^second_step PL044 no role 'chief'\n {2}hint: clerk, boss, admin, everybody or none$/,
    );
    expect((await admin([...signIn, '--second-step', 'everybody'], {})).stderr).toMatch(
      /^second_step PL044 this server has no SECRET_KEY/,
    );
    // An unset variable of a script turns nothing off.
    for (const empty of ['', ','])
      expect((await admin([...signIn, '--second-step', empty])).stderr).toMatch(
        /^second_step PL044 no role given/,
      );
    await admin([...signIn, '--second-step', 'none', '--new-device-mail', 'off']);
    const said = JSON.stringify(await audit('_organisation'));
    expect(said).toMatch(/"sign_in_mail":\[true,false\]/);
    expect((await admin(['sign-in', app, ...data])).stdout).toBe(
      'Acme Ltd: second step for who wants it; email about a new device off',
    );
  }, 60_000);

  it('lets only an admin decide, and says who', async () => {
    const tenant = /^tenant (\S+)/.exec(init)![1]!;
    await admin(['create-user', 'cem@acme.test', ...data]);
    await admin(['add-member', tenant, 'cem@acme.test', 'boss', ...data]);
    const cem = ['--user', 'cem@acme.test', ...data];
    for (const args of [
      ['emails', app, 'on', 'visit.welcome', '--apply'],
      ['keeping', app, 'on', 'visit', '--apply'],
      ['organisation', 'phone=1'],
      ['sign-in', app, '--new-device-mail', 'on'],
    ])
      expect((await admin([...args, ...cem])).stderr).toBe(
        "user AU006 'cem@acme.test' needs the admin role",
      );
    expect((await admin(['emails', app, 'on', 'visit.welcome', ...data])).stderr).toMatch(
      /^cli emails on needs --user/,
    );
    expect((await admin(['organisation', 'phone=1', ...data])).stderr).toMatch(/needs --user/);
    expect((await admin(['organisation', 'fax=1', ...ann])).stderr).toMatch(
      /^cli organisation takes <key>=<text> with name, /,
    );
    expect((await admin(['emails', app, '--apply', ...data])).stderr).toMatch(
      /goes with on or off/,
    );
  }, 60_000);

  it('sends the first email of a new app into a folder, by commands alone', async () => {
    const on = ['emails', app, 'on', 'visit.welcome', '--apply', ...ann];
    expect((await admin(on)).stdout).toMatch(/visit\.welcome is on$/);
    const made = ['--values', '{"name":"Eve","address":"eve@example.test"}', ...ann];
    expect((await run(['data', 'insert', app, 'visit', ...made])).code).toBe(0);
    const s = await serveCommand([app, ...data, '--port', '0'], env);
    try {
      await expect.poll(() => readdirSync(dir).includes('mails'), { timeout: 40_000 }).toBe(true);
      const [file] = readdirSync(mails);
      const text = readFileSync(join(mails, file!), 'utf8');
      expect(text).toMatch(/^To: eve@example\.test\r?$/m);
      expect(text).toMatch(/^Subject: Visit of Eve\r?$/m);
    } finally {
      await s.close?.();
    }
  }, 60_000);
});
