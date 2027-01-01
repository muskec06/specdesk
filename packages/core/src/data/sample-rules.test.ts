// SPDX-License-Identifier: AGPL-3.0-or-later
/** Sample records of an object whose rules look at its state and at counts (faz-44/06). */
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService } from './records.js';
import { sampleData } from './sample.js';
import { uuidv7 } from './uuid.js';

it('makes them as new ones: in the first state, with nothing counted', async () => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: jobs\nroles: [office]\n' },
    {
      path: 'objects/job.yaml',
      text: `object: job
title_field: name
fields:
  name: { type: text, required: true }
  received: { type: date, required: true }
  due: { type: date, required: true }
  state: { type: select, options: [new, running], default: new, readonly: true }
  open: { type: int, count: line, where: "who[null]=true" }
checks:
  due_after: { must: due >= received, message: Too early, field: due }
  staffed: { must: "state = 'new' or open = 0", message: Nobody does it, field: state }
workflow:
  field: state
  transitions: { start: { from: new, to: running, roles: [office] } }
permissions: { office: all }
`,
    },
    {
      path: 'objects/line.yaml',
      text: `object: line
fields:
  job: { type: link, to: job, required: true }
  who: text
permissions: { office: all }
`,
    },
  ]);
  expect(r.diagnostics).toEqual([]);
  const db = await testDb();
  await applyMigration(db, toPhysical(r.model!));
  const ctx = { tenantId: uuidv7(), userId: uuidv7(), roles: ['office'] };
  for (const seed of [1, 2, 3]) {
    const made = await sampleData(createRecordService(db, r.model!), r.model!, ctx, { seed });
    expect(made.get('job')).toHaveLength(5);
    for (const j of made.get('job')!) expect(String(j['due']) >= String(j['received'])).toBe(true);
  }
  await db.close();
});
