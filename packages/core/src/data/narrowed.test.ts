// SPDX-License-Identifier: AGPL-3.0-or-later
/** A link narrowed by a value that is copied from another record (faz-47/02c). */
import { loadSpec } from '@specdesk/spec';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { testDb } from '../db/testing.js';
import { createPartSaves } from './parts.js';
import { createRecordService } from './records.js';
import type { Ctx, Input, RecordService } from './record-types.js';
import { sampleData } from './sample.js';
import { ValidationError } from './validate.js';

const model = loadSpec(
  Object.entries({
    'app.yaml': 'app: site\n',
    'objects/project.yaml':
      'object: project\ntitle_field: name\nfields: { name: { type: text, required: true }, secret: { type: bool } }\npermissions: { boss: all, clerk: { ops: [read], where: secret=false } }\n',
    'objects/position.yaml': `object: position
title_field: name
fields:
  name: { type: text, required: true }
  project: { type: link, to: project, required: true }
permissions: { boss: all, clerk: [read] }
`,
    'objects/request.yaml': `object: request
title_field: name
fields:
  name: { type: text, required: true }
  project: { type: link, to: project, required: true }
permissions: { boss: all, clerk: { ops: [read, create, update], where: project.secret=false } }
`,
    'objects/line.yaml': `object: line
fields:
  request: { type: link, to: request, required: true, belongs: true }
  project: { type: link, to: project, fetch: request.project, live: true }
  position: { type: link, to: position, required: true, filter: "project={project}" }
permissions: { boss: all, clerk: [read, create, update] }
`,
    'objects/order.yaml': `object: order
fields:
  request: { type: link, to: request }
  project: { type: link, to: project, fetch: request.project, refetch: true }
  items:
    type: table
    fields:
      line: { type: link, to: line }
      project: { type: link, to: project, fetch: line.project }
      position: { type: link, to: position, filter: "project={project}" }
  position: { type: link, to: position, filter: "project={project}" }
permissions: { boss: all, clerk: [read, create, update] }
`,
    'views/request.yaml':
      'object: request\nviews: { form: { type: form, related: [{ object: line, link_field: request }] } }\n',
  }).map(([path, text]) => ({ path, text })),
).model!;

let db: Db;
let records: RecordService;
let boss: Ctx;
let clerk: Ctx;
const ids: Record<string, string> = {};

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const u = await pf.createUser({ email: 'a@example.test' });
  await pf.addMember(t.id, u.id, ['boss']);
  boss = { tenantId: t.id, userId: u.id, roles: ['boss'] };
  clerk = { ...boss, roles: ['clerk'] };
  records = createRecordService(db, model);
  for (const p of ['A', 'B', 'S']) {
    const project = await records.insert(boss, 'project', { name: p, secret: p === 'S' });
    ids[p] = project.id;
    ids[`pos${p}`] = (
      await records.insert(boss, 'position', { name: `pos ${p}`, project: project.id })
    ).id;
    ids[`req${p}`] = (
      await records.insert(boss, 'request', { name: `req ${p}`, project: project.id })
    ).id;
  }
});

const said = async (p: Promise<unknown>): Promise<string[]> => {
  const e = await p.then(
    () => undefined,
    (x: unknown) => x,
  );
  if (e === undefined) return [];
  if (!(e instanceof ValidationError)) throw e as Error;
  return e.issues.map((i) => `${i.target} ${i.code} ${i.message}`);
};
const line = (r: string, p: string) => ({ request: ids[r], position: ids[p] });
const wrong = (target: string, pos = 'B', project = 'A') =>
  `${target} DV013 position pos ${pos} does not match project=${project}`;

describe('a pick narrowed by a copied value', () => {
  it('takes one that fits and refuses another, on a live copy', async () => {
    expect(await said(records.insert(clerk, 'line', line('reqA', 'posA')))).toEqual([]);
    expect(await said(records.insert(clerk, 'line', line('reqA', 'posB')))).toEqual([
      wrong('line.position'),
    ]);
  });

  it('asks again when the link changes the copy comes by', async () => {
    const l = await records.insert(clerk, 'line', line('reqA', 'posA'));
    const moved = (patch: object) =>
      said(records.update(clerk, 'line', l.id, { version: 1, ...patch }));
    expect(await moved({ request: ids['reqB'] })).toEqual([wrong('line.position', 'A', 'B')]);
    expect(await moved({ position: ids['posB'] })).toEqual([wrong('line.position')]);
    expect(await moved(line('reqB', 'posB'))).toEqual([]);
  });

  it('knows a copy people may change, and those in the rows of a table', async () => {
    const l = await records.insert(boss, 'line', line('reqA', 'posA'));
    const order = (x: Input) => said(records.insert(clerk, 'order', x));
    expect(await order({ request: ids['reqA'], position: ids['posA'] })).toEqual([]);
    expect(await order({ request: ids['reqA'], position: ids['posB'] })).toEqual([
      wrong('order.position'),
    ]);
    // Typed over, what is typed counts.
    expect(await order({ request: ids['reqA'], project: ids['B'], position: ids['posB'] })).toEqual(
      [],
    );
    // Nothing to go by: every one fits.
    expect(await order({ position: ids['posB'] })).toEqual([]);
    expect(
      await order({
        items: [
          { line: l.id, position: ids['posA'] },
          { line: l.id, position: ids['posB'] },
        ],
      }),
    ).toEqual([wrong('order.items[1].position')]);
  });

  it('tells nothing of a record the person may not read', async () => {
    const r = await said(records.insert(clerk, 'line', line('reqS', 'posA')));
    expect(r).toEqual([`line.request DV010 request ${ids['reqS']} not found`]);
  });

  it('holds for lines saved with their request', async () => {
    const saves = createPartSaves(db, model, (tx) => createRecordService(tx, model));
    const save = (...p: string[]) =>
      said(
        saves.insert(
          clerk,
          'request',
          { name: 'new', project: ids['A'] },
          { line: p.map((x) => ({ position: ids[x] })) },
        ),
      );
    expect(await save('posA', 'posA')).toEqual([]);
    expect(await save('posA', 'posB')).toEqual([wrong('line[1].position')]);
  });

  it('sample data fits too', async () => {
    const other = await createPlatform(db).createTenant('Sample');
    await sampleData(records, model, { tenantId: other.id });
    const lines = await records.list({ tenantId: other.id }, 'line');
    expect(lines.rows.length).toBeGreaterThan(0);
  });
});
