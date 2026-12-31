// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rules about other records: not while one is overdue, no two at the same time (faz-40/01b). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Ctx,
} from '../index.js';

const LATE = `{ none: loan, where: "customer={customer}&status=lent&due[lt]=$today", on: [lend],
      message: { en: Something is overdue, tr: Gecikmiş bir şey var } }`;
const files = (
  loan = LATE,
  room = '{ none: booking, where: "room={room}&starts[lt]={ends}&ends[gt]={starts}", message: The room is taken }',
) => [
  { path: 'app.yaml', text: 'app: lend\nlanguages: [en, tr]\nroles: [desk, own]\n' },
  {
    path: 'objects/customer.yaml',
    text: 'object: customer\nfields: { name: { type: text, required: true } }\npermissions: { desk: all, own: all }\n',
  },
  {
    path: 'objects/loan.yaml',
    text: `object: loan
fields:
  customer: { type: link, to: customer, required: true }
  due: { type: date }
  status: { type: select, options: [reserved, lent, back], default: reserved, readonly: true }
permissions: { desk: all, own: { ops: [read, create, update], only: own } }
checks:
  one_overdue: ${loan}
workflow:
  field: status
  transitions:
    lend: { from: reserved, to: lent }
    take: { from: lent, to: back }
`,
  },
  {
    path: 'objects/booking.yaml',
    text: `object: booking
fields:
  room: { type: text, required: true }
  starts: { type: datetime }
  ends: { type: datetime }
  note: { type: text }
permissions: { desk: all, own: { ops: [read, create], only: own } }
checks:
  free: ${room}
`,
  },
];
const told = (...at: Parameters<typeof files>) =>
  loadSpec(files(...at))
    .diagnostics.filter((d) => !d.code.startsWith('IN'))
    .map((d) => `${d.code} ${d.message}${d.hint ? ` (${d.hint})` : ''}`);

let db: Awaited<ReturnType<typeof testDb>>;
let model: SpecModel;
let desk: Ctx;
let own: Ctx;
const at = (day: string) =>
  createRecordService(db, model, { clock: () => new Date(`${day}T09:00:00Z`) });
const issue = async (work: Promise<unknown>) =>
  work.then(
    () => 'done',
    (e: { issues?: { target: string; code: string; message: string }[] }) =>
      e.issues?.map((i) => `${i.target} ${i.code} ${i.message}`).join() ?? String(e),
  );

beforeAll(async () => {
  expect(told()).toEqual([]);
  model = loadSpec(files()).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const as = async (role: string): Promise<Ctx> => {
    const u = await pf.createUser({ email: `${role}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    return { tenantId: t.id, userId: u.id, roles: [role] };
  };
  desk = await as('desk');
  own = await as('own');
}, 60_000);
afterAll(() => db.close());

describe('none', () => {
  it('refuses the transition while another record meets the filter, by the day of today', async () => {
    const jan = at('2027-01-10');
    const [ann, bob] = [
      await jan.insert(desk, 'customer', { name: 'Ann' }),
      await jan.insert(desk, 'customer', { name: 'Bob' }),
    ];
    const loan = (customer: string, who = desk) =>
      jan.insert(who, 'loan', { customer, due: '2027-01-15' });
    const first = await loan(ann.id);
    await jan.transition(desk, 'loan', first.id, 'lend', undefined);
    // Not overdue yet: a second one is fine. The record itself does not count.
    const second = await loan(ann.id);
    await jan.transition(desk, 'loan', second.id, 'lend', undefined);

    const later = at('2027-01-20');
    const third = await later.insert(desk, 'loan', { customer: ann.id, due: '2027-02-01' });
    const lend = () => issue(later.transition(desk, 'loan', third.id, 'lend', undefined));
    expect(await lend()).toBe('loan.customer DV029 Something is overdue');
    const of = await later.insert(desk, 'loan', { customer: bob.id, due: '2027-02-01' });
    expect(await issue(later.transition(desk, 'loan', of.id, 'lend', undefined))).toBe('done');
    // Records out of sight count too, and the refusal says nothing of them.
    const mine = await later.insert(own, 'loan', { customer: ann.id });
    expect(await issue(later.transition(own, 'loan', mine.id, 'lend', undefined))).toBe(
      'loan.customer DV029 Something is overdue',
    );
    for (const x of [first, second]) await later.transition(desk, 'loan', x.id, 'take', undefined);
    expect(await lend()).toBe('done');
  });

  it('keeps two bookings apart, asked for new ones and when their values change', async () => {
    const svc = at('2027-01-10');
    const book = (room: string, from: number, to: number) =>
      svc.insert(desk, 'booking', {
        room,
        starts: `2027-03-01T${from}:00:00Z`,
        ends: `2027-03-01T${to}:00:00Z`,
      });
    const a = await book('A & B', 10, 12);
    expect(await issue(book('A & B', 11, 13))).toBe('booking.room DV029 The room is taken');
    expect(await issue(book('C', 11, 13))).toBe('done');
    const b = await book('A & B', 12, 14);
    const set = (values: Record<string, unknown>) =>
      issue(svc.update(desk, 'booking', b.id, values as never, { latest: true }));
    expect(await set({ starts: '2027-03-01T11:30:00Z' })).toMatch(/DV029 The room is taken/);
    expect(await set({ note: 'tea' })).toBe('done');
    // An empty value breaks no rule; a deleted booking leaves the room free.
    expect(await issue(svc.insert(desk, 'booking', { room: 'A & B' }))).toBe('done');
    await svc.remove(desk, 'booking', a.id);
    expect(await set({ starts: '2027-03-01T11:30:00Z' })).toBe('done');
    expect(await issue(svc.restore(desk, 'booking', a.id))).toBe(
      'booking.room DV029 The room is taken',
    );
    // Two people at the same moment.
    const both = await Promise.all([issue(book('D', 10, 12)), issue(book('D', 11, 13))]);
    expect(both.sort()).toEqual(['booking.room DV029 The room is taken', 'done']);
  });
});

it('SD056: says what cannot work, with a way out', () => {
  const none = (x: string) => told(`{ ${x}, message: No }`);
  expect(none('must: due > today(), none: loan')).toEqual([
    "SD056 'one_overdue' has must and none (make two rules)",
  ]);
  expect(none('field: due')[0]).toMatch(
    /asks nothing \(must: a <= b, or none: <object> with where\)/,
  );
  expect(none('none: loan')[0]).toMatch(/none needs 'where'/);
  expect(none('none: loans, where: "customer={customer}"')[0]).toMatch(
    /object 'loans' not found \(did you mean 'loan'\?\)/,
  );
  expect(none('none: loan, where: status=lent').join()).toMatch(/names no value of the record/);
  expect(none('none: loan, where: "customer={due}"')[0]).toMatch(/both sides need the same type/);
  expect(none('none: loan, where: "customr={customer}"')[0]).toMatch(/did you mean 'customer'\?/);
  expect(none('none: loan, where: "customer={customer}", on: [lent]')[0]).toMatch(
    /'lent' is not a transition \(did you mean 'lend'\?\)/,
  );
  expect(none('must: due > today(), on: [lend]')[0]).toMatch(/'on' goes with none, not with must/);
});
