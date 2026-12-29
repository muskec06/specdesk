// SPDX-License-Identifier: AGPL-3.0-or-later
/** An app in Istanbul at 22:30 UTC: there it is already tomorrow (faz-22/01a). */
import {
  alignReportMails,
  applyMigration,
  createJobRunner,
  createPlatform,
  createRecordService,
  createReportMails,
  drainOutbox,
  exportRows,
  parseQuery,
  queueReportMails,
  sql,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
  type ListQuery,
} from '@specdesk/core';
import { allows, loadSpec, type SpecModel } from '@specdesk/spec';
import { matches } from '@specdesk/ui';
import { createRecordSource, loadReportView } from '@specdesk/ui/node';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { reportBuilder } from './report-mails.js';

const model: SpecModel = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: clinic\nroles: [boss, today_only]\ntimezone: Europe/Istanbul\njobs: { nightly: { cron: "0 5 * * *", hook: nightly } }\n',
  },
  {
    path: 'objects/visit.yaml',
    text: `object: visit
naming: "V-{YYYY}{MM}{DD}-{##}"
fields:
  day: { type: date, default: today }
  seen: { type: datetime, default: now }
  noted: { type: date, computed: "today()" }
  hours: { type: decimal, scale: 1, computed: "hours_between(day, seen)" }
permissions: { boss: all, today_only: { ops: [read], where: "seen[gte]=$today" } }
hooks: { before_save: check }
`,
  },
  { path: 'hooks/visit.ts', text: 'export function check() {}\n' },
  { path: 'hooks/_jobs.ts', text: 'export function nightly() {}\n' },
  {
    path: 'views/visit.yaml',
    text: 'object: visit\nviews: { by_day: { type: report, group_by: ["seen:day"], measures: [count] } }\n',
  },
]).model!;

let db: Db;
let boss: Ctx;
const NOW = new Date('2026-12-23T22:30:00Z');
const hookDays: string[] = [];
let records: ReturnType<typeof createRecordService>;

beforeAll(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const tenant = (await pf.createTenant('T')).id;
  const u = await pf.createUser({ email: 'boss@x.io' });
  await pf.addMember(tenant, u.id, ['boss']);
  boss = { tenantId: tenant, userId: u.id, roles: ['boss'] };
  records = createRecordService(db, model, {
    hooks: new Map([
      ['visit', { before_save: [{ name: 'check', fn: (ctx) => void hookDays.push(ctx.today) }] }],
    ]),
  });
  await records.insert(boss, 'visit', {});
  // Half an hour before midnight there.
  await records.insert(boss, 'visit', { day: '2026-12-23', seen: '2026-12-23T20:30:00Z' });
});
afterAll(async () => {
  vi.useRealTimers();
  await db.close();
});

const list = async (query: string, ctx = boss) =>
  (
    await records.list(
      ctx,
      'visit',
      parseQuery(model.objects[0]!, new URLSearchParams(query), ctx) as ListQuery,
    )
  ).rows.map((r) => r.record_name);

it('writes the day of the app: default, formula, record name, hook', async () => {
  const [r] = (await records.list(boss, 'visit', { sort: [{ field: 'seen', dir: 'desc' }] })).rows;
  expect(r).toMatchObject({
    record_name: 'V-20261224-01',
    day: '2026-12-24',
    noted: '2026-12-24',
    seen: NOW.toISOString(),
    hours: '1.5',
  });
  expect(hookDays).toEqual(['2026-12-24', '2026-12-24']);
});

it('filters by the day of the app, in rules too', async () => {
  expect(await list('day=$today')).toEqual(['V-20261224-01']);
  expect(await list('seen[gte]=$today')).toEqual(['V-20261224-01']);
  expect(await list('', { ...boss, roles: ['today_only'] })).toEqual(['V-20261224-01']);
});

