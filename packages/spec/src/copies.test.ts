// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { copiesOver, liveCopies } from './copies.js';
import { loadSpec } from './load.js';

const files = (
  booking: string,
  more = '',
  session = '  course_name: { type: text, fetch: course.name, live: true }',
) => [
  { path: 'app.yaml', text: 'app: c\ncurrency: EUR\n' },
  {
    path: 'course.yaml',
    text: `object: course
fields:
  name: text
  level: { type: select, options: [a, b] }
  price: money
  hours: { type: decimal }
  room: { type: link, to: room }
  sessions: { type: int, count: session }
  busy: { type: int, computed: sessions * 2 }
`,
  },
  { path: 'room.yaml', text: 'object: room\nfields:\n  name: text\n' },
  {
    path: 'session.yaml',
    text: `object: session\nfields:\n  course: { type: link, to: course }\n  user: { type: link, to: user }\n${session}\n`,
  },
  {
    path: 'booking.yaml',
    text: `object: booking\nfields:\n  session: { type: link, to: session }\n  course: { type: link, to: course }\n${booking}\n${more}`,
  },
];
const said = (...a: Parameters<typeof files>) =>
  loadSpec(files(...a)).diagnostics.map(
    (d) => `${d.code} ${d.message}${d.hint ? ` -> ${d.hint}` : ''}`,
  );

it('a copy that follows is readonly and knows its way', () => {
  const { model, diagnostics } = loadSpec(
    files('  title: { type: text, fetch: session.course.name, live: true }'),
  );
  expect(diagnostics).toEqual([]);
  const [copy] = liveCopies(model!, 'booking');
  expect(copy).toMatchObject({
    field: { name: 'title', readonly: true, live: true },
    links: [
      { name: 'session', to: 'session' },
      { name: 'course', to: 'course' },
    ],
    from: 'name',
  });
  const over = (o: string) =>
    copiesOver(model!, o).flatMap((g) =>
      g.items.map((i) => `${g.def.name}.${i.copy.field.name} ${i.hop} ${i.reads}`),
    );
  expect(over('course')).toEqual(['booking.title 2 name', 'session.course_name 1 name']);
  expect(over('session')).toEqual(['booking.title 1 course']);
  expect(over('booking')).toEqual([]);
});

it.each([
  ['  a: { type: text, live: true }', "'a' copies nothing"],
  ['  a: { type: text, fetch: course.name, live: true, required: true }', 'remove required'],
  ['  a: { type: money, fetch: course.price, live: true, min: 0 }', 'remove min'],
  [
    '  a: { type: text, fetch: session.course_name, live: true }',
    'session.course_name follows another record itself -> go to where it stands: fetch: session.course.name',
  ],
  ['  a: { type: int, fetch: course.sessions, live: true }', 'course.sessions is a count'],
  ['  a: { type: int, fetch: course.busy, live: true }', 'course.sessions is a count'],
  ['  a: { type: int, fetch: course.hours, live: true }', "course.hours is decimal, 'a' is int"],
  [
    '  a: { type: select, options: [a], fetch: course.level, live: true }',
    "'a' cannot hold every value of course.level",
  ],
  ['  a: { type: text, fetch: session.user.name, live: true }', 'people have no fields to copy'],
  [
    '  of: { type: link, to: course, fetch: session.course, live: true }\n  a: { type: text, fetch: of.name, live: true }',
    "'of' follows another record itself",
  ],
  [
    '  rows: { type: table, fields: { course: { type: link, to: course }, a: { type: text, fetch: course.name, live: true } } }',
    'a table row keeps what it copied',
  ],
])('%s', (field, message) => {
  const out = said(field).filter((x) => x.startsWith('SD057'));
  expect(out).toHaveLength(1);
  expect(out[0]).toContain(message);
});

it.each([
  '  a: { type: text, fetch: course.level, live: true }',
  '  a: { type: select, options: [a, b, c], fetch: course.level, live: true }',
  '  a: { type: link, to: room, fetch: course.room, live: true }',
  '  a: { type: money, fetch: course.price, live: true }\n  b: { type: money, computed: a * 2, min: 0 }',
])('fits: %s', (field) => {
  expect(said(field)).toEqual([]);
});

it('amounts that may be in another currency do not follow', () => {
  const [app, ...rest] = files(
    '  code: { type: select, options: [EUR, USD] }\n  a: { type: money, fetch: course.price, live: true }',
    'currency: { field: code }\n',
  );
  const { diagnostics } = loadSpec([
    { ...app!, text: `${app!.text}currencies: [EUR, USD]\n` },
    ...rest,
  ]);
  expect(diagnostics.map((d) => d.code)).toContain('SD057');
});
