// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records that come back (faz-23/03): over months, a restart, a refusal and lost rights. */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx } from './records.js';
import { createRepeats, makeRepeats, type RepeatInput } from './repeats.js';

const spec = (extra = '', repeat = 'repeat: true'): SpecModel => {
  const { model, diagnostics } = loadSpec([
    {
      path: 'app.yaml',
      text: 'app: home\nlabel: Home\nroles: [boss, clerk, guest]\ntimezone: Europe/Istanbul\n',
    },
    {
      path: 'objects/bill.yaml',
      text: `object: bill
label: Bill
naming: "B-{####}"
title_field: name
${repeat}
fields:
  name: { type: text, required: true }
  day: { type: date, default: today }
  due: date
  amount: decimal
  ref: { type: text, unique: true }
  status: { type: select, options: [open, paid], readonly: true }
  ${extra}
workflow:
  field: status
  transitions: { pay: { from: open, to: paid } }
permissions: { boss: all, clerk: { ops: [read, create], only: own }, guest: [read] }
`,
    },
  ]);
  expect(diagnostics).toEqual([]);
  return model!;
};

const monthly: RepeatInput = {
  every: 'month',
  step: 1,
  next_on: '2027-01-31',
  ends_on: null,
  skip: [],
};
const NOW = new Date('2026-12-24T12:00:00Z');
/** Five past midnight in Istanbul. */
const night = (day: string) => new Date(Date.parse(`${day}T00:05:00+03:00`));

let db: Db;
let model: SpecModel;
let tenant: string;
let boss: Ctx;
let clerk: Ctx;
let id: string;
const repeats = (m = model) => createRepeats(db, m, () => NOW);
const records = () => createRecordService(db, model);
const bills = async () =>
  (await records().list(boss, 'bill', { sort: { field: 'record_name' } })).rows.map((r) => [
    r['record_name'],
    r['day'],
    r['due'],
    r['status'],
  ]);
const notices = async (who: Ctx) =>
  (
    await db.query<{ title: string }>(
      sql`SELECT title FROM sd_core.notifications WHERE user_id = ${who.userId!} ORDER BY id`,
    )
  ).map((n) => n.title);

beforeEach(async () => {
  model = spec();
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  tenant = (await pf.createTenant('T')).id;
  const person = async (name: string): Promise<Ctx> => {
    const u = await pf.createUser({ email: `${name}@x.io`, password: 'long-enough-password' });
    await pf.addMember(tenant, u.id, [name]);
    return { tenantId: tenant, userId: u.id, roles: [name] };
  };
  boss = await person('boss');
  clerk = await person('clerk');
  const bill = await records().insert(clerk, 'bill', {
    name: 'Rent',
    day: '2026-12-31',
    due: '2027-01-10',
    amount: '900',
    ref: 'R-1',
  });
  id = bill.id;
});
afterEach(() => db.close());

it('makes a copy a month over three months, once each, from the initial state', async () => {
  await records().transition(boss, 'bill', id, 'pay', 1);
  await repeats().set(clerk, 'bill', id, monthly);
  expect(await makeRepeats(db, model, night('2027-01-30'))).toBe(0);
  // Midnight has passed in Istanbul, not yet in UTC.
  expect(await makeRepeats(db, model, night('2027-01-31'))).toBe(1);
  // A restart, and a second process at the same time.
  const twice = await Promise.all([
    makeRepeats(db, model, night('2027-02-28')),
    makeRepeats(db, model, night('2027-02-28')),
  ]);
  expect(twice[0]! + twice[1]!).toBe(1);
  expect(await makeRepeats(db, model, night('2027-02-28'))).toBe(0);
  expect(await makeRepeats(db, model, night('2027-03-31'))).toBe(1);
  expect(await bills()).toEqual([
    ['B-0001', '2026-12-31', '2027-01-10', 'paid'],
    ['B-0002', '2027-01-31', '2027-02-10', 'open'],
    ['B-0003', '2027-02-28', '2027-03-10', 'open'],
    ['B-0004', '2027-03-31', '2027-04-10', 'open'],
  ]);
  expect(await notices(clerk)).toEqual(['Repeated: Rent', 'Repeated: Rent', 'Repeated: Rent']);
  const [r] = await repeats().list(clerk, 'bill');
  expect(r).toMatchObject({ title: 'Rent', next_on: '2027-04-30', problem: null, record_id: id });
  const copy = await records().get(clerk, 'bill', r!.last_id!);
  expect(copy).toMatchObject({ created_by: clerk.userId, amount: '900.000000', ref: null });
});

