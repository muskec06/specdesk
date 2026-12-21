// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx } from './records.js';
import { searchApp } from './search.js';
import { uuidv7 } from './uuid.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: se\nroles: [clerk, boss]\n' },
  {
    path: 'objects/note.yaml',
    text: 'object: note\ntitle_field: title\nfields:\n  title: text\n  body: longtext\nsearch: [title, body]\npermissions:\n  clerk: { ops: [read, create], only: own }\n  boss: all\n',
  },
  {
    path: 'objects/secret.yaml',
    text: 'object: secret\nfields:\n  name: text\npermissions:\n  boss: all\n',
  },
  { path: 'objects/count.yaml', text: 'object: count\nfields:\n  n: int\n' },
]).model!;

describe('searchApp', () => {
  let db: Db;
  const tenantId = uuidv7();
  const clerk: Ctx = { tenantId, userId: uuidv7(), roles: ['clerk'] };
  const boss: Ctx = { tenantId, userId: uuidv7(), roles: ['boss'] };
  const records = () => createRecordService(db, model);

  beforeAll(async () => {
    db = await testDb();
    await applyMigration(db, toPhysical(model));
    const r = records();
    await r.insert(clerk, 'note', { title: 'Pump repair', body: 'red valve' });
    await r.insert(boss, 'note', { title: 'Valve order', body: 'for the pump' });
    await r.insert(boss, 'secret', { name: 'Pump code' });
    await r.insert(boss, 'secret', { name: 'Repair kit' });
  });
  afterAll(() => db.close());

  it('orders objects by their best title match and keeps row rules', async () => {
    const objects = async (q: string) =>
      ((await searchApp(records(), model, boss, q)) as { object: string; total: number }[]).map(
        (g) => `${g.object} ${g.total}`,
      );
    expect(await objects('pump')).toEqual(['note 2', 'secret 1']); // both start: spec order
    expect(await objects('repair')).toEqual(['secret 1', 'note 1']); // starts before contains
    const mine = await searchApp(records(), model, clerk, 'pump');
    expect(mine).toEqual([
      { object: 'note', total: 1, hits: [expect.objectContaining({ title: 'Pump repair' })] },
    ]);
  });

  it('finds words in different fields, not across two, and skips empty ones (D-191)', async () => {
    const total = async (q: string) =>
      ((await searchApp(records(), model, boss, q)) as { object: string; total: number }[])
        .map((g) => `${g.object} ${g.total}`)
        .join(', ');
    expect(await total('repair valve')).toBe('note 1'); // title and body
    expect(await total('repairred')).toBe(''); // end of the title + start of the body
    expect(await total('100%')).toBe('');
    await records().insert(clerk, 'note', { title: 'Lonely' }); // no body
    expect(await total('lonely')).toBe('note 1');
  });

  it('names the field that matched when the title does not', async () => {
    const r = await searchApp(records(), model, boss, 'red');
    expect(r).toEqual([
      {
        object: 'note',
        total: 1,
        hits: [
          expect.objectContaining({
            title: 'Pump repair',
            match: { field: 'body', text: 'red valve' },
          }),
        ],
      },
    ]);
  });

  it('honours key limits and reports long words', async () => {
    expect(
      await searchApp(records(), model, { ...boss, limits: { read: ['secret'] } }, 'pump'),
    ).toEqual([expect.objectContaining({ object: 'secret' })]);
    expect(await searchApp(records(), model, boss, 'x'.repeat(101))).toEqual([
      expect.objectContaining({ target: 'q', code: 'QL004' }),
    ]);
  });
});
