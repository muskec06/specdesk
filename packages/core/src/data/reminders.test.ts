// SPDX-License-Identifier: AGPL-3.0-or-later
/** Reminders from dates (D-252): the clock moves over the days around a date. */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeAll, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createNotifier, type Notifier } from '../notify/notify.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { lateReminders, reminderDays, sendReminders } from './reminders.js';

const { model: loaded, diagnostics } = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: lets\ntimezone: Europe/Istanbul\ncurrency: TRY\nroles: [agent, boss, own]\n',
  },
  {
    path: 'objects/lease.yaml',
    text: `object: lease
fields:
  name: { type: text, required: true }
  ends_on: date
  paid_at: datetime
  rent: { type: money, read: [boss] }
  keeper: { type: link, to: user }
  state: { type: select, options: [active, over], default: active, readonly: true }
permissions:
  agent: all
  boss: all
  own: { ops: [read], only: own }
workflow:
  field: state
  transitions: { end: { from: active, to: over, roles: [agent] } }
  amend: { from: [over], roles: [agent] }
reminders:
  soon:
    date: ends_on
    before: 30
    where: state=active
    notify:
      - { to: keeper, title: "{name}{rent} ends on {ends_on}" }
      - { to: boss, title: "{name} ({rent}) ends" }
      - { to: own, title: "never" }
  paid: { date: paid_at, after: 1, notify: [{ to: $creator, title: "{name} was paid" }] }
`,
  },
]);

let db: Db;
let model: SpecModel;
let svc: RecordService;
let agent: Ctx;
let keeper: string;
let tenant: string;

beforeAll(async () => {
  expect(diagnostics).toEqual([]);
  model = loaded!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const other = await pf.createTenant('Other');
  const t = await pf.createTenant('T');
  tenant = t.id;
  const user = async (name: string, roles: string[], of = t.id) => {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(of, u.id, roles);
    return u.id;
  };
  agent = { tenantId: t.id, userId: await user('agent', ['agent']), roles: ['agent'] };
  keeper = await user('keeper', ['agent']);
  await user('boss', ['boss']);
  await user('own', ['own']);
  await user('stranger', ['boss'], other.id);
  svc = createRecordService(db, model);
}, 60_000);

const at = (day: string, time = '06:10') => new Date(`${day}T${time}:00+03:00`);
/** What people got since the last look, `who: title`. */
const heard = async () => {
  const rows = await db.query<{ email: string; title: string }>(
    sql`DELETE FROM sd_core.notifications n USING sd_core.users u WHERE u.id = n.user_id
      RETURNING u.email, n.title`,
  );
  return rows.map((r) => `${r.email.split('@')[0]}: ${r.title}`).sort();
};
const lease = (name: string, more: Record<string, unknown>) =>
  svc.insert(agent, 'lease', { name, ...more });

it('knows the days a rule speaks up for', () => {
  expect(reminderDays({ before: 30 }, '2027-03-01')).toEqual(['2027-03-01', '2027-03-31']);
  expect(reminderDays({ before: 0 }, '2027-03-01')).toEqual(['2027-02-22', '2027-03-01']);
  expect(reminderDays({ after: 1 }, '2027-03-01')).toEqual(['2027-02-21', '2027-02-28']);
  // From a day on, when the data came late; "ends in 30 days" is not said afterwards.
  expect(reminderDays({ after: 1 }, '2027-03-01', '2027-02-01')).toEqual([
    '2027-01-31',
    '2027-02-28',
  ]);
  expect(reminderDays({ before: 30 }, '2027-03-01', '2027-02-01')[0]).toBe('2027-03-01');
  expect(reminderDays({ after: 1 }, '2027-03-01', '2027-02-27')[0]).toBe('2027-02-21');
});

it('tells each person once, in what they may read, and again when the date moves', async () => {
  const all = { tenantId: tenant };
  const doc = await svc.insert(all, 'lease', {
    name: 'Shop',
    ends_on: '2027-03-31',
    keeper,
    rent: '500',
  });
  expect(await sendReminders(db, model, at('2027-02-28'))).toBe(0);
  expect(await heard()).toEqual([]);
  // Two servers at once, and a restart later that day.
  await Promise.all([1, 2].map(() => sendReminders(db, model, at('2027-03-01'))));
  expect(await sendReminders(db, model, at('2027-03-01', '09:00'))).toBe(0);
  expect(await heard()).toEqual(['boss: Shop (500.00) ends', 'keeper: Shop ends on 2027-03-31']);
  expect(await sendReminders(db, model, at('2027-03-20'))).toBe(0);
  await svc.update(agent, 'lease', doc.id, { ends_on: '2027-06-30', version: doc.version });
  expect(await sendReminders(db, model, at('2027-03-21'))).toBe(0);
  expect(await sendReminders(db, model, at('2027-06-01'))).toBe(1);
  expect(await heard()).toHaveLength(2);
});

