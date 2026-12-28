// SPDX-License-Identifier: AGPL-3.0-or-later
/** `cards` of a list (faz-32/02, D-316): which fields may stand where. */
import { expect, it } from 'vitest';
import { modelFor } from './field-access.js';
import { loadSpec } from './load.js';

const load = (cards: string, type = 'list') =>
  loadSpec([
    { path: 'app.yaml', text: 'app: desk\nroles: [boss, clerk]\n' },
    {
      path: 'objects/room.yaml',
      text: 'object: room\nfields: { name: text, kind: { type: select, options: [a, b] } }\npermissions: { boss: all, clerk: [read] }\n',
    },
    {
      path: 'objects/job.yaml',
      text: `object: job
fields:
  what: text
  room: { type: link, to: room }
  plan: { type: attachment }
  size: { type: int, read: [boss] }
  used: int
  parts: { type: table, fields: { n: int } }
  state: { type: select, options: [new, done], default: new, readonly: true }
workflow: { field: state, transitions: { end: { from: new, to: done } } }
permissions: { boss: all, clerk: [read] }
`,
    },
    {
      path: 'views/job.yaml',
      text: `object: job\nviews:\n  main:\n    type: ${type}\n    cards: ${cards}\n`,
    },
  ]);
const lines = (r: ReturnType<typeof load>) =>
  r.diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);
const cardsOf = (m: ReturnType<typeof load>['model']) =>
  (m!.views!.find((v) => v.name === 'main') as { cards?: unknown }).cards;

it('takes fields, also over links, and the state of the workflow by itself', () => {
  const r = load('{ number: used, fill: { value: used, of: size }, show: [room, room.kind] }');
  expect(lines(r)).toEqual([]);
  expect(cardsOf(r.model)).toEqual({
    status: 'state',
    number: 'used',
    fill: { value: 'used', of: 'size' },
    show: ['room', 'room.kind'],
  });
  expect(cardsOf(load('{}').model)).toEqual({ status: 'state', show: [] });
});

it('names what a card cannot show', () => {
  expect(
    lines(
      load(
        '{ status: what, number: room, fill: { value: used, of: 0 }, show: [plan, parts, used, used, none] }',
      ),
    ),
  ).toMatchInlineSnapshot(`
    [
      "5 VW003 'what' is text; the badge is an option of a select field",
      "5 VW003 'room' is link; it needs a number field",
      "5 SD015 'of' value must be >= 1",
      "5 VW003 'plan' is attachment",
      "5 VW003 'parts' is table",
      "5 VW005 'used' is listed twice",
      "5 VW002 unknown field 'none'",
    ]
  `);
  expect(lines(load('{ status: what, number: room, show: [plan, parts, used, used, none] }')))
    .toMatchInlineSnapshot(`
    [
      "5 VW003 'what' is text; the badge is an option of a select field",
      "5 VW003 'room' is link; it needs a number field",
      "5 VW003 'plan' is attachment",
      "5 VW003 'parts' is table",
      "5 VW005 'used' is listed twice",
      "5 VW002 unknown field 'none'",
    ]
  `);
  expect(lines(load('{}', 'tree, parent: room'))).not.toEqual([]);
});

it('leaves out what a role does not read', () => {
  const { model } = load('{ number: size, fill: { value: used, of: size }, show: [size, used] }');
  expect(cardsOf(modelFor(model!, ['clerk']))).toEqual({ status: 'state', show: ['used'] });
});
