// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** Names over links in reports and prints, as each role may read them (faz-29/03a). */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  exportRows,
  rowTexts,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec, modelFor, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadBoardView } from '../model/board.js';
import { loadCalendarView } from '../model/calendar.js';
import { loadDashboard } from '../model/dashboard.js';
import { loadPrintView } from '../model/print.js';
import { loadReportView } from '../model/report.js';
import { fillMessage } from '../model/send.js';
import { loadListView } from '../model/list-view.js';
import { renderReport } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const model: SpecModel = (() => {
  const r = loadSpec([
    {
      path: 'app.yaml',
      text: 'app: far\nroles: [office, some, none, plain]\ncurrency: EUR\ntimezone: Europe/Istanbul\n',
    },
    {
      path: 'objects/course.yaml',
      text: `object: course
title_field: name
fields:
  name: { type: text, required: true }
  kind: { type: select, options: [safety, language] }
  price: money
  level: { type: int, read: [office] }
  open: bool
permissions: { office: all, plain: all, some: { ops: [read], where: open=true } }
`,
    },
    {
      path: 'objects/session.yaml',
      text: 'object: session\nfields:\n  course: { type: link, to: course }\n  starts_at: datetime\npermissions: { office: all, some: all, none: all, plain: all }\n',
    },
    {
      path: 'objects/booking.yaml',
      text: 'object: booking\nfields:\n  session: { type: link, to: session }\n  who: text\n  day: { type: date, default: today }\n  state: { type: select, options: [new, done], default: new }\n  seats: int\n  lines: { type: table, fields: { note: text, n: int } }\npermissions: { office: all, some: all, none: all, plain: all }\n',
    },
    {
      path: 'views/booking.yaml',
      text: `object: booking
views:
  kinds: { type: report, group_by: [session.course.kind, 'session.starts_at:month'], measures: [count, 'sum:seats'], filter: 'seats[gt]=0', totals: true }
  courses: { type: report, group_by: [session.course], measures: [count], chart: bar }
  names: { type: report, group_by: [session.course.name], measures: [count], sort: -session.course.name }
  down: { type: report, group_by: [session.course.kind], measures: [count], sort: -session.course.kind }
  notes: { type: report, group_by: [session.course.name, lines.note], measures: ['sum:lines.n'] }
  levels: { type: report, group_by: [session.course.level], measures: [count] }
  list: { type: list, columns: [who, session.course.name, session.course.kind, session.course.level, session.course] }
  board: { type: kanban, group_by: state, card: [session.course.name, session.course.price] }
  days: { type: calendar, date_field: day, show: [session.course.name, who, session.course.kind] }
  paper: { type: print, header: [session.course.name, session.starts_at], sections: [{ fields: [who, session.course, session.course.price, session.course.level] }] }
`,
    },
    {
      path: 'views/_app.yaml',
      text: `pages:
  home:
    type: dashboard
    blocks:
      - chart: { object: booking, chart: bar, group: session.starts_at, by: month, measure: 'sum:seats' }
      - chart: { object: booking, chart: donut, group: session.course.kind }
`,
    },
  ]);
  expect(r.diagnostics).toEqual([]);
  return r.model!;
})();

let db: Db;
let tenantId: string;
let svc: ReturnType<typeof createRecordService>;
const ids: Record<string, string> = {};
const as = (role: string): Ctx => ({ tenantId, roles: [role] });

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  tenantId = (await pf.createTenant('T')).id;
  svc = createRecordService(db, model);
  const add = async (object: string, key: string, doc: object) =>
    (ids[key] = (await svc.insert(as('office'), object, { ...doc })).id);
  await add('course', 'fire', { name: 'Fire', kind: 'safety', price: '90', level: 3, open: true });
  await add('course', 'thai', { name: 'Thai', kind: 'language', price: '40', open: false });
  // 22:30 on 31 January in UTC is February in Istanbul.
  await add('session', 's1', { course: ids['fire'], starts_at: '2027-01-31T22:30:00Z' });
  await add('session', 's2', { course: ids['thai'], starts_at: '2027-01-10T08:00:00Z' });
  await add('session', 's3', {});
  for (const [who, s, seats] of [
    ['Ann', 's1', 2],
    ['Bo', 's1', 1],
    ['Cy', 's2', 4],
    ['Di', 's3', 1],
    ['Ed', undefined, 1],
  ] as const)
    await add('booking', who, {
      who,
      seats,
      ...(s ? { session: ids[s] } : {}),
      lines: [{ note: 'x', n: seats }],
    });
});
afterAll(() => db.close());

