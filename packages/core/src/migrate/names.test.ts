// SPDX-License-Identifier: AGPL-3.0-or-later
/** A renamed object and its renamed fields keep all the platform knows of them (faz-41/01, D-387). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeEach, describe, expect, it } from 'vitest';
import { auditMisfits } from '../data/audit-chain.js';
import { createAssignments } from '../data/assignments.js';
import { createComments } from '../data/comments.js';
import { createKeeping } from '../data/keeping.js';
import { createProposals } from '../data/proposals.js';
import { createRecordService, type Ctx, type RecordService } from '../data/records.js';
import { storeWithNames } from '../data/renames.js';
import { createSavedFilters } from '../data/saved-filters.js';
import { uuidv7 } from '../data/uuid.js';
import { ident, sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { sweepFiles } from '../files/journal.js';
import { createFileService } from '../files/service.js';
import { memoryStore, type FileStore } from '../files/store.js';
import { createEmailRules } from '../notify/emails.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { moveNames, NAMED_COLUMNS } from './names.js';
import { applyMigration } from './store.js';
import { findStrays, giveNames } from './strays.js';

/** The app before and after: `hall` is `venue`, and four of its fields have another name too. */
const spec = (after: boolean, more = ''): SpecModel => {
  const n = (was: string, now: string) => (after ? now : was);
  const from = (was: string) => (after ? `, renamed_from: ${was}` : '');
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: party\nroles: [boss]\n' },
    {
      path: `objects/${n('hall', 'venue')}.yaml`,
      text: `object: ${n('hall', 'venue')}
${after ? 'renamed_from: hall\n' : ''}naming: "H-{###}"
title_field: ${n('called', 'title')}
keep: {after: ${n('shut', 'closed_on')}, for: 1 year, then: delete}
emails:
  welcome: {to: ${n('mail', 'contact')}, on: create, subject: "{${n('called', 'title')}}", text: "Hi"}
fields:
  ${n('called', 'title')}: {type: text, required: true${from('called')}}
  ${n('shut', 'closed_on')}: {type: date${from('shut')}}
  ${n('mail', 'contact')}: {type: text, format: email${from('mail')}}
  plan: {type: attachment}
  ${n('rooms', 'spaces')}:
    type: table
${after ? '    renamed_from: rooms\n' : ''}    fields: {${n('seats', 'chairs')}: {type: int${from('seats')}}}
permissions: {boss: all}
`,
    },
    {
      path: 'objects/event.yaml',
      text: `object: event
title_field: name
fields:
  name: {type: text}
  at: {type: link, to: ${n('hall', 'venue')}}
permissions: {boss: all}
`,
    },
    ...(more ? [{ path: 'objects/hall.yaml', text: more }] : []),
  ]);
  if (!r.model) throw new Error(JSON.stringify(r.diagnostics));
  return r.model;
};
const OLD = spec(false);
/** The app when the halls are gone for good. */
const FEW = loadSpec([
  { path: 'app.yaml', text: 'app: party\nroles: [boss]\n' },
  {
    path: 'objects/event.yaml',
    text: 'object: event\nfields: { name: text }\npermissions: { boss: all }\n',
  },
]).model!;
const NEW = spec(true);

let db: Db;
let me: Ctx;
let files: FileStore;
let id: string;
const migrate = (m: SpecModel) => applyMigration(db, toPhysical(m), { model: m });
const history = (s: RecordService, object: string) => s.history(me, object, id);

