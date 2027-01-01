// SPDX-License-Identifier: AGPL-3.0-or-later
/** What is sent, and when, tried without a mail server and without waiting for a day (faz-39/04). */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createPeople,
  createPgliteDb,
  createPlatform,
  createRecordService,
  drainOutbox,
  sql,
} from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serveConfig } from './config.js';
import { dataCommand } from './data.js';
import { run } from './index.js';
import { jobsCommand } from './jobs.js';
import { smtpSender } from './mail.js';
import { parseAt } from './trial.js';

const tmp = mkdtempSync(join(tmpdir(), 'specdesk-trial-'));
const APP = join(tmp, 'hire');
const data = join(tmp, 'pg');
const db = ['--pglite', data];
const put = (file: string, text: string) => writeFileSync(join(APP, file), text);
const jobs = (...args: string[]) => jobsCommand([...args, ...db], {});
const count = async (table: 'notifications' | 'outbox' | 'reminders' | 'job_runs') => {
  const pg = await createPgliteDb(data);
  const [r] = await pg.query<{ n: number }>(
    sql`SELECT (SELECT count(*) FROM sd_core.notifications)::int AS notifications,
      (SELECT count(*) FROM sd_core.outbox)::int AS outbox,
      (SELECT count(*) FROM sd_core.reminders)::int AS reminders,
      (SELECT count(*) FROM sd_core.job_runs)::int AS job_runs`,
  );
  await pg.close();
  return (r as unknown as Record<string, number>)[table];
};