it('reads a day on a time as that whole day of the app (D-246), in lists and rules', async () => {
  // Seen at 01:30 on the 24th and 23:30 on the 23rd; one was not seen at all.
  await records.update(boss, 'visit', (await records.insert(boss, 'visit', {})).id, {
    version: 1,
    seen: null,
  });
  const all = (await records.list(boss, 'visit', {})).rows;
  const def = model.objects[0]!;
  const same = async (query: string) => {
    const names = (await list(query)).sort();
    const rule = [{ where: query }];
    expect(
      all
        .filter((d) => allows(def, rule, d))
        .map((d) => d.record_name)
        .sort(),
      `the rule '${query}' decides as the list does`,
    ).toEqual(names);
    expect(
      all
        .filter((d) => matches(query, d, def))
        .map((d) => d.record_name)
        .sort(),
      `the form rule '${query}' too`,
    ).toEqual(names);
    return names.map((n) => String(n).slice(-2)).join(' ');
  };
  expect(await same('seen=2026-12-24')).toBe('01');
  expect(await same('seen=2026-12-23')).toBe('02');
  expect(await same('seen=$today')).toBe('01');
  expect(await same('seen[ne]=2026-12-23')).toBe('01 03');
  expect(await same('seen[in]=2026-12-23,2026-12-24')).toBe('01 02');
  expect(await same('seen[in]=2026-12-20,2026-12-23T22:30:00Z')).toBe('01');
  expect(await same('seen[lte]=2026-12-23')).toBe('02');
  expect(await same('seen[lt]=2026-12-24')).toBe('02');
  expect(await same('seen[gt]=2026-12-23')).toBe('01');
  expect(await same('seen[gt]=$today')).toBe('');
  expect(await same('seen[gte]=2026-12-23')).toBe('01 02');
  await records.remove(boss, 'visit', all.find((d) => d['seen'] === null)!.id);
});

it('groups a report by its days; a group opens the same records', async () => {
  const vm = await loadReportView(
    createRecordSource(db, model, boss, NOW),
    model,
    'visit',
    'by_day',
    '',
    { lang: 'en', now: NOW, roles: ['boss'] },
  );
  expect(vm.rows.map((r) => r.cells)).toEqual([
    ['Dec 23, 2026', '1'],
    ['Dec 24, 2026', '1'],
  ]);
  expect(await list(vm.rows[1]!.href!.split('?')[1]!)).toEqual(['V-20261224-01']);
});

it('exports hours of its clock that an import reads back', async () => {
  let csv = '';
  for await (const x of exportRows(records, model, boss, 'visit', {}, { format: 'csv' })) csv += x;
  expect(csv).toContain('2026-12-24T01:30:00+03:00');
  expect(new Date('2026-12-24T01:30:00+03:00')).toEqual(NOW);
});

it('emails at 05:00 there, also after the time zone was changed', async () => {
  const input = { object: 'visit', view: 'by_day', query: 'seen[gte]=$today', skip_empty: false };
  const inUtc = createReportMails(db, { name: 'clinic' }, () => NOW);
  const old = await inUtc.save(boss, { ...input, every: 'day' });
  expect(new Date(old.next_run_at).toISOString()).toBe('2026-12-24T05:00:00.000Z');
  await alignReportMails(db, model.app, NOW);
  const [mail] = await inUtc.list(boss);
  expect(new Date(mail!.next_run_at).toISOString()).toBe('2026-12-24T02:00:00.000Z');
  const build = reportBuilder(db, () => model, '.');
  const at = new Date('2026-12-24T02:00:05Z');
  expect(await queueReportMails(db, model.app, build, at)).toBe(1);
  expect(await queueReportMails(db, model.app, build, at)).toBe(0);
  let text = '';
  await drainOutbox(db, async (m) => void (text = m.text));
  expect(text).toContain('Dec 24, 2026');
  expect(text).not.toContain('Dec 23, 2026');
});

it('runs jobs on its clock and starts anew when the zone changes', async () => {
  const days: string[] = [];
  let time = NOW;
  const runner = (m: SpecModel) =>
    createJobRunner({
      db,
      model: m,
      jobs: new Map([['nightly', (ctx) => void days.push(ctx.today)]]),
      system: [{ name: 'sd:utc', cron: '0 5 * * *', utc: true, run: async () => {} }],
      clock: () => time,
    });
  const next = async (name: string) => {
    const [r] = await db.query<{ next_run_at: string }>(
      sql`SELECT next_run_at FROM sd_core.jobs WHERE name = ${name}`,
    );
    return new Date(r!.next_run_at).toISOString();
  };
  await runner({ ...model, app: { ...model.app, timezone: undefined } as never }).tick();
  expect(await next('nightly')).toBe('2026-12-24T05:00:00.000Z');
  await runner(model).tick();
  expect([await next('nightly'), await next('sd:utc')]).toEqual([
    '2026-12-24T02:00:00.000Z',
    '2026-12-24T05:00:00.000Z',
  ]);
  time = new Date('2026-12-24T02:00:10Z');
  expect((await runner(model).tick()).map((r) => r.status)).toEqual(['ok']);
  expect(days).toEqual(['2026-12-24']);
});
