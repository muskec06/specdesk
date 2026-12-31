// SPDX-License-Identifier: AGPL-3.0-or-later
/** What lines worked out from the person's own fields goes with those (faz-41/06). */
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { createEraser } from './erase.js';
import { createRecordService } from './records.js';

it('empties marked columns that read an erased field of the record', async () => {
  const { model, diagnostics } = loadSpec([
    { path: 'app.yaml', text: 'app: eral\nroles: [boss]\n' },
    {
      path: 'objects/event.yaml',
      text: `object: event
title_field: name
fields:
  name: {type: text}
  who: {type: text, personal: true}
  phone: {type: text, personal: true}
  lines:
    type: table
    fields:
      what: {type: text}
      tel: {type: text, computed: "event.phone", personal: true}
      again: {type: text, computed: "tel", personal: true}
      guest: {type: text, personal: true}
permissions: {boss: all}
`,
    },
  ]);
  if (!model) throw new Error(JSON.stringify(diagnostics));
  const db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const tenantId = (await pf.createTenant('T')).id;
  const userId = (await pf.createUser({ email: 'boss@example.test' })).id;
  const ctx = { tenantId, roles: ['boss'] };
  const svc = createRecordService(db, model);
  const doc = await svc.insert(ctx, 'event', {
    name: 'Feast',
    who: 'Jonas Berg',
    phone: '555-1234',
    lines: [{ what: 'cake', guest: 'Mira' }],
  });
  expect(doc['lines']).toMatchObject([{ tel: '555-1234', again: '555-1234' }]);
  await createEraser(db, model).erase({ tenantId, userId }, 'jonas', [
    { object: 'event', id: doc.id },
  ]);
  const after = await svc.get(ctx, 'event', doc.id);
  expect(after).toMatchObject({ who: null, phone: null });
  expect(after!['lines']).toMatchObject([{ what: 'cake', tel: null, again: null, guest: 'Mira' }]);
  await db.close();
});