beforeEach(async () => {
  db = await testDb();
  await migrate(OLD);
  const pf = createPlatform(db);
  const tenant = await pf.createTenant('T');
  const user = await pf.createUser({ email: 'boss@example.test' });
  await pf.addMember(tenant.id, user.id, ['boss']);
  me = { tenantId: tenant.id, userId: user.id, roles: ['boss'] };
  files = memoryStore();
  const svc = createRecordService(db, OLD);
  const [rule] = await createKeeping(db, OLD).list(me.tenantId);
  await createKeeping(db, OLD).set(
    { tenantId: me.tenantId, userId: me.userId! },
    'hall',
    true,
    rule!.rule,
  );
  const doc = await svc.insert(me, 'hall', { called: 'Blue', rooms: [{ seats: 5 }] });
  id = doc.id;
  await svc.update(me, 'hall', id, { called: 'Red', version: 1 });
  await createFileService(OLD, svc, files).upload(me, 'hall', id, 'plan', {
    name: 'plan.txt',
    type: 'text/plain',
    data: new TextEncoder().encode('walls'),
  });
  await createComments(db, OLD).add(me, 'hall', id, 'Nice');
  await createAssignments(db, OLD).assign(me, 'hall', id, { user: me.userId! });
  await createSavedFilters(db, OLD).create(me, {
    object: 'hall',
    name: 'Mine',
    query: 'called[like]=R&sort=-shut,called&_group=shut:month&q=called',
    columns: ['called', 'shut'],
  });
  await createSavedFilters(db, OLD).create(me, {
    object: 'event',
    name: 'Far',
    query: 'at.called=Red',
    columns: ['name', 'at.called'],
  });
  await createProposals(db, OLD, {
    records: (tx) => createRecordService(tx, OLD),
    comments: (tx) => createComments(tx, OLD),
  }).propose(me, {
    object: 'hall',
    operation: 'update',
    id,
    version: 3,
    values: { called: 'Green', rooms: [{ seats: 7 }] },
    reason: 'why',
  });
  await db.query(sql`INSERT INTO sd_core.notifications
    (id, tenant_id, user_id, app, object, record_id, title, link, words)
    VALUES (${uuidv7()}, ${me.tenantId}, ${me.userId}, 'party', 'hall', ${id}, 'Red', ${`/hall/${id}`},
      ${JSON.stringify({ text: { en: '{called}!' }, values: { called: 'Red' } })}::jsonb),
      (${uuidv7()}, ${me.tenantId}, ${me.userId}, 'party', 'event', ${id}, 'Red', '/event',
      ${JSON.stringify({ text: { en: '{at.called}!' }, values: { 'at.called': 'Red' } })}::jsonb)`);
  await db.query(sql`INSERT INTO sd_core.repeats
    (id, tenant_id, user_id, app, object, record_id, every, starts_on, next_on, skip)
    VALUES (${uuidv7()}, ${me.tenantId}, ${me.userId}, 'party', 'hall', ${id}, 'day', '2026-01-01',
      '2026-01-02', ARRAY['called', 'plan'])`);
  await db.query(sql`INSERT INTO sd_core.watches
    (id, tenant_id, app, object, view, measure, key, value)
    VALUES (${uuidv7()}, ${me.tenantId}, 'party', 'hall', 'sums', 'max:shut running', '[]', '1')`);
  await pf.issueToken(me.tenantId, me.userId!, {
    kind: 'api_key',
    objects: { read: ['event'], write: ['hall'] },
  });
});

/** Where a text of the platform still says one of the names. */
async function says(names: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const c of await textColumns()) {
    const [schema, table, column] = c.split('.') as [string, string, string];
    if (table === 'renames') continue;
    const [row] = await db.query(sql`SELECT 1 FROM ${ident(schema, table)}
      WHERE ${ident(column)}::text ~ ${`\\y(${names.join('|')})\\y`} LIMIT 1`);
    if (row) out.push(c);
  }
  return out;
}
const textColumns = async () =>
  (
    await db.query<{ c: string }>(sql`
      SELECT table_schema || '.' || table_name || '.' || column_name AS c
      FROM information_schema.columns
      WHERE table_schema IN ('sd_core', 'sd_meta') AND data_type IN ('text', 'jsonb', 'ARRAY')
        AND udt_name <> '_uuid' AND udt_name <> '_timestamptz' ORDER BY 1`)
  ).map((r) => r.c);