/** The report as the role sees it, one line per row. */
async function report(role: string, view: string): Promise<string[]> {
  const seen = modelFor(model, [role]);
  const o = { lang: 'en' as const, roles: [role] };
  const vm = await loadReportView(
    createRecordSource(db, seen, as(role)),
    seen,
    'booking',
    view,
    '',
    o,
  );
  return vm.rows.map((r) => r.cells.join(' | '));
}
const paper = async (role: string, who = 'Ann') => {
  const seen = modelFor(model, [role]);
  const vm = await loadPrintView(
    createRecordSource(db, seen, as(role)),
    seen,
    'booking',
    ids[who]!,
    'paper',
    {
      lang: 'en',
      roles: [role],
    },
  );
  return [...vm!.header, ...vm!.sections[0]!.items].map((x) => `${x.label}: ${x.text}`);
};

describe('a report by values over links', () => {
  it('groups by them, dates in the clock of the app, selects in their order', async () => {
    expect(await report('office', 'kinds')).toEqual([
      'Safety | Feb 2027 | 2 | 3',
      'Language | Jan 2027 | 1 | 4',
      '(none) | (none) | 2 | 2',
    ]);
    expect(await report('office', 'down')).toEqual(['Language | 1', 'Safety | 2', '(none) | 2']);
    expect(await report('office', 'names')).toEqual(['Thai | 1', 'Fire | 2', '(none) | 2']);
    expect((await report('office', 'courses')).sort()).toEqual([
      '(none) | 2',
      'Fire | 2',
      'Thai | 1',
    ]);
    expect(await report('office', 'notes')).toEqual([
      'Fire | x | 3',
      'Thai | x | 4',
      '(none) | x | 2',
    ]);
  });

  it('counts every row, but names nothing the reader may not read', async () => {
    // `some` reads open courses only; `none` no course at all.
    expect(await report('some', 'names')).toEqual(['Fire | 2', '(none) | 3']);
    // Which course it is they may read in the session, but not its name.
    const [none, unnamed, fire] = (await report('some', 'courses')).sort();
    expect([none, fire]).toEqual(['(none) | 2', 'Fire | 2']);
    expect(unnamed).toBe(`${ids['thai']!.slice(0, 8)} | 1`);
    expect(await report('none', 'names')).toEqual(['(none) | 5']);
    expect(await report('none', 'kinds')).toEqual([
      '(none) | Jan 2027 | 1 | 4',
      '(none) | Feb 2027 | 2 | 3',
      '(none) | (none) | 2 | 2',
    ]);
  });

  it('is gone with a field hidden from them, also when it is asked for directly', async () => {
    expect(modelFor(model, ['plain']).views!.some((v) => v.name === 'levels')).toBe(false);
    const ask = (ctx: Ctx) =>
      svc.aggregate(ctx, 'booking', {
        groups: [{ field: 'session.course.level' }],
        measures: [{ fn: 'count' }],
      });
    await expect(ask(as('plain'))).rejects.toMatchObject({ code: 'DA005' });
    expect((await ask(as('office'))).map((r) => [r.keys, r.values])).toEqual([
      [['3'], [2]],
      [[null], [3]],
    ]);
    // A key that may read bookings only.
    const key = { ...as('office'), limits: { read: ['booking'] } };
    expect((await ask(key)).map((r) => [r.keys, r.values])).toEqual([[[null], [5]]]);
  });

  it('forgets a deleted record, and every row leads to its records', async () => {
    const id = (await svc.insert(as('office'), 'session', { course: ids['fire'] })).id;
    const b = (await svc.insert(as('office'), 'booking', { who: 'Flo', session: id })).id;
    expect((await report('office', 'names'))[1]).toBe('Fire | 3');
    await db.query({
      text: 'UPDATE app_far.session SET deleted_at = now() WHERE id = $1',
      values: [id],
    } as never);
    expect((await report('office', 'names'))[1]).toBe('Fire | 2');
    await svc.remove(as('office'), 'booking', b);
    const source = createRecordSource(db, model, as('office'));
    const vm = await loadReportView(source, model, 'booking', 'names', '', { lang: 'en' });
    for (const r of vm.rows)
      expect([
        r.cells,
        (await source.list('booking', r.href!.slice('/booking'.length))).total,
      ]).toEqual([r.cells, Number(r.cells.at(-1))]);
    expect(vm.columns[0]).toMatchObject({ field: 'session.course.name', label: 'Course' });
    expect(renderReport(vm)).toContain('Thai');
  });
});

describe('a print with values over links', () => {
  it('shows what the reader may read, each under its own name', async () => {
    expect(await paper('office')).toEqual([
      'Course: Fire',
      'Starts At: Feb 1, 2027, 1:30 AM',
      'Who: Ann',
      'Course: Fire',
      'Price: €90.00',
      'Level: 3',
    ]);
    expect(await paper('plain')).toEqual([
      'Course: Fire',
      'Starts At: Feb 1, 2027, 1:30 AM',
      'Who: Ann',
      'Course: Fire',
      'Price: €90.00',
    ]);
    expect((await paper('some', 'Cy')).slice(0, 2)).toEqual([
      'Course: ',
      'Starts At: Jan 10, 2027, 11:00 AM',
    ]);
    expect((await paper('none'))[0]).toBe('Course: ');
    expect((await paper('office', 'Ed'))[0]).toBe('Course: ');
  });
});