it('catches up on the days the server was down, and stops at the end', async () => {
  await repeats().set(clerk, 'bill', id, { ...monthly, ends_on: '2027-03-31', skip: ['amount'] });
  expect(await makeRepeats(db, model, night('2027-06-15'))).toBe(3);
  expect((await bills()).map((b) => b[1])).toEqual([
    '2026-12-31',
    '2027-01-31',
    '2027-02-28',
    '2027-03-31',
  ]);
  expect((await notices(clerk)).at(-1)).toBe('Repeated: Rent (the last one)');
  expect(await repeats().list(clerk, 'bill')).toEqual([]);
  const [copy] = (await records().list(clerk, 'bill', { sort: { field: 'day', dir: 'desc' } }))
    .rows;
  expect(copy!['amount']).toBeNull();
  // Years behind: a run makes only so many.
  await repeats().set(clerk, 'bill', id, { ...monthly, every: 'day' });
  expect(await makeRepeats(db, model, night('2028-01-31'))).toBe(60);
});

it('says once why a copy was refused and makes it when that is put right', async () => {
  await repeats().set(clerk, 'bill', id, monthly);
  // A field that is now required and that the old record does not have.
  const strict = spec('cost_center: { type: text, required: true }');
  await db.query(sql`ALTER TABLE app_home.bill ADD COLUMN cost_center text`);
  expect(await makeRepeats(db, strict, night('2027-01-31'))).toBe(0);
  expect(await makeRepeats(db, strict, night('2027-02-01'))).toBe(0);
  const said = await notices(clerk);
  expect(said).toHaveLength(1);
  expect(said[0]).toMatch(/^Not repeated on 2027-01-31: .*cost_center/);
  expect((await repeats(strict).get(clerk, 'bill', id))!.problem).toMatch(/cost_center DV\d+/);
  expect(await bills()).toHaveLength(1);
  expect(await makeRepeats(db, model, night('2027-02-02'))).toBe(1);
  expect((await repeats().get(clerk, 'bill', id))!.problem).toBeNull();
  expect((await bills())[1]![1]).toBe('2027-01-31');
});

it('has the rights the person has then', async () => {
  await repeats().set(clerk, 'bill', id, monthly);
  const roles = (r: string[]) =>
    db.query(sql`UPDATE sd_core.memberships SET roles = ${r} WHERE user_id = ${clerk.userId!}`);
  await roles(['guest']);
  expect(await makeRepeats(db, model, night('2027-01-31'))).toBe(0);
  expect((await repeats().get(boss, 'bill', id))!.problem).toMatch(/PE001/);
  await roles(['clerk']);
  await db.query(sql`UPDATE sd_core.users SET active = false WHERE id = ${clerk.userId!}`);
  expect(await makeRepeats(db, model, night('2027-02-01'))).toBe(0);
  expect((await repeats().get(boss, 'bill', id))!.problem).toMatch(/not active/);
  // Whoever sets it anew takes it over.
  await repeats().set(boss, 'bill', id, { ...monthly, next_on: '2027-02-05' });
  expect(await makeRepeats(db, model, night('2027-02-05'))).toBe(1);
  // The record is gone: nothing to copy, until it is restored or the rhythm removed.
  await records().remove(boss, 'bill', id);
  expect(await makeRepeats(db, model, night('2027-03-05'))).toBe(0);
  expect((await notices(boss)).at(-1)).toMatch(/^Not repeated on 2027-03-05: .*DA003/);
});

it('shows and takes rhythms only where the person may', async () => {
  const [own, hers] = [repeats(), clerk];
  const other = await records().insert(boss, 'bill', { name: 'Secret' });
  await own.set(boss, 'bill', other.id, monthly);
  await expect(own.get(hers, 'bill', other.id)).rejects.toThrow('DA003');
  await expect(own.set(hers, 'bill', other.id, monthly)).rejects.toThrow('DA003');
  await expect(own.remove(hers, 'bill', other.id)).rejects.toThrow('DA003');
  expect(await own.list(hers, 'bill')).toEqual([]);
  const guest = { ...boss, roles: ['guest'] };
  await expect(own.set(guest, 'bill', id, monthly)).rejects.toThrow('PE001');
  await expect(own.remove(guest, 'bill', id)).rejects.toThrow('PE001');
  expect(await own.list(guest, 'bill')).toHaveLength(1);

  const set = (more: Partial<RepeatInput>) => own.set(hers, 'bill', id, { ...monthly, ...more });
  await expect(set({ next_on: '2026-12-24' })).rejects.toThrow('PL037');
  await expect(set({ next_on: '2027-02-30' })).rejects.toThrow('PL037');
  await expect(set({ ends_on: '2027-01-01' })).rejects.toThrow('PL037');
  await expect(set({ step: 0 })).rejects.toThrow('PL037');
  await expect(set({ skip: ['nope'] })).rejects.toThrow('PL037');
  await expect(repeats(spec('', '')).set(hers, 'bill', id, monthly)).rejects.toThrow('PL037');
  // An object that no longer repeats keeps still.
  expect(await makeRepeats(db, spec('', ''), night('2027-01-31'))).toBe(0);
  await own.remove(boss, 'bill', other.id);
  expect(await own.get(boss, 'bill', other.id)).toBeNull();
});
