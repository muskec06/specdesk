// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** Lists in groups, and values behind links on a form (faz-29/03c). */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  parseQuery,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec, modelFor, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import { loadFormFar, loadFormView } from '../model/form-view.js';
import { loadListView } from '../model/list-view.js';
import { renderList } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const files = (views: string) => [
  {
    path: 'app.yaml',
    text: 'app: groups\nroles: [office, some, plain]\ntimezone: Europe/Istanbul\n',
  },
  {
    path: 'objects/course.yaml',
    text: `object: course
title_field: name
fields:
  name: { type: text, required: true }
  kind: { type: select, options: [safety, language] }
  level: { type: int, read: [office] }
  open: bool
permissions: { office: all, plain: all, some: { ops: [read], where: open=true } }
`,
  },
  {
    path: 'objects/session.yaml',
    text: 'object: session\nfields:\n  course: { type: link, to: course }\n  starts_at: datetime\n  secret: { type: select, options: [a, b], read: [office] }\npermissions: { office: all, some: all, plain: all }\n',
  },
  {
    path: 'objects/booking.yaml',
    text: 'object: booking\nfields:\n  session: { type: link, to: session }\n  who: text\n  paid: bool\n  state: { type: select, options: [new, done, away], default: new }\n  lines: { type: table, fields: { n: int } }\npermissions: { office: all, plain: all, some: { ops: [read], where: paid=true } }\n',
  },
  { path: 'views/booking.yaml', text: `object: booking\nviews:\n${views}` },
  {
    path: 'views/session.yaml',
    text: 'object: session\nviews:\n  secrets: { type: list, columns: [record_name], group_by: secret }\n',
  },
  {
    path: 'views/_app.yaml',
    text: 'pages:\n  home:\n    type: dashboard\n    blocks:\n      - list: { object: booking, view: courses }\n',
  },
];
const VIEWS = `  courses: { type: list, columns: [who], group_by: session.course, sort: who, page_size: 2 }
  names: { type: list, columns: [who], group_by: -session.course.name, sort: -who }
  months: { type: list, columns: [who], group_by: '-session.starts_at:month', sort: who }
  states: { type: list, columns: [who], group_by: state, sort: who }
  paids: { type: list, columns: [who], group_by: paid, sort: who }
  made: { type: list, columns: [who], group_by: 'created_at:year' }
  form:
    type: form
    layout:
      - { section: Who, fields: [who, session, session.course.name, session.starts_at, session.course.level] }
`;
const model: SpecModel = (() => {
  const r = loadSpec(files(VIEWS));
  expect(r.diagnostics).toEqual([]);
  return r.model!;
})();

let db: Db;
let tenantId: string;
let svc: ReturnType<typeof createRecordService>;
const ids: Record<string, string> = {};
const as = (role: string): Ctx => ({ tenantId, roles: [role] });
const source = (role: string) => createRecordSource(db, modelFor(model, [role]), as(role));

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  tenantId = (await createPlatform(db).createTenant('T')).id;
  svc = createRecordService(db, model);
  const add = async (object: string, key: string, doc: object) =>
    (ids[key] = (await svc.insert(as('office'), object, { ...doc })).id);
  await add('course', 'thai', { name: 'Thai', kind: 'language', open: false });
  await add('course', 'fire', { name: 'Fire', kind: 'safety', level: 3, open: true });
  // 22:30 on 31 January in UTC is February in Istanbul.
  await add('session', 's1', { course: ids['fire'], starts_at: '2027-01-31T22:30:00Z' });
  await add('session', 's2', { course: ids['thai'], starts_at: '2027-01-10T08:00:00Z' });
  await add('session', 's3', { course: ids['fire'], starts_at: '2027-01-12T08:00:00Z' });
  for (const [who, s, state, paid] of [
    ['Ann', 's1', 'done', true],
    ['Bo', 's2', 'away', true],
    ['Cy', 's3', 'new', false],
    ['Di', 's1', 'new', true],
    ['Ed', undefined, 'done', false],
  ] as const)
    await add('booking', who, { who, state, paid, ...(s ? { session: ids[s] } : {}) });
});
afterAll(() => db.close());

const list = (role: string, view: string, query = '', object = 'booking') =>
  loadListView(
    source(role),
    modelFor(model, [role]),
    object,
    query,
    { lang: 'en', roles: [role] },
    view,
  );
/** The rows under their headings, in one line. */
const lines = async (role: string, view: string, query = '') => {
  const vm = await list(role, view, query);
  return vm.rows
    .map((r, i) => {
      const g = vm.groups?.find((x) => x.from === i);
      return `${g ? `[${g.label}${g.goesOn ? ' …' : ''} ${g.count}] ` : ''}${r.cells[0]!.text}`;
    })
    .join(' ');
};

