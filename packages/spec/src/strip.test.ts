// SPDX-License-Identifier: AGPL-3.0-or-later
/** `strip` of a list and the block `status` (faz-32/01): what they count by. */
import { expect, it } from 'vitest';
import { loadSpec } from './load.js';

const load = (view: string, block: string, workflow = '') =>
  loadSpec([
    { path: 'app.yaml', text: 'app: desk\nroles: [boss]\n' },
    {
      path: 'objects/job.yaml',
      text: `object: job\nfields:\n  what: text\n  size: { type: select, options: [s, l] }\n  state: { type: select, options: [new, done], default: new, readonly: true }\n${workflow}permissions: { boss: all }\n`,
    },
    { path: 'views/job.yaml', text: `object: job\nviews:\n  list: { ${view} }\n` },
    {
      path: 'views/_app.yaml',
      text: `pages:\n  home:\n    type: dashboard\n    columns: 3\n    blocks:\n      - ${block}\n`,
    },
  ]);
const lines = (r: ReturnType<typeof load>) =>
  r.diagnostics.map((d) => `${d.file}:${d.line} ${d.code} ${d.message}; ${d.hint}`);

it('counts by the workflow unless it is told by what, over the whole width', () => {
  const flow = 'workflow: { field: state, transitions: { end: { from: new, to: done } } }\n';
  const r = load('type: list, strip: size', 'status: { object: job }', flow);
  expect(lines(r)).toEqual([]);
  expect(r.model!.views![0]).toMatchObject({ strip: 'size' });
  expect(r.model!.pages![0]!.blocks).toEqual([
    { kind: 'status', object: 'job', field: 'state', span: 3, spanMd: 2 },
  ]);
});

it('says what it cannot count by', () => {
  expect(lines(load('type: list, strip: what', 'status: { object: job }'))).toEqual([
    'views/_app.yaml:6 VW004 job has no workflow, so status needs a field; field: size | state',
    "views/job.yaml:3 VW003 'what' is text; the counts are of the options of a select field; use a field of type select",
  ]);
  expect(lines(load('type: list, strip: stat', 'status: { object: job, field: what }'))).toEqual([
    "views/_app.yaml:6 VW003 'what' is text; the counts are of the options of a select field; use a field of type select",
    expect.stringMatching(/^views\/job\.yaml:3 VW002 unknown field 'stat'; did you mean 'state'/),
  ]);
});
