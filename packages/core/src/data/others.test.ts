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
  type Db,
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

describe('what the review of phase 40 found (faz-40/05)', () => {
  const load = (objects: Record<string, string>) => {
    const { model, diagnostics } = loadSpec([
      { path: 'app.yaml', text: 'app: hall\ncurrency: EUR\nroles: [desk, boss]\n' },
      ...Object.entries(objects).map(([name, text]) => ({
        path: `objects/${name}.yaml`,
        text: `object: ${name}\npermissions: { desk: all, boss: all }\n${text}`,
      })),
    ]);
    expect(diagnostics).toEqual([]);
    return model!;
  };
  const slot = 'room={room}&day={day}';
  const model = load({
    booking: `fields:
  room: { type: text }
  day: { type: date }
  status: { type: select, options: [open, off], default: open }
checks:
  free: { none: booking, where: "${slot}&status=open", message: taken }
  works: { none: works, where: "${slot}", message: closed }
`,
    works: `fields: { room: { type: text }, day: { type: date } }
checks: { free: { none: booking, where: "${slot}&status=open", message: booked } }
`,
    permit: `fields:
  plate: { type: text, required: true }
  status: { type: select, options: [draft, valid], default: draft, readonly: true }
checks:
  one: { none: permit, where: "plate={plate}", message: has one }
workflow:
  field: status
  initial: draft
  final: [valid]
  transitions: { ok: { from: draft, to: valid } }
  amend: { from: [valid], roles: [desk] }
`,
    pass: `fields:
  plate: { type: text }
  status: { type: select, options: [draft, valid], default: draft, readonly: true }
checks:
  one: { none: pass, where: "plate={plate}&status=valid", on: [ok], message: one valid }
workflow: { field: status, transitions: { ok: { from: draft, to: valid } } }
`,
    product: `fields: { cost: { type: money, read: [boss], write: [boss] } }
`,
    sale: `fields:
  product: { type: link, to: product }
  cost: { type: money, fetch: product.cost, read: [boss] }
  floor: { type: money, default: "= cost * 2", max: 100, read: [boss], write: [boss] }
`,
  });
  let db: Db;
  let desk: Ctx;
  let boss: Ctx;
  let svc: ReturnType<typeof createRecordService>;
  const said = (p: Promise<unknown>) =>
    p.then(
      () => 'done',
      (e: Error) => e.message,
    );
  beforeAll(async () => {
    db = await testDb();
    await applyMigration(db, toPhysical(model));
    const pf = createPlatform(db);
    const t = await pf.createTenant('T');
    const as = async (role: string): Promise<Ctx> => {
      const u = await pf.createUser({ email: `${role}@x.test` });
      await pf.addMember(t.id, u.id, [role]);
      return { tenantId: t.id, userId: u.id, roles: [role] };
    };
    [desk, boss] = [await as('desk'), await as('boss')];
    svc = createRecordService(db, model);
  });
  afterAll(() => db.close());

  it('does not say a value worked out that the person may not read', async () => {
    const p = await svc.insert(boss, 'product', { cost: '77.13' });
    const no = await said(svc.insert(desk, 'sale', { product: p.id }));
    expect(no).toMatch(/^sale DV005 a value worked out here is out of its limits/);
    expect(no).not.toMatch(/154|floor|cost/);
    expect(await said(svc.insert(boss, 'sale', { product: p.id }))).toMatch(
      /sale\.floor DV005 .*154\.26/,
    );
  });

  it('asks when a record of the same kind opens again, not when it closes', async () => {
    const day = '2027-01-02';
    const a = await svc.insert(desk, 'booking', { room: 'A', day });
    const set = (id: string, status: string) =>
      said(svc.update(desk, 'booking', id, { status } as never, { latest: true }));
    expect(await set(a.id, 'off')).toBe('done');
    const b = await svc.insert(desk, 'booking', { room: 'A', day });
    expect(await set(a.id, 'open')).toMatch(/DV029 taken/);
    expect(await set(b.id, 'off')).toBe('done');
    expect(await set(a.id, 'open')).toBe('done');
    expect(await set(b.id, 'off')).toBe('done');
    // An empty text is no room.
    expect(await said(svc.insert(desk, 'booking', { room: '', day }))).toBe('done');
  });

  it('lets a record be corrected; the corrected one counts no more', async () => {
    const p = await svc.insert(desk, 'permit', { plate: 'X' });
    await svc.transition(desk, 'permit', p.id, 'ok', undefined);
    const next = await svc.amend(desk, 'permit', p.id, undefined);
    expect(next['amends']).toBe(p.id);
    expect(await said(svc.insert(desk, 'permit', { plate: 'X' }))).toMatch(/DV029 has one/);
  });

  it('asks the rules of the steps when a deleted record comes back', async () => {
    const make = async () => {
      const p = await svc.insert(desk, 'pass', { plate: 'X' });
      await svc.transition(desk, 'pass', p.id, 'ok', undefined);
      return p.id;
    };
    const first = await make();
    await svc.remove(desk, 'pass', first);
    const second = await make();
    expect(await said(svc.restore(desk, 'pass', first))).toMatch(/DV029 one valid/);
    await svc.remove(desk, 'pass', second);
    expect(await said(svc.restore(desk, 'pass', first))).toBe('done');
  });

  it('goes on asking where the step led, not before it', async () => {
    const a = await svc.insert(desk, 'pass', { plate: 'M' });
    const b = await svc.insert(desk, 'pass', { plate: 'M' });
    const c = await svc.insert(desk, 'pass', { plate: 'N' });
    for (const x of [a, c]) await svc.transition(desk, 'pass', x.id, 'ok', undefined);
    const plate = (id: string, to: string) =>
      said(svc.update(desk, 'pass', id, { plate: to } as never, { latest: true }));
    expect(await plate(c.id, 'M')).toMatch(/DV029 one valid/);
    expect(await plate(b.id, 'N')).toBe('done');
    expect(await said(svc.transition(desk, 'pass', b.id, 'ok', undefined))).toMatch(/DV029/);
  });

  it('two objects that exclude each other wait at the same lock', async () => {
    const keys: string[] = [];
    const spy: Db = {
      ...db,
      transaction: (fn) =>
        db.transaction((tx) =>
          fn({
            ...tx,
            query: ((q: Parameters<typeof tx.query>[0]) => {
              const text = JSON.stringify(q);
              if (text.includes('pg_advisory_xact_lock')) keys.push(/none [^"]*.*/.exec(text)![0]);
              return tx.query(q);
            }) as typeof tx.query,
          }),
        ),
    };
    const at = createRecordService(spy, model);
    await at.insert(desk, 'works', { room: 'Z', day: '2027-02-01' });
    const [works] = keys.splice(0);
    await at.insert(desk, 'booking', { room: 'Y', day: '2027-02-02' });
    expect(works).toMatch(/booking.*works/);
    expect(keys).toHaveLength(2);
    expect(keys).toContain(works);
  });
});
