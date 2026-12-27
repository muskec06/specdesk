// SPDX-License-Identifier: AGPL-3.0-or-later
/** `columns` of a report: one of its groups goes across (faz-30/04, D-295). */
import { describe, expect, it } from 'vitest';
import { loadSpec, type ReportViewDef } from './index.js';

const load = (view: string) =>
  loadSpec([
    { path: 'app.yaml', text: 'app: tr\nroles: [office]\n' },
    {
      path: 'objects/sale.yaml',
      text: 'object: sale\nfields:\n  region: text\n  day: date\npermissions: { office: all }\n',
    },
    {
      path: 'views/sale.yaml',
      text: `object: sale\nviews:\n  x: { type: report, ${view} }\n`,
    },
  ]);
const said = (view: string) =>
  load(view).diagnostics.map((d) => `${d.code} ${d.message} (${d.hint})`);

describe('columns of a report', () => {
  it.each(['day', "'day:month'"])('name a group: %s', (columns) => {
    const r = load(`group_by: [region, 'day:month'], columns: ${columns}`);
    expect(r.diagnostics).toEqual([]);
    expect((r.model!.views![0] as ReportViewDef).columns).toBe('day');
  });

  it.each([
    [
      "group_by: [region, 'day:month'], columns: amount",
      "VW004 'amount' is not a group of the report (use one of region, day)",
    ],
    [
      "group_by: [region, 'day:month'], columns: 'day:year'",
      "VW004 'day:year' is not a group of the report (use one of region, day)",
    ],
    [
      'group_by: region, columns: region',
      "VW004 columns need a second group for the rows (add a field to group_by beside 'region')",
    ],
    [
      'columns: region',
      "VW004 'region' is not a group of the report (add group_by: [<field for rows>, <field for columns>])",
    ],
  ])('are refused: %s', (view, want) => {
    expect(said(view)).toEqual([want]);
  });
});
