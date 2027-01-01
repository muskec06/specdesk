// SPDX-License-Identifier: AGPL-3.0-or-later
/** Saved lists, report emails and calendar addresses by command (faz-43/03b). */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCalendarFeeds, createPgliteDb, createPlatform } from '@specdesk/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dataCommand } from './data.js';
import { run } from './index.js';

const tmp = mkdtempSync(join(tmpdir(), 'specdesk-saved-'));
const APP = join(tmp, 'lets');
const data = join(tmp, 'pg');
const db = ['--pglite', data];
const saved = (who: string, ...args: string[]) =>
  dataCommand(['saved', APP, ...args, '--user', `${who}@x.test`, ...db], {
    PUBLIC_URL: 'https://lets.test/',
  });
const idOf = (out: string) => /[0-9a-f-]{36}/.exec(out)![0];

beforeAll(async () => {
  for (const d of ['objects', 'views']) mkdirSync(join(APP, d), { recursive: true });
  const put = (file: string, text: string) => writeFileSync(join(APP, file), text);
  put('app.yaml', 'app: lets\nroles: [office, viewer]\ncurrency: EUR\n');
  put(
    'objects/rent.yaml',
    'object: rent\ntitle_field: name\nfields:\n  name: text\n  due_on: date\n  open: { type: money, read: [office] }\npermissions: { office: all, viewer: [read] }\n',
  );
  put('objects/note.yaml', 'object: note\nfields:\n  text: text\npermissions: { office: all }\n');
  put(
    'views/rent.yaml',
    'object: rent\nviews:\n  arrears: { type: report, group_by: name, measures: ["sum:open"] }\n  month: { type: calendar, date_field: due_on }\n  all: { type: list, columns: [name] }\n  boss: { type: report, group_by: name, measures: [count], roles: [office] }\n',
  );
  const apply = await run(['db', 'apply', APP, ...db]);
  expect(apply).toMatchObject({ code: 0, stderr: '' });
  const pg = await createPgliteDb(data);
  const pf = createPlatform(pg);
  const tenant = await pf.createTenant('Lets');
  for (const [who, role] of [
    ['ann', 'office'],
    ['vic', 'viewer'],
  ] as const)
    await pf.addMember(tenant.id, (await pf.createUser({ email: `${who}@x.test` })).id, [role]);
  await pg.close();
}, 60_000);
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('data saved', () => {
  it('keeps a list, and changes the one of the same name', async () => {
    expect((await saved('ann')).stdout).toBe('nothing saved');
    const made = await saved(
      'ann',
      '/rent?open[gt]=0&sort=-due_on',
      ...['--name', 'Arrears', '--shared', '--default', '--columns', 'name, open'],
    );
    expect(made.stderr).toBe('');
    const id = idOf(made.stdout);
    expect(made.stdout).toBe(
      `saved ${id} list "Arrears" /rent?open[gt]=0&sort=-due_on  (shared; opens first; columns name, open)`,
    );
    const again = await saved('ann', '/rent?open[gt]=5', '--name', 'Arrears');
    expect(again.stdout).toBe(
      `changed ${id} list "Arrears" /rent?open[gt]=5  (shared; opens first; columns name, open)`,
    );
    // Shared with who may read it all: the viewer does not see `open`.
    expect((await saved('vic')).stdout).toBe('nothing saved');
    expect((await saved('vic', '--remove', id)).stderr).toMatch(/PL006 nothing of this person/);
    expect((await saved('ann', '--remove', id)).stdout).toBe(`removed list ${id}`);
  }, 60_000);

  it('a name somebody chose stays on its line', async () => {
    const made = await saved('ann', '/rent', '--name', 'a\nremoved list x', '--shared');
    const seen = (await saved('vic')).stdout.split('\n');
    expect(seen).toHaveLength(1);
    expect((await saved('ann', '--remove', idOf(made.stdout))).code).toBe(0);
  }, 60_000);

  it('refuses what the person may not do', async () => {
    expect((await saved('vic', '/rent?open[gt]=0', '--name', 'x')).stderr).toMatch(/QL001/);
    expect((await saved('vic', '/rent', '--name', 'x', '--shared')).stderr).toMatch(/PL007/);
    expect((await saved('vic', '/note', '--name', 'x')).stderr).toMatch(/^note PE001/);
    expect((await saved('vic', '/rent/views/arrears', '--every', 'day')).code).toBe(1);
    expect((await saved('vic')).stdout).toBe('nothing saved');
  }, 60_000);

  it('asks for a report by email and gives a calendar address', async () => {
    const mail = ['/rent/views/arrears?name=Ann', '--every', 'month', '--attach', 'pdf'];
    const made = await saved('ann', ...mail, '--skip-empty');
    expect(made.stdout).toMatch(
      /^saved \S+ email every month, next \S+; to see it: .*\n.*SMTP_URL/,
    );
    const show = (who: string) => saved(who, '--show', idOf(made.stdout));
    expect((await show('ann')).stdout).toMatch(
      /^Subject: .*Lets {2}\(empty: it would not go out\)\n/,
    );
    const on = (day: string) => saved('ann', '--show', idOf(made.stdout), '--at', day);
    expect(await on('2026-11-01')).toMatchObject({ code: 0, stderr: '' });
    expect((await on('2026-02-30')).stderr).toMatch(/--at <YYYY-MM-DD> goes with --show/);
    expect((await show('vic')).stderr).toMatch(/PL036 no report email of this person/);
    const feed = (await saved('ann', '/rent/views/month')).stdout;
    // The same question written another way is the same email.
    await saved('ann', '/rent/views/arrears?name%5Blike%5D=A', '--every', 'day');
    const like = await saved('ann', '/rent/views/arrears?name[like]=A', '--every', 'week');
    expect((await saved('ann')).stdout.match(/\[like\]/g)).toHaveLength(1);
    await saved('ann', '--remove', idOf(like.stdout));
    const long = `/rent/views/month?name=${'x'.repeat(2000)}`;
    expect((await saved('ann', long)).stderr).toMatch(/AP001 a filter has at most 2000/);
    const key = /^https:\/\/lets\.test\/api\/v1\/_calendar\.ics\?key=(\S+)$/m.exec(feed)![1]!;
    const pg = await createPgliteDb(data);
    try {
      expect(await createCalendarFeeds(pg, 'lets').open(key)).toMatchObject({
        object: 'rent',
        view: 'month',
        ended: false,
        ctx: { roles: ['office'] },
      });
    } finally {
      await pg.close();
    }
    const all = (await saved('ann')).stdout.split('\n');
    expect(all).toEqual([
      expect.stringMatching(
        /email every month \/rent\/views\/arrears\?name=Ann, with pdf, not when empty; next /,
      ),
      expect.stringMatching(/calendar \/rent\/views\/month; last asked for /),
    ]);
    for (const line of all)
      expect((await saved('ann', '--remove', idOf(line))).stdout).toMatch(/^removed /);
    expect((await saved('ann')).stdout).toBe('nothing saved');
  }, 60_000);

  it('says what an address needs', async () => {
    const no = async (...args: string[]) => {
      const r = await saved('ann', ...args);
      return [r.code, r.stderr.split('\n')[0]];
    };
    expect(await no('/rent')).toEqual([2, 'data: a saved list needs --name']);
    expect(await no('--name', 'x')).toEqual([
      2,
      'data: say the address first: "/<object>?<filter>"',
    ]);
    expect(await no('/rent/views/arrears')).toEqual([
      2,
      'data: a report by email needs --every day, week or month',
    ]);
    expect((await no('/rent/views/month', '--every', 'day'))[1]).toMatch(/not a calendar$/);
    expect((await no('/rent', '--every', 'day', '--name', 'x'))[1]).toMatch(/go with a report/);
    const vic = await saved('vic', '/rent/views/boss', '--every', 'month');
    expect(vic.stderr).toBe('rent.boss PE001 boss is for office');
    expect((await no('/rent/views/all'))[1]).toBe(
      "rent.all AP003 no report or calendar 'all' on rent",
    );
    expect((await no('/rent/views/arrears', '--every', 'hour'))[1]).toMatch(/--every is day, week/);
  }, 60_000);
});
