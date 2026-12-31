// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { createSavedFilters } from '../data/saved-filters.js';
import { testDb } from '../db/testing.js';
import { sql } from '../db/sql.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { applyChange } from './change.js';
import { strandedSaved } from './names.js';
import { applyMigration } from './store.js';

/** `animal` is `patient` later, a bird exotic, and a nut one of two. */
const app = (after: boolean) => {
  const [name, was] = after ? ['patient', 'renamed_from: animal\n'] : ['animal', ''];
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: vet\nroles: [boss]\n' },
    {
      path: `objects/${name}.yaml`,
      text: `object: ${name}\n${was}title_field: name\nfields:
  name: {type: text}
  species: {type: select, options: [dog, cat, ${after ? 'exotic' : 'bird'}]}
  other: {type: select, options: [bird, fish]}
  bad_for: {type: multiselect, options: [milk, ${after ? 'peanut, almond' : 'nut'}]}
permissions: {boss: all}\n`,
    },
    {
      path: 'objects/visit.yaml',
      text: `object: visit\nfields:
  ${after ? 'patient: {type: link, to: patient, renamed_from: animal}' : 'animal: {type: link, to: animal}'}
permissions: {boss: all}\n`,
    },
  ]);
  if (!r.model) throw new Error(JSON.stringify(r.diagnostics));
  return r.model;
};

it('tells before and after the migration what a saved list asks for in vain', async () => {
  const db = await testDb();
  const [before, after] = [app(false), app(true)];
  await applyMigration(db, toPhysical(before), { model: before });
  const pf = createPlatform(db);
  const tenant = await pf.createTenant('T');
  const user = await pf.createUser({ email: 'boss@example.test' });
  await pf.addMember(tenant.id, user.id, ['boss']);
  const me = { tenantId: tenant.id, userId: user.id, roles: ['boss'] };
  const filters = createSavedFilters(db, before);
  await filters.create(me, { object: 'animal', name: '1', query: 'species=bird&name[like]=a' });
  await filters.create(me, { object: 'visit', name: '2', query: 'animal.species=bird' });
  await filters.create(me, { object: 'visit', name: '3', query: 'animal.species=dog' });
  const told = [
    { object: 'patient', condition: 'species=bird', lists: 1, mails: 0, calendars: 0 },
    { object: 'visit', condition: 'patient.species=bird', lists: 1, mails: 0, calendars: 0 },
  ];
  expect(await strandedSaved(db, before, toPhysical(before))).toEqual([]);
  expect(await strandedSaved(db, after, toPhysical(after))).toEqual(told);
  // Of a field that has gone the values are not told: they are what somebody looked for.
  await db.query(sql`UPDATE sd_core.saved_filters SET query = 'secret=Ada' WHERE name = '3'`);
  expect((await strandedSaved(db, before, toPhysical(before))).map((x) => x.condition)).toEqual([
    'secret',
  ]);
  await db.query(sql`DELETE FROM sd_core.saved_filters WHERE name = '3'`);
  // A move takes them along.
  const moves = [{ path: 'patient.species', moves: [{ from: 'bird', to: 'exotic' }] }];
  const dry = await applyChange(db, after, toPhysical(after), moves, { dryRun: true });
  expect(dry.stranded).toEqual([]);
  await applyMigration(db, toPhysical(after), { model: after });
  expect(await strandedSaved(db, after, toPhysical(after))).toEqual(told);
  // It opens without the condition and says so.
  const [list] = await createSavedFilters(db, after).list(me, 'patient');
  expect(list).toMatchObject({ gone: ['species=bird'], fits: 'name%5Blike%5D=a' });
  await db.close();
});

it('a saved list finds what it found after an option got another name', async () => {
  const db = await testDb();
  const [before, after] = [app(false), app(true)];
  await applyMigration(db, toPhysical(before), { model: before });
  const pf = createPlatform(db);
  const tenant = await pf.createTenant('T');
  const user = await pf.createUser({ email: 'boss@example.test' });
  await pf.addMember(tenant.id, user.id, ['boss']);
  const me = { tenantId: tenant.id, userId: user.id, roles: ['boss'] };
  const filters = createSavedFilters(db, before);
  for (const [object, name, query] of [
    ['animal', '1', 'species=bird&other=bird&q=bird'],
    ['animal', '2', 'species[in]=dog,bird&bad_for[has]=nut'],
    ['visit', '3', 'animal.species[ne]=bird'],
  ] as const)
    await filters.create(me, { object, name, query });
  await applyChange(db, after, toPhysical(after), [
    { path: 'patient.species', moves: [{ from: 'bird', to: 'exotic' }] },
    { path: 'patient.bad_for', moves: [{ from: 'nut', to: 'peanut, almond' }] },
  ]);
  const rows = await db.query<{ query: string }>(
    sql`SELECT query FROM sd_core.saved_filters ORDER BY name`,
  );
  expect(rows.map((r) => decodeURIComponent(r.query))).toEqual([
    'species=exotic&other=bird&q=bird',
    'species[in]=dog,exotic&bad_for[has]=peanut,almond',
    'patient.species[ne]=exotic',
  ]);
  await db.close();
});
