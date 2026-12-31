// SPDX-License-Identifier: AGPL-3.0-or-later
/** A clinic: the end of a visit, a dose rounded up, the next shot in a year (faz-42/01). */
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Hooks } from '../hooks/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService } from './records.js';

it('works out times and days without a hook, and gives hooks a calendar', async () => {
  const { model, diagnostics } = loadSpec([
    { path: 'app.yaml', text: 'app: clinic\nroles: [vet]\ntimezone: Europe/Istanbul\n' },
    {
      path: 'objects/visit.yaml',
      text: `object: visit
fields:
  vet: {type: text}
  starts_at: {type: datetime, required: true}
  minutes: {type: int, default: 20}
  ends_at: {type: datetime, default: "= add_minutes(starts_at, minutes)"}
  weight: {type: decimal}
  dose: {type: int, computed: "ceil(weight / 10)"}
  given_on: {type: date, default: "= add_months(starts_at, 0)"}
  due: {type: date, default: "= add_months(given_on, 12)"}
  seen_on: {type: date}
checks:
  free: {none: visit, where: "vet={vet}&starts_at[lt]={ends_at}&ends_at[gt]={starts_at}", message: Busy}
hooks: {before_save: seen}
permissions: {vet: all}
`,
    },
    { path: 'hooks/visit.ts', text: 'export function seen() {}\n' },
  ]);
  if (!model) throw new Error(JSON.stringify(diagnostics));
  const hooks: Hooks = new Map([
    [
      'visit',
      {
        before_save: [
          {
            name: 'seen',
            fn: (ctx, doc) => {
              if (ctx.daysBetween(String(doc['given_on']), String(doc['due'])) > 360)
                doc['seen_on'] = ctx.addDays(String(doc['due']), -14);
            },
          },
        ],
      },
    ],
  ]);
  const db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const ctx = { tenantId: (await createPlatform(db).createTenant('T')).id, roles: ['vet'] };
  const svc = createRecordService(db, model, { hooks });
  const first = { vet: 'Ayşe', starts_at: '2028-02-28T22:30:00Z', weight: '41' };
  const doc = await svc.insert(ctx, 'visit', first);
  expect(doc).toMatchObject({
    dose: 5,
    given_on: '2028-02-29',
    due: '2029-02-28',
    seen_on: '2029-02-14',
  });
  expect(new Date(String(doc['ends_at'])).toISOString()).toBe('2028-02-28T22:50:00.000Z');
  // The next one may begin when this one ends, and not before.
  await expect(
    svc.insert(ctx, 'visit', { ...first, starts_at: '2028-02-28T22:40:00Z' }),
  ).rejects.toThrow(/DV029/);
  await svc.insert(ctx, 'visit', { ...first, starts_at: '2028-02-28T22:50:00Z' });
  await db.close();
});
