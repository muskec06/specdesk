// SPDX-License-Identifier: AGPL-3.0-or-later
/** The block `attention` (faz-32/03, D-317): each source is of one kind and finds something. */
import { expect, it } from 'vitest';
import { loadSpec } from './load.js';

const lines = (...from: string[]) =>
  loadSpec([
    { path: 'app.yaml', text: 'app: desk\nroles: [boss]\n' },
    {
      path: 'objects/job.yaml',
      text: 'object: job\nfields: { what: text, n: int, parts: { type: table, fields: { x: int } } }\npermissions: { boss: all }\n',
    },
    {
      path: 'views/job.yaml',
      text: "object: job\nviews:\n  sums: { type: report, group_by: [what], measures: ['sum:n'] }\n",
    },
    {
      path: 'views/_app.yaml',
      text: `pages:\n  home:\n    type: page\n    blocks:\n      - section:\n          blocks:\n            - attention:\n                from:\n${from.map((s) => `                  - ${s}\n`).join('')}`,
    },
  ]).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);

it('takes records with a reason', () => {
  expect(lines("{ object: job, where: 'n[gt]=5', why: Many, sort: -n, show: [n, what] }")).toEqual(
    [],
  );
});

it('names what is wrong with a source', () => {
  expect(
    lines(
      '{ object: jobs, approvals: true }',
      '{ object: job }',
      '{ object: job, where: n=1, report: sums, why: Two }',
      '{ object: job, where: n=1 }',
      '{ object: job, where: none=1, why: Field, show: [parts, gone] }',
      '{ object: job, report: other }',
      '{ object: job, approvals: true, sort: n }',
    ),
  ).toMatchInlineSnapshot(`
    [
      "9 VW001 unknown object 'jobs'",
      "10 VW004 nothing says which records",
      "11 VW004 where and report do not go together",
      "12 VW004 where needs why: the reason people read",
      "13 VW004 unknown filter field 'none'",
      "13 VW003 'parts' is table",
      "13 VW002 unknown field 'gone'",
      "14 VW006 unknown view 'other' of job",
      "15 VW004 sort does not go with approvals",
    ]
  `);
});

it('wants a report that watches and steps with approvals', () => {
  expect(lines('{ object: job, report: sums }', '{ object: job, approvals: true }'))
    .toMatchInlineSnapshot(`
    [
      "9 VW004 'sums' watches no limit",
      "10 VW004 no transition of job has approvals",
    ]
  `);
});

it('says that a report is no list (faz-34/09)', () => {
  const { diagnostics } = loadSpec([
    { path: 'app.yaml', text: 'app: desk\nroles: [boss]\n' },
    {
      path: 'objects/job.yaml',
      text: 'object: job\nfields: { what: text, n: int }\npermissions: { boss: all }\n',
    },
    {
      path: 'views/job.yaml',
      text: "object: job\nviews:\n  sums: { type: report, group_by: [what], measures: ['sum:n'] }\n",
    },
    {
      path: 'views/_app.yaml',
      text: 'pages:\n  home:\n    type: page\n    blocks:\n      - list: { object: job, view: sums }\n',
    },
  ]);
  expect(diagnostics.map((d) => `${d.code} ${d.message}`)).toEqual([
    "VW006 view 'sums' of job is a report",
  ]);
});
