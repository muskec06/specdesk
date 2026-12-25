// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgDb } from '../db/pg.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { createPersonalData, personalFields } from './personal.js';
import { createRecordService, type Ctx } from './records.js';

const spec = (): SpecModel => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: pers\nroles: [boss]\n' },
    {
      path: 'objects/trip.yaml',
      text: `object: trip
title_field: title
fields:
  title: {type: text, required: true}
  tags: {type: multiselect, options: [vip, staff], personal: true}
  guests:
    type: table
    personal: true
    fields: {name: {type: text}, seat: {type: text}}
  stops:
    type: table
    fields: {place: {type: text}, host: {type: text, personal: true}}
permissions:
  boss: all
`,
    },
  ]);
  if (!r.model) throw new Error(r.diagnostics.map((d) => `${d.code} ${d.message}`).join('\n'));
  return r.model;
};

// The nightly runs this on PostgreSQL too.
const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];

describe('personal data in the rows of a table (faz-26/03a)', () => {
  const model = spec();
  let db: Db;
  let done: () => Promise<void>;
  let who: { tenantId: string; userId: string };

  beforeAll(async () => {
    if (PG_URL) {
      const name = `specdesk_personal_${Date.now()}`;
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
    const tenantId = (await pf.createTenant('Trips')).id;
    const user = await pf.createUser({
      email: `boss-${tenantId}@example.com`,
      password: 'a long password',
    });
    await pf.addMember(tenantId, user.id, ['boss']);
    who = { tenantId, userId: user.id };
    const ctx: Ctx = { ...who, roles: ['boss'] };
    const svc = createRecordService(db, model);
    await svc.insert(ctx, 'trip', {
      title: 'North',
      tags: ['vip'],
      guests: [{ name: 'Jonas Weber', seat: '100%' }],
      stops: [{ place: 'Jonas Street', host: 'Elif' }],
    });
    await svc.insert(ctx, 'trip', {
      title: 'Jonas',
      stops: [{ place: 'Jonas Hill', host: 'Tom' }],
    });
  }, 60_000);
  afterAll(async () => {
    await done?.();
  });

  const titles = async (q: string) =>
    (await createPersonalData(db, model).find(who.tenantId, q)).records.map((r) => r.title);

  it('counts a mark on a table for all its fields', () => {
    expect(personalFields(model.objects[0]!)).toEqual([
      { field: 'tags' },
      { field: 'guests', row: 'name' },
      { field: 'guests', row: 'seat' },
      { field: 'stops', row: 'host' },
    ]);
  });

  it('finds marked fields of rows and leaves the others alone', async () => {
    expect(await titles('weber')).toEqual(['North']);
    expect(await titles('ELİF')).toEqual(['North']);
    expect(await titles('100%')).toEqual(['North']);
    expect(await titles('vip')).toEqual(['North']);
    expect(await titles('Hill')).toEqual([]);
  });

  it('takes the rows out with their record', async () => {
    const personal = createPersonalData(db, model);
    const { records } = await personal.find(who.tenantId, 'weber');
    const file = await personal.takeOut(who, 'weber', records);
    expect(file['records']).toMatchObject([
      { record: { title: 'North', guests: [{ name: 'Jonas Weber' }], stops: [{ host: 'Elif' }] } },
    ]);
    expect(JSON.stringify(file)).not.toContain(who.tenantId);
  });
});
