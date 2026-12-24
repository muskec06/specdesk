// SPDX-License-Identifier: AGPL-3.0-or-later
/** Time lines in the spec (faz-22/05). */
import { expect, it } from 'vitest';
import { loadSpec } from './load.js';

const says = (view: string) =>
  loadSpec([
    { path: 'app.yaml', text: 'app: t\nroles: [boss]\n' },
    {
      path: 'objects/task.yaml',
      text: 'object: task\nfields: { name: text, a: date, b: datetime, up: { type: link, to: task } }\npermissions: { boss: all }\n',
    },
    { path: 'views/task.yaml', text: `object: task\nviews:\n  t: { type: gantt, ${view} }\n` },
  ]).diagnostics.map((d) => `${d.code} ${d.message}`);

it('a time line needs two dates; groups come from a link or select', () => {
  expect(says('start: a, end: b, group_by: up')).toEqual([]);
  expect(says('start: a, end: a')).toEqual(["VW003 'a' is the start too"]);
  expect(says('start: name, end: b')).toEqual([expect.stringMatching(/^VW003 'name' is text/)]);
  expect(says('start: a')).toHaveLength(1);
  expect(says('start: a, end: b, group_by: name')).toHaveLength(1);
});