beforeAll(async () => {
  mkdirSync(join(APP, 'objects'), { recursive: true });
  mkdirSync(join(APP, 'hooks'));
  put(
    'app.yaml',
    `app: hire
label: { en: Hire, tr: Kiralama }
roles: [desk]
languages: [en, tr]
timezone: Europe/Istanbul
jobs:
  sweep: { cron: "0 5 * * *", hook: sweep }
  home: { cron: "0 6 * * *", hook: home }
`,
  );
  put(
    'objects/hire.yaml',
    `object: hire
label: { en: Hire, tr: Kiralama }
title_field: tool
fields:
  tool: { type: text, required: true }
  mail: { type: text }
  back: { type: date }
  price: { type: decimal, scale: 2 }
  surcharge: { type: decimal, scale: 2, default: 0 }
  status: { type: select, options: [out, back], default: out, readonly: true }
workflow:
  field: status
  transitions:
    return: { from: out, to: back, roles: [desk], hook: weekend }
permissions:
  desk: { ops: [read, create, update] }
reminders:
  tomorrow:
    { date: back, before: 1, where: status=out, notify: [{ to: desk, title: { en: "{tool} is due", tr: "{tool} yarın dönüyor" } }] }
emails:
  due:
    { date: back, before: 1, to: [mail], subject: { en: "Bring back {tool}", tr: "{tool} iadesi" }, text: { en: "Until {back}.", tr: "{back} gününe kadar." } }
`,
  );
  put(
    'hooks/hire.ts',
    `import type { HookContext, HookDoc } from '@specdesk/core';
export async function weekend(ctx: HookContext, doc: HookDoc) {
  const day = new Date(ctx.today + 'T00:00:00Z').getUTCDay();
  doc.surcharge = day === 6 ? '25.00' : '0.00';
  if (day === 6) await ctx.notify({ role: 'desk' }, { en: 'Weekend', tr: 'Hafta sonu' });
}
`,
  );
  put(
    'hooks/_jobs.ts',
    `import type { JobContext } from '@specdesk/core';
export async function sweep(ctx: JobContext) {
  await ctx.notify({ role: 'desk' }, { en: 'Swept ' + ctx.today, tr: 'Süpürüldü ' + ctx.today });
}
export async function home(ctx: JobContext) {
  const { rows } = await ctx.records.list('hire', { filter: { status: 'out' } });
  for (const r of rows) if (String(r.back) < ctx.today) await ctx.records.transition('hire', r.id, 'return');
}
`,
  );
  const applied = await run(['db', 'apply', APP, ...db]);
  expect(applied.stdout + applied.stderr).not.toMatch(/error/);
  const model = (await loadSpecDir(APP)).model!;
  const pg = await createPgliteDb(data);
  const pf = createPlatform(pg);
  const t = await pf.createTenant('Shop');
  for (const [email, lang] of [
    ['ada@x.test', 'tr'],
    ['bob@x.test', 'en'],
  ] as const) {
    const u = await pf.createUser({ email, lang });
    await pf.addMember(t.id, u.id, ['desk']);
  }
  await createRecordService(pg, model).insert({ tenantId: t.id }, 'hire', {
    tool: 'Drill',
    mail: 'customer@x.test',
    back: '2026-10-10',
    price: '40.00',
  });
  await pg.close();
}, 60_000);
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('jobs run on a trial', () => {
  it('lists what the platform looks at by itself', async () => {
    const r = await jobsCommand(['list', APP], {}, () => new Date('2026-10-01T00:00:00Z'));
    expect(r.stdout.split('\n')).toEqual([
      'sweep  0 5 * * *  sweep  next 2026-10-01T05:00:00+03:00',
      'home  0 6 * * *  home  next 2026-10-01T06:00:00+03:00',
      'reminders  10 6 * * *  next 2026-10-01T06:10:00+03:00',
      '  hire.tomorrow  1 day before back where status=out  to desk',
      '  hire.due  1 day before back  email to mail',
    ]);
  });

  it('says who would hear what on a day, and keeps nothing', async () => {
    const r = await jobs('run', APP, 'reminders', '--at', '2026-10-09T07:00');
    expect(r.stderr).toBe('');
    expect(r.stdout.split('\n')).toEqual([
      'reminders as of 2026-10-09T07:00 (Europe/Istanbul)',
      'notice to ada@x.test: Drill yarın dönüyor',
      'notice to bob@x.test: Drill is due',
      'email hire.due (off now: an admin turns it on)',
      '  To: customer@x.test',
      '  Subject: Bring back Drill',
      '',
      '  Until Oct 10, 2026.',
      'tried, nothing kept or sent: 2 notice(s), 1 email(s)',
    ]);
    const early = await jobs('run', APP, 'reminders', '--at', '2026-10-05');
    expect(early.stdout).toMatch(/nothing kept or sent: 0 notice\(s\), 0 email\(s\)$/);
    expect([await count('notifications'), await count('outbox'), await count('reminders')]).toEqual(
      [0, 0, 0],
    );
  }, 60_000);

  it('runs a job of the app as of another time, also taken back', async () => {
    const r = await jobs('run', APP, 'sweep', '--at', '2026-10-09T23:30');
    expect(r.stdout).toContain('notice to ada@x.test: Süpürüldü 2026-10-09');
    expect(r.stdout).toMatch(/sweep: 1\/1 tenant\(s\) ok$/);
    expect(await count('job_runs')).toBe(0);
  }, 60_000);

  it('shows the steps a job runs', async () => {
    const r = await jobs('run', APP, 'home', '--at', '2026-10-13T12:00');
    expect(r.stderr).toBe('');
    expect(r.stdout.split('\n')).toEqual(
      expect.arrayContaining([expect.stringMatching(/^hire \S+ return$/), '  status: out -> back']),
    );
    expect((await jobs('run', APP, 'home', '--at', '2026-10-09')).stdout).not.toContain('return');
  });

  it('tells people with --apply, once', async () => {
    const at = ['--at', '2026-10-09T07:00', '--apply'];
    expect((await jobs('run', APP, 'reminders', ...at)).stdout).toBe('reminders: 1 told about');
    expect((await jobs('run', APP, 'reminders', ...at)).stdout).toBe('reminders: 0 told about');
    expect(await count('notifications')).toBe(2);
  }, 60_000);

  it('does not run a server as of another day', async () => {
    const env = { DATABASE_URL: 'postgres://nowhere' };
    const r = await jobsCommand(['run', APP, 'reminders', '--at', '2026-10-09', '--apply'], env);
    expect(r).toMatchObject({ code: 2, stderr: expect.stringMatching(/--pglite <path>/) });
    const t = ['transition', APP, 'hire', '@1', 'return', '--user', 'bob@x.test'];
    expect((await dataCommand([...t, '--at', '2026-10-10'], env)).stderr).toMatch(
      /^data: --at without --dry-run/,
    );
    expect((await jobs('run', APP, 'reminders', '--at', 'soon')).stderr).toMatch(/not 'soon'/);
  });
});

