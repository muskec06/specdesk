// SPDX-License-Identifier: AGPL-3.0-or-later
/** A record saved together with what belongs to it (faz-47/02b). */
import { loadSpec } from '@specdesk/spec';
import { beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { HookFailure, type HookFn, type Hooks } from '../hooks/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createPartSaves } from './parts.js';
import { parseQuery, type ListQuery } from './query.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { uuidv7 } from './uuid.js';

const loaded = loadSpec(
  Object.entries({
    'app.yaml': 'app: bureau\n',
    'objects/job.yaml': `object: job
fields:
  name: { type: text, required: true }
  total: { type: int, sum: line.words, max: 100 }
  state: { type: select, options: [open, paid], default: open, readonly: true }
title_field: name
permissions: { clerk: all, writer: [read, create, update], typist: [read, update], drop: [create] }
workflow:
  field: state
  locked: [paid]
  transitions: { pay: { from: open, to: paid } }
`,
    'objects/line.yaml': `object: line
fields:
  text: { type: text, required: true }
  words: { type: int, default: 0, min: 0 }
  code: { type: text, unique: true }
  job: { type: link, to: job, required: true, belongs: true }
title_field: text
permissions: { clerk: all, writer: [read, create], typist: [read], drop: [create] }
hooks: { before_save: check }
`,
    'hooks/line.ts': 'export function check() {}\n',
  }).map(([path, text]) => ({ path, text })),
);
if (!loaded.model) throw new Error(JSON.stringify(loaded.diagnostics));
const model = loaded.model;
const fn: HookFn = (_, doc) => {
  if (doc['text'] === 'bad') throw new HookFailure('line.text', 'XX001', 'no such text');
};
const hooks: Hooks = new Map([['line', { before_save: [{ name: 'check', fn }] }]]);

let db: Db;
let records: RecordService;
let saves: ReturnType<typeof createPartSaves>;
let as: (role: string) => Ctx;

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const platform = createPlatform(db);
  const tenant = await platform.createTenant('T');
  const user = await platform.createUser({ email: 'a@example.test' });
  await platform.addMember(tenant.id, user.id, ['clerk']);
  as = (role) => ({ tenantId: tenant.id, userId: user.id, roles: [role] });
  records = createRecordService(db, model, { hooks });
  saves = createPartSaves(db, model, (tx) => createRecordService(tx, model, { hooks }));
});

const list = (object: string, q: string) =>
  records.list(
    as('clerk'),
    object,
    parseQuery(
      model.objects.find((o) => o.name === object)!,
      new URLSearchParams(q),
    ) as ListQuery,
  );
const linesOf = async (job: string) => (await list('line', `job=${job}&sort=text`)).rows;
const jobs = async () => (await list('job', '')).total;

