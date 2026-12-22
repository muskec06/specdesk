// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec, type Operation, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { DataError } from './errors.js';
import { access } from './permissions.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { uuidv7 } from './uuid.js';

const APP = 'app: perm\nroles: [editor, owner, viewer, nobody]\n';
const NOTE = `object: note
fields:
  title: text
  lines:
    type: table
    fields: { text: text }
permissions:
  editor: all
  owner: { ops: all, only: own }
  viewer: [read]
`;

function model(): SpecModel {
  const r = loadSpec([
    { path: 'app.yaml', text: APP },
    { path: 'objects/note.yaml', text: NOTE },
  ]);
  expect(r.diagnostics).toEqual([]);
  return r.model!;
}

const OPS: Operation[] = ['read', 'create', 'update', 'delete'];

describe('access', () => {
  const note = model().objects[0]!;
  const table: [string[] | undefined, string][] = [
    [['editor'], 'all all all all'],
    [['owner'], 'own all own own'],
    [['viewer'], 'all none none none'],
    [['nobody'], 'none none none none'],
    [[], 'none none none none'],
    [['owner', 'viewer'], 'all all own own'],
    [['owner', 'editor'], 'all all all all'],
    [undefined, 'all all all all'],
  ];
  it.each(table)('roles %j → %s', (roles, expected) => {
    const text = (op: Operation) => {
      const a = access(note, roles, op);
      return typeof a === 'string' ? a : a.map((r) => Object.keys(r).join('+')).join('|');
    };
    expect(OPS.map(text).join(' ')).toBe(expected);
  });

  it('parses the permission forms into the model', () => {
    expect(note.permissions).toEqual({
      editor: { ops: OPS },
      owner: { ops: OPS, only: 'own' },
      viewer: { ops: ['read'] },
    });
  });
});

describe('record service enforces permissions', () => {
  const tenantId = uuidv7();
  const ctx = (roles: string[], userId: string | undefined = uuidv7()): Ctx =>
    userId === undefined ? { tenantId, roles } : { tenantId, userId, roles };
  const alice = ctx(['owner']);
  const bob = ctx(['owner']);
  const editor = ctx(['editor']);
  const viewer = ctx(['viewer']);
  let db: Db;
  let svc: RecordService;
  let aliceNote: string;
  let bobNote: string;

  beforeAll(async () => {
    const m = model();
    db = await testDb();
    await applyMigration(db, toPhysical(m));
    svc = createRecordService(db, m);
    aliceNote = (await svc.insert(alice, 'note', { title: 'a', lines: [{ text: 'x' }] })).id;
    bobNote = (await svc.insert(bob, 'note', { title: 'b' })).id;
  });
  afterAll(() => db.close());

  const ids = async (c: Ctx): Promise<string[]> =>
    (await svc.list(c, 'note')).rows.map((r) => r.id).sort();

  it('lists only own rows for own access, all rows otherwise', async () => {
    expect(await ids(alice)).toEqual([aliceNote]);
    expect(await ids(bob)).toEqual([bobNote]);
    expect(await ids(editor)).toEqual([aliceNote, bobNote].sort());
    expect(await ids(viewer)).toEqual([aliceNote, bobNote].sort());
    expect(await ids(ctx(['owner'], undefined))).toEqual([]);
  });

  it('hides rows of others as not found (no existence leak)', async () => {
    expect(await svc.get(alice, 'note', bobNote)).toBeUndefined();
    const own = await svc.get(alice, 'note', aliceNote);
    expect(own?.['lines']).toEqual([expect.objectContaining({ text: 'x' })]);
    await expect(svc.update(alice, 'note', bobNote, { version: 999, title: 'z' })).rejects.toThrow(
      `note DA003 record ${bobNote} not found`,
    );
    await expect(svc.remove(alice, 'note', bobNote)).rejects.toThrow('DA003');
  });

  it('lets owners and editors change rows, child rows included', async () => {
    const a = await svc.update(alice, 'note', aliceNote, { version: 1, lines: [] });
    expect(a['lines']).toEqual([]);
    const e = await svc.update(editor, 'note', bobNote, { version: 1, title: 'B' });
    expect(e).toMatchObject({ title: 'B', updated_by: editor.userId });
  });

  it('refuses operations no role grants with PE001 and a hint', async () => {
    const err = await svc.insert(viewer, 'note', { title: 'v' }).catch((x: unknown) => x);
    expect(err).toBeInstanceOf(DataError);
    expect((err as DataError).format()).toBe(
      'note PE001 role(s) viewer cannot create note\n  hint: allowed roles: editor, owner',
    );
    await expect(svc.list(ctx(['nobody']), 'note')).rejects.toThrow(
      'note PE001 role(s) nobody cannot read note',
    );
    await expect(svc.get(ctx([]), 'note', aliceNote)).rejects.toThrow(
      'a user without roles cannot read',
    );
    await expect(svc.remove(viewer, 'note', aliceNote)).rejects.toThrow('PE001');
  });

  it('lets trusted code (no roles) do everything', async () => {
    const t: Ctx = { tenantId };
    expect((await svc.list(t, 'note')).total).toBe(2);
    await svc.remove(t, 'note', bobNote);
    expect(await ids(editor)).toEqual([aliceNote]);
  });
});