describe('data --dry-run and --at', () => {
  const back = (...more: string[]) =>
    dataCommand(
      ['transition', APP, 'hire', 'Drill', 'return', '--user', 'bob@x.test', ...db, ...more],
      {},
    );
  it('shows what the day of a step makes of it', async () => {
    const saturday = await back('--dry-run', '--at', '2026-10-10');
    expect(saturday.stderr).toBe('');
    expect(saturday.stdout).toMatch(
      /^dry run: hire Drill \(\S+\) is back as of 2026-10-10T12:00 \(Europe\/Istanbul\)/,
    );
    expect(saturday.stdout).toContain('  surcharge: 0 -> 25');
    expect(saturday.stdout).toContain('notice to ada@x.test: Hafta sonu');
    const monday = await back('--dry-run', '--at', '2026-10-12');
    expect(monday.stdout).not.toContain('25.00');
    // Still out: nothing of it was kept.
    const kept = await back('--at', '2026-10-10');
    expect(kept.stdout).toMatch(/^hire Drill \(\S+\) is back$/);
  }, 60_000);
});

describe('emails without a mail server', () => {
  it('are written as files with SMTP_URL=file:<folder>', async () => {
    const folder = join(tmp, 'mails');
    const c = serveConfig({}, { DATABASE_URL: 'postgres://x', SMTP_URL: `file:${folder}` });
    if ('error' in c) throw new Error(c.error);
    expect(c.mail).toEqual({ url: `file:${folder}`, from: 'specdesk@localhost' });

    const invite = ['admin', 'invite', APP, 'eda@x.test', '--roles', 'desk', '--lang', 'tr', ...db];
    const said = await run(invite);
    expect(said.stdout).toMatch(
      /^invited eda@x\.test roles desk\n<address of the server>\/\S+#sdl_\S+\n\(shown once; it works once, until /,
    );
    expect((await run(invite)).stderr).toMatch(/PL002/);
    const bad = ['admin', 'invite', APP, 'x@x.test', '--roles', 'boss', ...db];
    expect((await run(bad)).stderr).toMatch(/PL028 no role 'boss'; roles: desk, admin/);

    const env = { SMTP_URL: `file:${folder}`, PUBLIC_URL: 'https://hire.test/' };
    const { adminCommand } = await import('./admin.js');
    const mailed = await adminCommand(
      ['invite', APP, 'can@x.test', '--roles', 'desk', '--lang', 'tr', ...db],
      env,
    );
    expect(mailed.stdout).toMatch(/the link goes by email, once the server runs/);
    const list = await adminCommand(['outbox', ...db], env);
    const id = list.stdout.split(' ')[0]!;
    const one = await adminCommand(['outbox', '--show', id, ...db], env);
    expect(one.stdout).toMatch(/^To: can@x\.test\nSubject: Kiralama hesabınız\nStatus: queued\n\n/);
    expect(one.stdout).toMatch(/Şifre belirle: https:\/\/hire\.test\/\S+#sdl_/);

    const pg = await createPgliteDb(data);
    const send = smtpSender(c.mail!);
    expect(await drainOutbox(pg, send)).toMatchObject({ sent: 1, failed: 0 });
    send.close();
    // The People screen knows of the link, though no person of the app made it.
    const [t] = await pg.query<{ id: string }>(sql`SELECT id FROM sd_core.tenants LIMIT 1`);
    const people = await createPeople(pg, { model: (await loadSpecDir(APP)).model! }).list(t!.id);
    expect(people.find((p) => p.email === 'eda@x.test')?.link).toMatchObject({ kind: 'invite' });
    await pg.close();
    const [file, ...more] = readdirSync(folder);
    expect(more).toEqual([]);
    expect(file).toMatch(/^\d{8}T\d{6}-can@x\.test-[0-9a-f]{6}\.eml$/);
    expect(readFileSync(join(folder, file!), 'utf8')).toMatch(
      /^From: specdesk@localhost\r?\nTo: can@x/m,
    );
  }, 60_000);
});

describe('parseAt', () => {
  it('reads times on the clock of the app', () => {
    const at = (t: string, zone?: string) => parseAt(t, zone)?.toISOString();
    expect(at('2026-10-05T07:00', 'Europe/Istanbul')).toBe('2026-10-05T04:00:00.000Z');
    expect(at('2026-10-05', 'Europe/Istanbul')).toBe('2026-10-05T09:00:00.000Z');
    expect(at('2026-10-05T07:00Z', 'Europe/Istanbul')).toBe('2026-10-05T07:00:00.000Z');
    expect(at('2026-10-05T07:00+01:00')).toBe('2026-10-05T06:00:00.000Z');
    expect([at('2026-02-30'), at('2026-10-05T25:00'), at('tomorrow')]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('reminders of data that came late (faz-43/03a)', () => {
  it('says what came too late, and sends it from a day on', async () => {
    const yaml = readFileSync(join(APP, 'objects/hire.yaml'), 'utf8');
    put(
      'objects/hire.yaml',
      yaml.replace(
        'emails:\n',
        "  overdue: { date: back, after: 2, where: status=out, notify: [{ to: desk, title: '{tool} is overdue' }] }\nemails:\n",
      ),
    );
    const file = join(tmp, 'hires.csv');
    writeFileSync(file, 'tool,mail,back\nSaw,saw@x.test,2026-10-01\nAxe,axe@x.test,2026-10-02\n');
    await dataCommand(['import', APP, 'hire', file, '--user', 'bob@x.test', ...db], {});
    const at = ['--at', '2026-10-20T07:00'];
    const run = await jobs('run', APP, 'reminders', ...at);
    expect(run.stdout).toContain(
      `! hire.overdue: 2 reminder(s) of 2026-10-03 and later are too old to go by themselves\n  send them: specdesk jobs run ${APP} reminders --since 2026-10-03 --apply`,
    );
    const from = (...more: string[]) => jobs('run', APP, 'reminders', ...at, '--since', ...more);
    expect((await from('2026-10-04')).stdout).toMatch(/Axe is overdue/);
    expect((await from('2026-10-04')).stdout).not.toMatch(/Saw/);
    expect((await from('2026-10-03', '--only', 'hire.due')).stdout).toMatch(/: 0 notice\(s\)/);
    expect((await from('2026-10-03', '--only', 'hire.gone')).stderr).toMatch(
      /^jobs: no reminder or dated email 'hire\.gone'; there are: hire\.tomorrow, hire\.overdue, hire\.due/,
    );
    const nobody = '00000000-0000-7000-8000-000000000001';
    expect((await from('2026-10-03', '--tenant', nobody, '--apply')).stdout).toBe(
      'reminders: 0 told about',
    );
    expect((await from('2026-10-03', '--apply', '--only', 'hire')).stdout).toBe(
      'reminders: 2 told about',
    );
    expect((await from('2026-10-03', '--apply')).stdout).toBe('reminders: 0 told about');
    expect((await from('soon')).stderr).toMatch(/^jobs: --since takes a day that passed/);
    expect((await jobs('run', APP, 'sweep', '--since', '2026-10-01')).stderr).toMatch(
      /^jobs: --since, --only and --tenant go with jobs run <dir> reminders/,
    );
  }, 60_000);
});
