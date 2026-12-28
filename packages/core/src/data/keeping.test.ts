// SPDX-License-Identifier: AGPL-3.0-or-later
import { auditMisfits } from './audit-chain.js';
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgDb } from '../db/pg.js';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { memoryStore } from '../files/index.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { createKeeping, keepingJob } from './keeping.js';
import { createRecordService, type Ctx, type Input } from './records.js';
import { uuidv7 } from './uuid.js';

const spec = (years = '2 years'): SpecModel => {
  const r = loadSpec([
    {
      path: 'app.yaml',
      text: `app: keepy
roles: [boss]
timezone: Asia/Tokyo
webhooks:
  crm: { url: 'https://example.com/x', secret_env: X, on: [firm.delete] }
`,
    },
    {
      path: 'objects/firm.yaml',
      text: `object: firm
title_field: name
keep: {after: ended_at, for: 1 year, then: delete}
fields:
  name: {type: text, required: true}
  ended_at: {type: datetime}
  paper: {type: attachment}
permissions: {boss: all}
`,
    },
    {
      path: 'objects/visit.yaml',
      text: `object: visit
title_field: who
keep: {after: day, for: ${years}, then: erase, where: state=closed}
fields:
  who: {type: text, required: true, personal: true}
  day: {type: date}
  firm: {type: link, to: firm}
  cost: {type: int}
  state: {type: select, options: [open, closed], default: open, readonly: true}
  guests: {type: table, fields: {name: {type: text, personal: true}}}
permissions: {boss: all}
workflow:
  field: state
  locked: [closed]
  final: [closed]
  transitions:
    close: {from: open, to: closed}
`,
    },
  ]);
  if (!r.model) throw new Error(r.diagnostics.map((d) => `${d.code} ${d.message}`).join('\n'));
  return r.model;
};

// The nightly runs this on PostgreSQL too.
const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];
/** 1 July 2026, 12:00 in Tokyo. */
const NOON = new Date('2026-07-01T03:00:00Z');
const plusDays = (n: number) => new Date(NOON.getTime() + n * 86_400_000);