it('catches up on days the server was down, not on years', async () => {
  await lease('Late', { ends_on: '2028-01-20', keeper });
  // Entered or missed after the day, still before the end.
  expect(await sendReminders(db, model, at('2028-01-10'))).toBe(1);
  await lease('Past', { ends_on: '2028-01-05', keeper });
  expect(await sendReminders(db, model, at('2028-01-10'))).toBe(0);
  await heard();
  // 23:30 UTC on the 4th is the 5th in Istanbul: one day later is the 6th.
  await lease('Flat', { paid_at: '2028-02-04T23:30:00Z' });
  await lease('Old', { paid_at: '2026-02-04T23:30:00Z' });
  expect(await sendReminders(db, model, at('2028-02-05'))).toBe(0);
  expect(await sendReminders(db, model, at('2028-02-09'))).toBe(1);
  expect(await heard()).toEqual(['agent: Flat was paid']);
});

it('goes on past a notice that failed, and sends it at the next run', async () => {
  await lease('Bad', { ends_on: '2031-01-20', keeper });
  await lease('Good', { ends_on: '2031-01-20', paid_at: '2031-01-08T10:00:00Z' });
  const own = createNotifier();
  const broken: Notifier = {
    notify: (tx, n) =>
      n.title.startsWith('Bad') ? Promise.reject(new Error('mail is down')) : own.notify(tx, n),
  };
  await expect(sendReminders(db, model, at('2031-01-10'), broken)).rejects.toThrow('mail is down');
  expect(await heard()).toContain('agent: Good was paid');
  await sendReminders(db, model, at('2031-01-10'));
  expect(await heard()).toContain('keeper: Bad ends on 2031-01-20');
});

it('leaves out records the rule does not name, deleted and replaced ones', async () => {
  const over = await lease('Over', { ends_on: '2029-01-20', keeper });
  const gone = await lease('Gone', { ends_on: '2029-01-20', keeper });
  const wrong = await lease('Wrong', { paid_at: '2029-01-08T10:00:00Z' });
  await svc.transition(agent, 'lease', over.id, 'end', over.version);
  await svc.remove(agent, 'lease', gone.id, gone.version);
  const ended = await svc.transition(agent, 'lease', wrong.id, 'end', wrong.version);
  await svc.amend(agent, 'lease', wrong.id, ended.version, { values: { name: 'Right' } });
  expect(await sendReminders(db, model, at('2029-01-10'))).toBe(1);
  expect(await heard()).toEqual(['agent: Right was paid']);
  // A person who left hears nothing.
  await lease('Alone', { ends_on: '2030-01-20', keeper });
  await db.query(sql`UPDATE sd_core.memberships SET active = false
    WHERE user_id = ${keeper} AND tenant_id = ${tenant}`);
  await sendReminders(db, model, at('2030-01-10'));
  expect(await heard()).toEqual(['boss: Alone () ends']);
});

it('counts what came too late and sends it from a day on, once', async () => {
  const now = at('2028-03-01');
  const names = async () => (await heard()).map((x) => x.split(': ')[1]);
  await sendReminders(db, model, now);
  await heard();
  // Paid on the evening of the 9th in UTC: the 10th here.
  await lease('Late', { paid_at: '2028-02-09T22:30:00Z' });
  await lease('Older', { paid_at: '2028-01-05T09:00:00Z' });
  await lease('Years ago', { paid_at: '2026-01-05T09:00:00Z' });
  await lease('In time', { paid_at: '2028-02-27T09:00:00Z' });
  const gone = await lease('Gone', { paid_at: '2028-02-10T09:00:00Z' });
  await svc.remove(agent, 'lease', gone.id, gone.version);
  const late = { tenantId: tenant, object: 'lease', name: 'paid', email: false };
  expect(await lateReminders(db, model, now)).toEqual([{ ...late, n: 2, first: '2028-01-06' }]);
  expect(await lateReminders(db, model, now, () => false)).toEqual([]);
  expect(await sendReminders(db, model, now)).toBe(1);
  expect(await names()).toEqual(['In time was paid']);
  expect(await sendReminders(db, model, now, undefined, { since: '2028-02-11' })).toBe(1);
  expect(await names()).toEqual(['Late was paid']);
  expect(await lateReminders(db, model, now)).toEqual([{ ...late, n: 1, first: '2028-01-06' }]);
  expect(await sendReminders(db, model, now, undefined, { since: '2028-01-06' })).toBe(1);
  expect(await sendReminders(db, model, now, undefined, { since: '2028-01-06' })).toBe(0);
  expect(await lateReminders(db, model, now)).toEqual([]);
});
