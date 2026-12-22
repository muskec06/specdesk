// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { loadSpec } from './load.js';
import { parseMeasure } from './measure.js';

it('reads share where … of … (D-200)', () => {
  expect(parseMeasure('share where a=1')).toEqual({ fn: 'share', where: 'a=1' });
  expect(parseMeasure('share where a=1&b[in]=x,y of c[null]=false')).toEqual({
    fn: 'share',
    where: 'a=1&b[in]=x,y',
    of: 'c[null]=false',
  });
  expect(parseMeasure('sum:q where a=1 minus b=2')).toEqual({
    fn: 'sum',
    field: 'q',
    where: 'a=1',
    minus: 'b=2',
  });
  for (const bad of [
    'share',
    'share:a where a=1',
    'share of a=1',
    'share where a=1 minus b=1',
    'count where a=1 of b=1',
  ])
    expect(parseMeasure(bad), bad).toBeUndefined();
});

it('checks the fields of both filters, and only reports take a share', () => {
  const at = (measure: string, group = 'kind') =>
    loadSpec([
      { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
      {
        path: 'objects/job.yaml',
        text: 'object: job\nfields: { kind: text, other: text, ok: bool }\npermissions: { r: all }\n',
      },
      {
        path: 'views/job.yaml',
        text: `object: job\nviews:\n  r: { type: report, group_by: ["${group}"], measures: ["${measure}"] }\n`,
      },
      {
        path: 'views/_app.yaml',
        text: 'pages:\n  p: { type: dashboard, blocks: [{ kpi: { object: job, measure: count } }] }\n',
      },
    ]).diagnostics.map((d) => `${d.code} ${d.message}`);
  expect(at('share where ok=true of kind=x')).toEqual([]);
  expect(at('share where nope=true')).toEqual([expect.stringContaining("'nope'")]);
  expect(at('share where ok=true of nope=x')).toEqual([expect.stringContaining("'nope'")]);
  expect(at('share where ok=true', 'kind|-other')).toEqual([
    "VW010 'share' does not add up over the sides of a group",
  ]);
});