describe('lists in groups (faz-29/03c)', () => {
  it('orders links by their name, and goes on over the pages', async () => {
    expect(await lines('office', 'courses')).toBe('[Course: Fire 3] Ann Cy');
    expect(await lines('office', 'courses', 'offset=2')).toBe(
      '[Course: Fire … 3] Di [Course: Thai 1] Bo',
    );
    expect(await lines('office', 'courses', 'offset=4')).toBe('[Course: (none) 1] Ed');
  });

  it('takes choices in their order, periods on the clock of the app, last first with -', async () => {
    expect(await lines('office', 'states')).toBe(
      '[State: New 2] Cy Di [State: Done 2] Ann Ed [State: Away 1] Bo',
    );
    expect(await lines('office', 'months')).toBe(
      '[Starts At: Feb 2027 2] Ann Di [Starts At: Jan 2027 2] Bo Cy [Starts At: (none) 1] Ed',
    );
    expect(await lines('office', 'names')).toBe(
      '[Course: Thai 1] Bo [Course: Fire 3] Di Cy Ann [Course: (none) 1] Ed',
    );
    const by = await svc.list(as('office'), 'booking', { group: { field: 'created_by' } });
    expect(by.groups).toEqual([{ key: null, count: 5, at: 1, rows: 5 }]);
    expect((await list('office', 'made')).groups).toMatchObject([{ count: 5, from: 0 }]);
    expect(await lines('office', 'paids')).toBe('[Paid: No 2] Cy Ed [Paid: Yes 3] Ann Bo Di');
  });

  it('counts what the filters and the rules of the reader leave', async () => {
    expect(await lines('office', 'states', 'who[ne]=Di')).toBe(
      '[State: New 1] Cy [State: Done 2] Ann Ed [State: Away 1] Bo',
    );
    expect(await lines('some', 'states')).toBe(
      '[State: New 1] Di [State: Done 1] Ann [State: Away 1] Bo',
    );
    // The closed course is not theirs to read, neither its name nor that there is one.
    expect(await lines('some', 'names')).toBe('[Course: Fire 2] Di Ann [Course: (none) 1] Bo');
  });

  it('drops a group the reader does not see, and refuses to ask for it', async () => {
    expect((await list('office', 'secrets', '', 'session')).groups).toHaveLength(1);
    expect((await list('plain', 'secrets', '', 'session')).groups).toBeUndefined();
    await expect(svc.list(as('plain'), 'session', { group: { field: 'secret' } })).rejects.toThrow(
      /DA005/,
    );
    for (const [group, why] of [
      [{ field: 'nope' }, /cannot group/],
      [{ field: 'lines' }, /cannot group/],
      [{ field: 'session.starts_at' }, /needs a unit/],
      [{ field: 'state', by: 'month' }, /no date/],
    ] as const)
      await expect(svc.list(as('office'), 'booking', { group })).rejects.toThrow(why);
    const def = model.objects.find((o) => o.name === 'booking')!;
    expect(parseQuery(def, new URLSearchParams('_group=state;drop'))).toMatchObject([
      { code: 'QL004' },
    ]);
    expect(parseQuery(def, new URLSearchParams('_group=-session.starts_at:week'))).toEqual({
      group: { field: 'session.starts_at', by: 'week', desc: true },
    });
  });

  it('shows the headings in the text form, and none in a block of a page', async () => {
    const text = renderList(await list('office', 'courses', 'offset=2'));
    expect(text).toContain('-- Course: Fire (continued) (3) --\n| Di ');
    const page = await loadDashboard(source('office'), model, model.pages![0]!, {
      lang: 'en',
      roles: ['office'],
    });
    expect(JSON.stringify(page)).not.toContain('"groups"');
  });

  it('says what is wrong in the spec', () => {
    const say = (by: string) =>
      loadSpec(files(`  list: { type: list, group_by: '${by}' }\n`))
        .diagnostics.filter((d) => d.code !== 'VW006')
        .map((d) => `${d.code} ${d.message}`);
    expect(say('state')).toEqual([]);
    expect(say('created_by')).toEqual([]);
    expect(say('session.starts_at')).toEqual(["VW003 'session.starts_at' needs a unit"]);
    expect(say('session.starts_at:hour')).toEqual(["VW003 'session.starts_at:hour' needs a unit"]);
    expect(say('state:month')).toEqual(["VW003 'state' is no date"]);
    expect(say('lines')[0]).toMatch(/^VW003/);
    expect(say('nope')[0]).toMatch(/^VW002/);
  });
});

describe('values behind links on a form', () => {
  const form = async (role: string, id?: string, prefill?: Record<string, unknown>) => {
    const seen = modelFor(model, [role]);
    const vm = await loadFormView(
      source(role),
      seen,
      'booking',
      id,
      { lang: 'en', roles: [role] },
      prefill ? { prefill } : {},
    );
    return vm!.fields.map((f) => `${f.label}=${f.text}${f.readonly ? ' (shown)' : ''}`);
  };
  it('shows them as the reader may see them, never to type in', async () => {
    const rows = await form('office', ids['Ann']);
    expect(rows).toContain('Course=Fire (shown)');
    expect(rows).toContain('Level=3 (shown)');
    expect(rows.find((x) => x.startsWith('Starts At'))).toMatch(/2027.*\(shown\)/);
    expect((await form('plain', ids['Ann'])).some((x) => x.includes('Level'))).toBe(false);
    expect(await form('some', ids['Bo'])).toContain('Course= (shown)');
    expect(await form('office', undefined, { session: ids['s2'] })).toContain(
      'Course=Thai (shown)',
    );
  });
  it('reads them again for another link', async () => {
    const far = await loadFormFar(source('office'), model, 'booking', { session: ids['s2'] });
    expect(far.doc['session.course.name']).toBe('Thai');
  });
});