describe('lists, boards, calendars, charts and messages with values over links', () => {
  const open = (role: string) => {
    const seen = modelFor(model, [role]);
    return {
      seen,
      source: createRecordSource(db, seen, as(role)),
      o: { lang: 'en' as const, roles: [role] },
    };
  };
  const list = async (role: string) => {
    const { seen, source, o } = open(role);
    const vm = await loadListView(source, seen, 'booking', 'sort=who&limit=3', o);
    return [vm.columns.map((c) => c.label), ...vm.rows.map((r) => r.cells.map((c) => c.text))].map(
      (r) => r.join(' | '),
    );
  };

  it('a list has them as columns, with what the reader may read', async () => {
    expect(await list('office')).toEqual([
      'Who | Course | Kind | Level | Course',
      'Ann | Fire | Safety | 3 | Fire',
      'Bo | Fire | Safety | 3 | Fire',
      'Cy | Thai | Language |  | Thai',
    ]);
    expect((await list('plain')).slice(0, 2)).toEqual([
      'Who | Course | Kind | Course',
      'Ann | Fire | Safety | Fire',
    ]);
    // Of the closed course nothing but that there is one.
    expect((await list('some'))[3]).toMatch(/^Cy \| {2}\| {2}\| /);
    expect(JSON.stringify([await list('some'), await list('none')])).not.toContain('Thai');
  });

  it('a board shows them on its cards and adds up no price of another record', async () => {
    const { seen, source, o } = open('office');
    const vm = await loadBoardView(source, seen, 'booking', 'board', '', o);
    const col = vm.columns.find((c) => c.value === 'new')!;
    expect(
      col.cards.find((c) => c.title === 'Ann' || c.fields.some((f) => f.text === 'Fire')),
    ).toBeDefined();
    expect(JSON.stringify(col.cards)).toContain('€90.00');
    expect(JSON.stringify(vm)).not.toContain('€220.00');
  });

  it('an entry of a calendar says what its view names', async () => {
    const titles = async (role: string) => {
      const { seen, source, o } = open(role);
      const vm = await loadCalendarView(source, seen, 'booking', 'days', '', o);
      return [...new Set(vm.days.flatMap((d) => d.events).map((e) => e.title))].sort();
    };
    const all = await titles('office');
    expect(all).toContain('Fire · Ann · Safety');
    expect(all).toContain('Ed');
    expect(await titles('some')).toContain('Cy');
  });

  it('a chart on a page groups by them, in the clock of the app', async () => {
    const { seen, source, o } = open('office');
    const { blocks } = await loadDashboard(source, seen, seen.pages![0]!, o);
    const text = JSON.stringify(blocks);
    expect(text).toContain('Feb 2027');
    expect(text).toContain('Safety');
    expect(text).not.toContain('"error"');
  });

  it('a message fills them in', async () => {
    const send = {
      to: ['who'],
      subject: '{session.course.name}',
      text: '{session.starts_at} {session.course.kind}',
    };
    const said = async (role: string) => {
      const { seen, source, o } = open(role);
      const m = await fillMessage(source, seen, 'booking', ids['Cy']!, send, o);
      return `${m!.subject}: ${m!.text}`;
    };
    expect(await said('office')).toBe('Thai: Jan 10, 2027, 11:00 AM Language');
    expect(await said('some')).toBe(': Jan 10, 2027, 11:00 AM');
  });

  it('an export has the columns of the list, and refuses what may not be read', async () => {
    const csv = async (role: string, columns: string[]) => {
      let out = '';
      for await (const part of exportRows(
        svc,
        model,
        as(role),
        'booking',
        { sort: [{ field: 'who', dir: 'asc' }] },
        { columns, lang: 'en' },
      ))
        out += part;
      return out
        .split('\r\n')
        .slice(0, 3)
        .map((l) => l.split(',').slice(1).join());
    };
    const columns = ['who', 'session.course.name', 'session.course.kind'];
    expect(await csv('office', columns)).toEqual([
      'Who,Course,Kind',
      'Ann,Fire,safety',
      'Bo,Fire,safety',
    ]);
    await expect(csv('plain', ['session.course.level'])).rejects.toThrow(/cannot be exported/);
    await expect(csv('office', ['session.nope'])).rejects.toThrow(/cannot be exported/);
    const rows = (await svc.list(as('some'), 'booking', {})).rows;
    const texts = await rowTexts(svc, model, as('some'), 'booking', columns, rows, 'en');
    expect([...texts.values()].map((t) => t.join('/')).sort()).toEqual([
      'Ann/Fire/Safety',
      'Bo/Fire/Safety',
      'Cy',
      'Di',
      'Ed',
    ]);
  });
});