describe('a new name keeps everything', () => {
  it('the platform says the old names nowhere', async () => {
    const olds = ['hall', 'called', 'shut', 'rooms', 'seats'];
    expect((await says(olds)).length).toBeGreaterThan(20);
    await migrate(NEW);
    // The search word of the list is a word, not a field.
    expect(await says(olds)).toEqual(['sd_core.saved_filters.query']);
    expect(
      await db.query(sql`SELECT object, field, was FROM sd_core.renames ORDER BY field`),
    ).toEqual([
      { object: 'venue', field: '', was: 'hall' },
      { object: 'venue', field: 'closed_on', was: 'shut' },
      { object: 'venue', field: 'contact', was: 'mail' },
      { object: 'venue', field: 'spaces', was: 'rooms' },
      { object: 'venue', field: 'title', was: 'called' },
    ]);
    // Again: there is nothing left to do.
    await migrate(NEW);
    expect(await db.query(sql`SELECT count(*)::int AS n FROM sd_core.renames`)).toEqual([{ n: 5 }]);
  });

  it('the history says what it said, under the names of today, and fits', async () => {
    const before = await history(createRecordService(db, OLD), 'hall');
    await migrate(NEW);
    const svc = createRecordService(db, NEW);
    const after = await history(svc, 'venue');
    expect(after!.map((e) => e.id)).toEqual(before!.map((e) => e.id));
    expect(after!.at(-1)!.changes).toEqual({ title: [null, 'Blue'], spaces: [0, 1] });
    expect(after!.find((e) => e.action === 'update' && 'title' in e.changes)!.changes).toEqual({
      title: ['Blue', 'Red'],
    });
    expect(await auditMisfits(db)).toEqual([]);
    // The chain goes on.
    const doc = await svc.get(me, 'venue', id);
    await svc.update(me, 'venue', id, { title: 'Black', version: doc!.version });
    expect(await auditMisfits(db)).toEqual([]);
    expect((await history(svc, 'venue'))!.length).toBe(before!.length + 1);
  });

  it('a history somebody changed stays one that does not fit', async () => {
    await db.query(sql`UPDATE sd_core.audit SET changes = '{"called": [null, "x"]}'::jsonb
      WHERE record_id = ${id} AND seq = 1`);
    await migrate(NEW);
    expect((await auditMisfits(db)).map((b) => [b.object, b.record_id])).toEqual([['venue', id]]);
  });

  it('lists, proposals, numbers, keys, settings and files are as before', async () => {
    await migrate(NEW);
    const svc = createRecordService(db, NEW);
    const filters = createSavedFilters(db, NEW);
    const [mine] = await filters.list(me, 'venue');
    expect(mine).toMatchObject({
      query: 'title%5Blike%5D=R&sort=-closed_on%2Ctitle&_group=closed_on%3Amonth&q=called',
      columns: [{ field: 'title' }, { field: 'closed_on' }],
    });
    expect((await filters.list(me, 'event'))[0]).toMatchObject({
      query: 'at.title=Red',
      columns: [{ field: 'name' }, { field: 'at.title' }],
    });
    const [p] = await db.query<{ values: unknown }>(sql`SELECT "values" FROM sd_core.proposals`);
    expect(p!.values).toEqual({ title: 'Green', spaces: [{ chairs: 7 }] });
    expect((await svc.insert(me, 'venue', { title: 'Next' })).record_name).toBe('H-002');
    expect(await db.query(sql`SELECT objects FROM sd_core.tokens`)).toEqual([
      { objects: { read: ['event'], write: ['venue'] } },
    ]);
    expect((await createKeeping(db, NEW).list(me.tenantId))[0]).toMatchObject({ on: true });
    const service = createFileService(NEW, svc, storeWithNames(db, files));
    const { data } = await service.download(me, 'venue', id, 'plan');
    expect(new TextDecoder().decode(data)).toBe('walls');
    await service.remove(me, 'venue', id, 'plan');
    expect(await files.list()).toEqual([]);
  });

  it('an email that is on stays on, one whose rule changed too stops', async () => {
    const who = { tenantId: me.tenantId, userId: me.userId! };
    const at = (m: SpecModel) => createEmailRules(db, m, true);
    const [rule] = (await at(OLD).list(me.tenantId)).rules;
    await at(OLD).set(who, 'hall', 'welcome', true, rule!.key);
    await migrate(NEW);
    expect((await at(NEW).list(me.tenantId)).rules[0]).toMatchObject({ on: true });
    const other = structuredClone(NEW);
    other.objects.find((o) => o.name === 'venue')!.emails![0]!.text = { en: 'Bye' };
    expect((await at(other).list(me.tenantId)).rules[0]).toMatchObject({ changed: true });
  });

  it('gives back what an earlier version left behind', async () => {
    // As 0.2 did it: the tables follow, the platform does not.
    const next = toPhysical(NEW);
    await applyMigration(db, next);
    const svc = createRecordService(db, NEW);
    const doc = await svc.get(me, 'venue', id);
    await svc.update(me, 'venue', id, { title: 'Black', version: doc!.version });
    expect(await history(svc, 'venue')).toHaveLength(1);
    await migrate(NEW);
    const all = await history(svc, 'venue');
    expect(all!.map((e) => Object.keys(e.changes))).toEqual([
      ['title'],
      ['plan'],
      ['title'],
      ['title', 'spaces'],
    ]);
    expect(await auditMisfits(db)).toEqual([]);
    expect(
      await db.query(sql`SELECT entries FROM sd_core.audit_heads WHERE record_id = ${id}`),
    ).toEqual([{ entries: 4 }]);
  });

  it('finds what nobody has, and gives it to who a person says', async () => {
    const plain = structuredClone(NEW);
    const venue = plain.objects.find((o) => o.name === 'venue')!;
    await applyMigration(db, toPhysical(NEW));
    // The spec forgot what it was called.
    delete venue.renamed_from;
    for (const f of venue.fields) delete f.renamed_from;
    await migrate(plain);
    const strays = await findStrays(db, plain);
    expect(strays).toEqual([{ object: 'hall', rows: expect.any(Number) as number, now: 'venue' }]);
    expect(await giveNames(db, plain, [{ from: 'event', to: 'venue' }])).toContain('its own');
    expect(await giveNames(db, plain, [{ from: 'hall', to: 'x' }])).toBe(
      "no object 'x' in the spec",
    );
    expect(await giveNames(db, plain, [{ from: 'hall', to: 'venue' }])).toBeUndefined();
    expect((await findStrays(db, plain)).map((s) => s.field)).toEqual(['called', 'rooms']);
    expect(await findStrays(db, plain, { fields: false })).toEqual([]);
    expect(await giveNames(db, plain, [{ from: 'venue.called', to: 'nix' }])).toContain('no field');
    expect(
      await giveNames(db, plain, [
        { from: 'venue.called', to: 'title' },
        { from: 'venue.rooms', to: 'spaces' },
      ]),
    ).toBeUndefined();
    expect(await findStrays(db, plain)).toEqual([]);
    expect(await auditMisfits(db)).toEqual([]);
  });

  it('files noted before stay while a record has them, with a new object of the old name too', async () => {
    const [key] = await files.list();
    await migrate(NEW);
    await migrate(spec(true, 'object: hall\nfields: { a: text }\npermissions: { boss: all }\n'));
    let noted = [key!];
    const store: FileStore = {
      ...files,
      journal: {
        note: async () => undefined,
        settle: async () => void (noted = []),
        before: async () => noted,
      },
    };
    expect(await sweepFiles(db, store, new Date())).toBe(0);
    expect(noted).toEqual([]);
    expect(await files.list()).toEqual([key]);
    // The object goes one day: its files stay, and what was noted after them is looked at too.
    await applyMigration(db, toPhysical(FEW), { model: FEW, allowDestructive: true });
    noted = [key!];
    expect(await sweepFiles(db, store, new Date())).toBe(0);
    expect(noted).toEqual([]);
  });

  it('a later one with an old name keeps its history to itself', async () => {
    const other = await testDb();
    const go = (m: SpecModel) =>
      applyMigration(other, toPhysical(m), { model: m, allowDestructive: true });
    const field = (x: string) =>
      loadSpec([
        { path: 'app.yaml', text: 'app: party\nroles: [boss, low]\n' },
        {
          path: 'objects/thing.yaml',
          text: `object: thing\nfields:\n  y: {type: text, renamed_from: x}\n${x}permissions: {boss: all, low: [read]}\n`,
        },
      ]).model!;
    // A new database: nothing was ever renamed in it.
    await go(field(''));
    const tenantId = (await createPlatform(other).createTenant('N')).id;
    const ctx = { tenantId, roles: ['boss'] };
    const secret = field('  x: {type: text, read: [boss]}\n');
    await go(secret);
    const doc = await createRecordService(other, secret).insert(ctx, 'thing', { x: 'secret' });
    await go(field(''));
    await go(field('  z: {type: text}\n'));
    expect(
      await other.query(sql`SELECT changes FROM sd_core.audit WHERE record_id = ${doc.id}`),
    ).toEqual([{ changes: { x: [null, 'secret'] } }]);
    await other.close();
  });

  it('a second new name leads from both of the old ones, and the first one can come back', async () => {
    const list = [{ was: 'venue', now: 'hall', fields: { title: 'called' }, rows: {} }];
    await migrate(NEW);
    await db.transaction((tx) => moveNames(tx, OLD, list));
    const rows = await db.query<{ object: string; field: string; was: string }>(
      sql`SELECT object, field, was FROM sd_core.renames WHERE field IN ('', 'called') ORDER BY field`,
    );
    expect(rows).toEqual([
      { object: 'hall', field: '', was: 'venue' },
      { object: 'hall', field: 'called', was: 'title' },
    ]);
    expect(await auditMisfits(db)).toEqual([]);
  });
});