describe('keeping times (faz-26/04)', () => {
  const model = spec();
  const store = memoryStore();
  let db: Db;
  let done: () => Promise<void>;
  let who: { tenantId: string; userId: string };
  let other: string;
  let ctx: Ctx;
  const id: Record<string, string> = {};
  const file = { id: uuidv7(), name: 'x.png', size: 1, type: 'image/png' };
  const keeping = (m = model) => createKeeping(db, m, store);
  const svc = () => createRecordService(db, model);
  const make = async (object: string, name: string, values: Input, c = ctx) => {
    const doc = await svc().insert(c, object, values, { files: true });
    id[name] = doc.id;
    return doc;
  };
  const visit = async (name: string, day: string, close = true) => {
    const doc = await make('visit', name, { who: name, day, cost: 5, guests: [{ name }] });
    if (close) await svc().transition(ctx, 'visit', doc.id, 'close', doc.version);
  };
  const ruleOf = async (object: string, now = NOON) =>
    (await keeping().list(who.tenantId, now)).find((r) => r.object === object)!;
  const firms = () =>
    db.query<{ id: string }>(
      sql`SELECT id FROM app_keepy.firm WHERE tenant_id = ${who.tenantId} ORDER BY id`,
    );
  const names = async () =>
    Object.fromEntries(
      (await db.query<{ id: string; who: string }>(sql`SELECT id, who FROM app_keepy.visit`)).map(
        (r) => [Object.keys(id).find((k) => id[k] === r.id)!, r.who],
      ),
    );

  beforeAll(async () => {
    if (PG_URL) {
      const name = `specdesk_keeping_${Date.now()}`;
      const root = createPgDb(PG_URL);
      await root.exec(`CREATE DATABASE ${name}`);
      const pg = createPgDb(PG_URL.replace(/\/[^/]*$/, `/${name}`));
      db = pg;
      done = async () => {
        await pg.close();
        await root.exec(`DROP DATABASE ${name}`);
        await root.close();
      };
    } else {
      const lite = await testDb();
      db = lite;
      done = () => lite.close();
    }
    await applyMigration(db, toPhysical(model));
    const pf = createPlatform(db);
    const tenantId = (await pf.createTenant('T')).id;
    other = (await pf.createTenant('Other')).id;
    const user = await pf.createUser({ email: 'boss@example.com', password: 'a long password' });
    await pf.addMember(tenantId, user.id, ['boss']);
    who = { tenantId, userId: user.id };
    ctx = { ...who, roles: ['boss'] };
    await visit('due', '2024-07-01');
    await visit('tomorrow', '2024-07-02');
    await visit('open', '2020-01-01', false);
    // The day of the app's clock counts: 23:30 UTC on 30 June is 1 July in Tokyo.
    await make('firm', 'gone', { name: 'Gone', ended_at: '2025-06-30T14:30:00Z', paper: file });
    await make('firm', 'late', { name: 'Late', ended_at: '2025-06-30T23:30:00Z' });
    await make('firm', 'next', { name: 'Next', ended_at: '2025-07-01T15:30:00Z' });
    await make('firm', 'trash', { name: 'Trash', ended_at: '2020-01-01T00:00:00Z' });
    await svc().remove(ctx, 'firm', id['trash']!);
    await make('firm', 'linked', { name: 'Linked', ended_at: '2020-01-01T00:00:00Z' });
    await make('visit', 'linking', { who: 'L', firm: id['linked'] });
    await make(
      'firm',
      'theirs',
      { name: 'Theirs', ended_at: '2020-01-01T00:00:00Z' },
      {
        tenantId: other,
      },
    );
    await store.put(`${tenantId}/firm/${file.id}`, new Uint8Array([1]));
  }, 60_000);
  afterAll(async () => {
    // What the platform itself takes out is no tampering (faz-32/08).
    expect(await auditMisfits(db)).toEqual([]);
    await done?.();
  });

  it('lists what would go and does nothing while it is off', async () => {
    expect(await ruleOf('visit')).toMatchObject({
      on: false,
      changed: false,
      due: 1,
      linked: 0,
      soon: 1,
      rows: [{ id: id['due'], title: 'due', date: '2024-07-01', linked: false }],
    });
    const firm = await ruleOf('firm');
    expect(firm).toMatchObject({ due: 4, linked: 1, soon: 1 });
    expect(firm.rows.map((r) => [r.title, r.date, r.deleted, r.linked])).toEqual([
      ['Trash', '2020-01-01', true, false],
      ['Linked', '2020-01-01', false, true],
      ['Gone', '2025-06-30', false, false],
      ['Late', '2025-07-01', false, false],
    ]);
    expect(await keeping().run(NOON)).toEqual({ erased: 0, deleted: 0 });
  });

  it('erases a closed record on its day, not one day earlier, and only once', async () => {
    const { rule } = await ruleOf('visit');
    await expect(keeping().set(who, 'visit', true, 'another')).rejects.toThrow('PL046');
    await keeping().set(who, 'visit', true, rule);
    expect(await keeping().run(plusDays(-1))).toEqual({ erased: 0, deleted: 0 });
    expect(await keeping().run(NOON)).toEqual({ erased: 1, deleted: 0 });
    expect(await names()).toEqual({
      due: '[erased]',
      tomorrow: 'tomorrow',
      open: 'open',
      linking: 'L',
    });
    const doc = await svc().get(ctx, 'visit', id['due']!);
    expect(doc).toMatchObject({ state: 'closed', cost: 5, guests: [{ name: null }] });
    const history = await svc().history(ctx, 'visit', id['due']!);
    expect(history[0]).toMatchObject({ action: 'erase', user_id: null });
    expect(JSON.stringify(history)).not.toContain('"due"');
    expect((await ruleOf('visit')).due).toBe(0);
    expect(await keeping().run(NOON)).toEqual({ erased: 0, deleted: 0 });
    expect(await keeping().run(plusDays(1))).toEqual({ erased: 1, deleted: 0 });
  });

  it('stops when the spec changes the rule, until it is turned on again', async () => {
    const changed = keeping(spec('1 day'));
    const [, rule] = await changed.list(who.tenantId, NOON);
    expect(rule).toMatchObject({ object: 'visit', on: false, changed: true });
    await visit('new', '2026-06-01');
    expect(await changed.run(NOON)).toEqual({ erased: 0, deleted: 0 });
    await changed.set(who, 'visit', true, rule!.rule);
    expect(await changed.run(NOON)).toMatchObject({ erased: 1 });
  });

  it('leaves a record that changed after the list was read', async () => {
    await keeping().set(who, 'visit', true, (await ruleOf('visit')).rule);
    await visit('first', '2001-01-01');
    await visit('second', '2001-01-02');
    let n = 0;
    // The rule is turned off once the first record is done.
    const slow: Db = {
      ...db,
      query: (q) => db.query(q),
      transaction: async (fn) => {
        const r = await db.transaction(fn);
        if (++n === 1) await keeping().set(who, 'visit', false);
        return r;
      },
    };
    expect(await createKeeping(slow, model).run(NOON)).toEqual({ erased: 1, deleted: 0 });
    expect(await names()).toMatchObject({ first: '[erased]', second: 'second' });
  });

  it('deletes for good with files; a linked record stays until the link goes', async () => {
    await keeping().set(who, 'firm', true, (await ruleOf('firm')).rule);
    let told: unknown;
    await keepingJob(db, () => model, { files: store, onDone: (n) => (told = n) }).run(NOON);
    expect(told).toEqual({ erased: 0, deleted: 3 });
    expect((await firms()).map((r) => r.id).sort()).toEqual([id['next'], id['linked']].sort());
    expect(await store.get(`${who.tenantId}/firm/${file.id}`)).toBeUndefined();
    const audit = await db.query(sql`SELECT action, user_id, changes FROM sd_core.audit
      WHERE record_id = ${id['gone']!} ORDER BY at, id`);
    expect(audit).toEqual([
      { action: 'insert', user_id: who.userId, changes: {} },
      { action: 'delete', user_id: null, changes: {} },
    ]);
    const calls = await db.query(
      sql`SELECT body FROM sd_core.outbox WHERE subject = 'firm.delete'`,
    );
    // The one in the trash was announced when it was deleted.
    expect(calls).toHaveLength(3);
    const link = await svc().get(ctx, 'visit', id['linking']!);
    await svc().update(ctx, 'visit', id['linking']!, { version: link!.version, firm: null });
    expect(await keeping().run(NOON)).toEqual({ erased: 0, deleted: 1 });
    const theirs = await db.query(sql`SELECT id FROM app_keepy.firm WHERE tenant_id = ${other}`);
    expect(theirs).toHaveLength(1);
  });

  it('notes who turned it on and off', async () => {
    await keeping().set(who, 'firm', false);
    const rows = await db.query(
      sql`SELECT user_id, changes FROM sd_core.audit WHERE object = '_keeping' ORDER BY at, id`,
    );
    expect(rows.at(-1)).toEqual({ user_id: who.userId, changes: { firm: [true, false] } });
    expect(await keeping().run(plusDays(400))).toMatchObject({ deleted: 0 });
  });
});
