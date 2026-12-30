// SPDX-License-Identifier: AGPL-3.0-or-later
/** Values behind links in reports, prints and public choices (faz-29/03a, D-285). */
import { describe, expect, it } from 'vitest';
import { farField, fillFar, loadSpec, modelFor, type SpecModel } from './index.js';

const load = (views: string, show = 'course.name') =>
  loadSpec([
    {
      path: 'app.yaml',
      text: `app: tr
roles: [office, boss, site]
currencies: [EUR, USD]
currency: EUR
rates: rate
forms:
  book: { object: booking, role: site, fields: [session], offer: { session: { show: [${show}] } } }
`,
    },
    {
      path: 'objects/rate.yaml',
      text: 'object: rate\nfields:\n  currency: { type: select, required: true, options: [USD] }\n  date: { type: date, required: true }\n  rate: { type: decimal, scale: 6, required: true }\npermissions: { office: all }\n',
    },
    {
      path: 'objects/course.yaml',
      text: `object: course
label: Course
title_field: name
currency: { field: cur, date: since }
fields:
  name: { type: text, required: true }
  kind: { type: select, options: [language, safety] }
  cur: { type: select, options: [EUR, USD] }
  price: money
  since: date
  margin: { type: int, read: [boss] }
  owner: { type: link, to: user }
  tutor: { type: text, personal: true }
  tel: { type: text, fetch: home.phone }
  home: { type: link, to: course }
  phone: { type: text, personal: true }
  file: attachment
permissions: { office: all, boss: all }
`,
    },
    {
      path: 'objects/session.yaml',
      text: 'object: session\nfields:\n  course: { type: link, to: course }\n  owner: { type: link, to: user }\n  secret: { type: link, to: course, read: [boss] }\n  starts_at: datetime\npermissions: { office: all, boss: all }\n',
    },
    {
      path: 'objects/booking.yaml',
      text: 'object: booking\nfields:\n  session: { type: link, to: session }\n  who: text\n  day: date\n  state: { type: select, options: [new, done] }\n  lines: { type: table, fields: { note: text } }\npermissions: { office: all, boss: all, site: [create] }\n',
    },
    { path: 'views/booking.yaml', text: `object: booking\nviews:\n${views}` },
  ]);
const said = (r: ReturnType<typeof load>) =>
  r.diagnostics
    .filter((d) => /^(VW|FM)/.test(d.code))
    .map((d) => `${d.code} ${d.message}${d.hint ? ` (${d.hint})` : ''}`);
const good = `  sales: { type: report, group_by: [session.course.kind, 'session.starts_at:month'], measures: [count], sort: -session.course.kind }
  margins: { type: report, group_by: [session.course.margin], measures: [count] }
  paper: { type: print, header: [session.course.name, session.starts_at], sections: [{ fields: [who, session.course.margin] }] }
`;

describe('fields behind links in lists, boards, calendars, charts and emails', () => {
  const check = (views: string) => said(load(good + views));

  it('are taken over at most two links', () => {
    expect(
      check(`  list: { type: list, columns: [who, session.course.name] }
  board: { type: kanban, group_by: state, card: [session.course.name] }
  days: { type: calendar, date_field: day, show: [who, session.course.name] }
`),
    ).toEqual([]);
  });

  it('are refused when there is no such way', () => {
    expect(check('  list: { type: list, columns: [who.name, session.nope] }\n').join()).toMatch(
      /a dot leads through a link.*nope/s,
    );
  });
});