describe('a record with its parts', () => {
  it('is made in one go, with what they add up to', async () => {
    const line = [
      { text: 'a', words: 3 },
      { text: 'b', words: 4 },
    ];
    const doc = await saves.insert(as('writer'), 'job', { name: 'One' }, { line });
    expect(doc['total']).toBe(7);
    expect((await linesOf(doc.id)).map((l) => l['text'])).toEqual(['a', 'b']);
  });

  it('is not made when a part is wrong, and every wrong row is told', async () => {
    const before = await jobs();
    const line = [{ text: 'a' }, { words: 1 }, { text: 'c', words: -1 }];
    await expect(saves.insert(as('clerk'), 'job', { name: 'Two' }, { line })).rejects.toThrow(
      /^line\[1\]\.text DV001 .*\nline\[2\]\.words DV004 /,
    );
    await expect(
      saves.insert(as('clerk'), 'job', { name: 'Two' }, { line: [{ text: 'a' }, { text: 'bad' }] }),
    ).rejects.toThrow('line[1].text XX001 no such text');
    // What the whole does not allow is said of the whole.
    await expect(
      saves.insert(as('clerk'), 'job', { name: 'Two' }, { line: [{ text: 'a', words: 101 }] }),
    ).rejects.toThrow(/total/);
    expect(await jobs()).toBe(before);
  });

  it('is made once under one key, and its parts too', async () => {
    const key = uuidv7();
    const rows = { line: [{ text: 'a' }, { id: uuidv7(), text: 'b' }] };
    const first = await saves.insert(as('clerk'), 'job', { name: 'K' }, rows, { key });
    const again = await saves.insert(as('clerk'), 'job', { name: 'K' }, rows, { key });
    expect(again.id).toBe(first.id);
    expect(await linesOf(key)).toHaveLength(2);
    // The same rows with a change: brought up to it, not made again.
    const [, kept] = rows.line;
    await saves.update(
      as('clerk'),
      'job',
      key,
      { version: again.version },
      {
        line: [{ ...kept, text: 'b2' }],
      },
    );
    expect((await linesOf(key)).map((l) => l['text'])).toEqual(['a', 'b2']);
  });

  it('changes, adds and deletes them with one save', async () => {
    const made = await saves.insert(
      as('clerk'),
      'job',
      { name: 'Many' },
      { line: [{ text: 'a', words: 1, code: 'A' }, { text: 'b' }, { text: 'c' }] },
    );
    const [a, b] = await linesOf(made.id);
    const doc = await saves.update(
      as('clerk'),
      'job',
      made.id,
      { version: made.version, name: 'More' },
      {
        line: [
          { id: b!.id, version: b!.version, text: 'bb' },
          // Its code is free: what goes, goes first.
          { text: 'd', code: 'A' },
          { id: a!.id, version: a!.version, _delete: true },
        ],
      },
    );
    expect([doc['name'], doc['total']]).toEqual(['More', 0]);
    expect((await linesOf(made.id)).map((l) => l['text'])).toEqual(['bb', 'c', 'd']);
    await expect(
      saves.update(
        as('clerk'),
        'job',
        made.id,
        { version: doc.version, name: 'Not' },
        { line: [{ id: b!.id, version: b!.version, text: 'late' }] },
      ),
    ).rejects.toThrow(/^line\[0\]\S* DA004/);
    expect((await records.get(as('clerk'), 'job', made.id))?.['name']).toBe('More');
  });

  it('asks the rights of each, and takes no part of another record', async () => {
    const one = await saves.insert(as('clerk'), 'job', { name: 'R1' }, { line: [{ text: 'x' }] });
    const two = await saves.insert(as('clerk'), 'job', { name: 'R2' }, {});
    const [x] = await linesOf(one.id);
    const change = (role: string, id: string, version: number, row: Record<string, unknown>) =>
      saves.update(as(role), 'job', id, { version }, { line: [row] });
    const row = { id: x!.id, version: x!.version };
    await expect(change('typist', one.id, one.version, { text: 'n' })).rejects.toThrow(
      /^line\[0\] PE001/,
    );
    await expect(change('writer', one.id, one.version, { ...row, text: 'n' })).rejects.toThrow(
      /^line\[0\] PE001/,
    );
    await expect(change('writer', one.id, one.version, { ...row, _delete: true })).rejects.toThrow(
      /PE001/,
    );
    await expect(change('clerk', two.id, two.version, { ...row, text: 'n' })).rejects.toThrow(
      /belongs to another record/,
    );
    // The record it goes to is the one saved, whatever the row says.
    await change('writer', two.id, two.version, { text: 'mine', job: one.id });
    expect((await linesOf(two.id)).map((l) => l['text'])).toEqual(['mine']);
    await expect(
      saves.update(as('clerk'), 'job', two.id, { version: two.version }, { job: [{}] }),
    ).rejects.toThrow('job._parts DA001 no job belongs to job');
    // Who may not read the record gets what was made all the same.
    const blind = await saves.insert(as('drop'), 'job', { name: 'B' }, { line: [] });
    expect(blind['name']).toBe('B');
  });

  it('is left alone once the record is closed', async () => {
    const made = await saves.insert(as('clerk'), 'job', { name: 'C' }, { line: [{ text: 'x' }] });
    const paid = await records.transition(as('clerk'), 'job', made.id, 'pay', made.version);
    await expect(
      saves.update(
        as('clerk'),
        'job',
        made.id,
        { version: paid.version },
        { line: [{ text: 'y' }] },
      ),
    ).rejects.toThrow(/DA019/);
  });
});
