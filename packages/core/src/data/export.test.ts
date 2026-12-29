// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import { applyMigration, toPhysical } from '../index.js';
import { createPlatform } from '../platform/index.js';
import { exportRows } from './export.js';
import { createRecordService } from './records.js';

it('reads fewer rows at a time when they are long, and every one of them once', async () => {
  const { model } = loadSpec([
    { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
    {
      path: 'objects/note.yaml',
      text: 'object: note\nfields: { no: int, text: longtext }\npermissions: { r: all }\n',
    },
  ]);
  const db = await testDb();
  await applyMigration(db, toPhysical(model!), { model: model! });
  const records = createRecordService(db, model!);
  const ctx = { tenantId: (await createPlatform(db).createTenant('A')).id, roles: ['r'] };
  for (let no = 0; no < 9; no++)
    await records.insert(ctx, 'note', { no, text: 'x'.repeat(1_000_000) });
  const opts = { format: 'json' as const, batch: 4 };
  const parts: string[] = [];
  for await (const p of exportRows(records, model!, ctx, 'note', {}, opts)) parts.push(p);
  // Four, then two at a time, and the end.
  expect(parts.map((p) => Math.round(p.length / 1_000_000))).toEqual([4, 2, 2, 1, 0]);
  // The newest first, as in a list.
  const rows = JSON.parse(parts.join('')) as { no: number }[];
  expect(rows.map((r) => r.no)).toEqual([8, 7, 6, 5, 4, 3, 2, 1, 0]);
  await db.close();
}, 60_000);