/** Texts of the platform that never name an object or a field. */
const NO_NAMES = `
  approvals: app roles transition
  assignments: app
  audit: action app hash transition
  audit_heads: app hash
  calendar_feeds: app key_hash view
  comments: app body
  email_rules: app name
  history_checks: app
  imports: app file
  job_runs: app error name status
  jobs: app cron lease_owner name
  keeping: app
  list_defaults: app
  login_failures: key
  memberships: roles
  meta: key value
  notifications: app title
  old_names: app label name
  organisations: address email logo_tag logo_type phone tax_no website
  outbox: body channel file_name html lang last_error link recipient reply_to response status subject
  password_links: kind token_hash
  proposals: app note operation reason status transition
  rate_windows: key
  recovery_codes: code_hash
  reminders: app name
  renames: app
  repeats: app every problem
  report_mails: app every format problem view
  saved_filters: app density name
  second_steps: secret
  sendings: app body file_name recipients rule status subject view
  sign_ins: browser device kind
  signal_alerts: alert app key signal
  signal_key_silence: app key signal
  signal_notices: alert app signal
  signal_silence: app
  take_outs: app status ticket_hash
  tenants: name second_step
  tokens: device kind name roles token_hash
  users: email full_name lang password_hash
  watches: app key tone value view`;

it('every text of the platform is placed: it follows a new name, or holds none', async () => {
  const none = NO_NAMES.trim()
    .split('\n')
    .flatMap((l) => {
      const [table, columns] = l.trim().split(': ') as [string, string];
      return columns.split(' ').map((c) => `sd_core.${table}.${c}`);
    });
  // The snapshot is the database as it is, and the migration writes it.
  none.push('sd_meta.schema_snapshot.schema_name', 'sd_meta.schema_snapshot.snapshot');
  // A new column stands in neither: say in migrate/names.ts how it follows, or here that it holds none.
  expect(await textColumns()).toEqual([...none, ...NAMED_COLUMNS].sort());
});