describe('fields behind links', () => {
  const r = load(good);
  const model = r.model as SpecModel;
  const def = (name: string) => model.objects.find((o) => o.name === name)!;

  it('are named by their path in reports, prints and public choices', () => {
    expect(said(r)).toEqual([]);
    const sales = model.views!.find((v) => v.name === 'sales')!;
    expect(sales).toMatchObject({
      group_by: [
        { field: 'session.course.kind', options: ['language', 'safety'] },
        { field: 'session.starts_at', by: 'month' },
      ],
    });
  });

  it('say what they are: the name of a course is "Course"', () => {
    const name = farField(model.objects, def('booking'), 'session.course.name')!;
    expect(name.field).toMatchObject({ name: 'session.course.name', label: { en: 'Course' } });
    expect(name.links).toEqual([
      { name: 'session', to: 'session' },
      { name: 'course', to: 'course' },
    ]);
    expect(farField(model.objects, def('session'), 'course.price')!.field).toMatchObject({
      label: { en: 'Price' },
    });
    for (const path of ['who', 'who.name', 'lines.note', 'session.nope', 'session.course.owner.x'])
      expect(farField(model.objects, def('booking'), path), path).toBeUndefined();
  });

  it('are gone for whoever may not read them, or a link on the way', () => {
    const office = modelFor(model, ['office']);
    expect(office.views!.map((v) => v.name)).toEqual(['paper', 'sales']);
    expect(office.views![0]).toMatchObject({ sections: [{ fields: ['who'] }] });
    expect(modelFor(model, ['boss']).views).toHaveLength(3);
    expect(farField(office.objects, def('booking'), 'session.course.margin')).toBeUndefined();
    expect(
      farField(
        office.objects,
        office.objects.find((o) => o.name === 'session')!,
        'secret.name',
      ),
    ).toBeUndefined();
  });

  it('read each way of links once, and nothing for what the lookup does not give', async () => {
    const asked: string[] = [];
    const rows: Record<string, Record<string, unknown>[]> = {
      session: [
        { id: 's1', course: 'c1', starts_at: '2027-01-01T08:00:00Z' },
        { id: 's2', course: 'c2' },
      ],
      course: [{ id: 'c1', name: 'Yoga', price: '5' }],
    };
    const docs = [
      { id: 'b1', session: 's1' },
      { id: 'b2', session: 's2' },
      { id: 'b3', session: null },
      { id: 'b4', session: 's9' },
    ];
    const got = await fillFar(
      model.objects,
      def('booking'),
      docs,
      ['who', 'session.course.name', 'session.course.price', 'session.starts_at'],
      (object, ids) => {
        asked.push(`${object} ${ids.join()}`);
        return Promise.resolve(rows[object]!.filter((x) => ids.includes(x['id'] as string)));
      },
    );
    expect(asked).toEqual(['session s1,s2,s9', 'course c1,c2']);
    expect(got.map((d) => (d as Record<string, unknown>)['session.course.name'])).toEqual([
      'Yoga',
      null,
      null,
      null,
    ]);
    expect(got[0]).toEqual({
      id: 'b1',
      session: 's1',
      'session.course.name': 'Yoga',
      'session.course.price': '5',
      'session.course.cur': null,
      'session.starts_at': '2027-01-01T08:00:00Z',
    });
    expect(docs[0]).toEqual({ id: 'b1', session: 's1' });
  });

  it.each([
    ['report, group_by: [session.nope]', "VW002 unknown field 'nope'"],
    ['report, group_by: [who.name]', "VW003 'who' is text; a dot leads through a link"],
    ['report, group_by: [session.course.price]', "VW003 'price' is money; reports group by"],
    ['report, group_by: ["session.course.name:month"]', "VW003 'name' is text; ':month' needs"],
    ['report, group_by: [session.owner.email]', "VW003 'session.owner.email' leads to user"],
    [
      'report, group_by: [session.course.home.name]',
      "VW003 'session.course.home.name' goes over 3 links (at most 2)",
    ],
    ['report, measures: ["sum:session.course.price"]', 'VW004 invalid measure'],
    [
      'report, filter: session.course.home.name=x',
      "VW004 'session.course.home.name' goes over 3 links (at most 2)",
    ],
    ['report, filter: session.course.nam=x', "VW004 unknown filter field 'session.course.nam'"],
    [
      'print, header: [session.course.file]',
      "VW003 'session.course.file' is attachment: only single",
    ],
    [
      'print, header: [session.course.name, session.course.name]',
      "VW005 'session.course.name' is listed twice",
    ],
  ])('are refused where they lead nowhere: %s', (view, want) => {
    const got = said(load(`  v: { type: ${view} }\n`));
    expect(got[0]).toContain(want);
  });

  it.each([
    ['course.name, starts_at, course.price', []],
    [
      'course.margin',
      [
        "FM002 'course.margin' of session cannot be shown to everybody: only some roles may read it",
      ],
    ],
    [
      'course.tutor',
      ["FM002 'course.tutor' of session cannot be shown to everybody: it is personal data"],
    ],
    [
      'secret.name',
      ["FM002 'secret.name' of session cannot be shown to everybody: only some roles may read it"],
    ],
    ['course.home.name', []],
    ['course.home.home.name', ["FM002 'course.home.home.name' goes over 3 links (at most 2)"]],
    ['course.nam', ["FM001 unknown field 'course.nam' of session (did you mean 'name'?)"]],
    ['starts_at.x', ["FM001 'starts_at' of session is no link"]],
    [
      'course',
      [
        "FM002 'course' of session cannot be shown to everybody: it names another record (name a field of it: course.<field>)",
      ],
    ],
  ])('are shown to everybody only when they may: %s', (show, want) => {
    expect(said(load(good, show))).toEqual(want);
  });

  it('warn when what is shown is a copy of personal data', () => {
    expect(load(good, 'course.tel').warnings?.map((d) => d.message)).toContain(
      "'course.tel' of session is a copy of personal data and everybody sees it here",
    );
  });
});
